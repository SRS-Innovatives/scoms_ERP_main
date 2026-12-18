/**
 * Staff — SMS Broadcast Center & Message History
 *
 * A staff member may only message parents of sections they actually teach (via real
 * SubjectTeacherMapping), and only ever sees their own sent history.
 *
 * Every SMS spends the school's credits, so:
 *   - a parent can only be reached on a number that is on file for THAT student (the phone is never
 *     taken from the request as-is),
 *   - one number gets one message per broadcast (siblings share a parent),
 *   - each person has a daily limit (STAFF_SMS_DAILY_LIMIT, default 300) and a broadcast that would go
 *     over it is refused up front, not half-sent,
 *   - the app can ask for a preview of exactly how many SMS a broadcast would send before it does.
 */
const { prisma, sendSuccess, ValidationError, BusinessRuleError, sendSMSNotification } = require('../../../shared');
const { getTaughtSectionIds } = require('../../../shared/academic/taughtSections');
const { indiaToday } = require('../../../shared/utils/calendarDay');

const MAX_LENGTH = 320; // two SMS segments
const PARALLEL = 5; // gateway calls at once — a class of 60 is 12 rounds, not 60 in a row
const dailyLimit = () => Math.max(1, Number(process.env.STAFF_SMS_DAILY_LIMIT) || 300);

const PARENT_PHONES = { fatherPhone: true, motherPhone: true, guardianPhone: true };
/** The one number a broadcast uses for a student: father, else mother, else guardian. */
const primaryPhone = (parent) => parent?.fatherPhone || parent?.motherPhone || parent?.guardianPhone || null;
/** Digits only, last 10 — so "+91 98765 43210" and "9876543210" are the same number. */
const digits = (p) => String(p || '').replace(/\D/g, '').slice(-10);

/** How many SMS this person has already sent today (India time), failed ones not counted. */
const sentToday = (staffId) =>
  prisma.smsLog.count({
    where: {
      sentByStaffId: staffId,
      purpose: 'STAFF_BROADCAST',
      status: { not: 'FAILED' },
      createdAt: { gte: new Date(`${indiaToday()}T00:00:00+05:30`) },
    },
  });

const { blanksIn } = require('../../../shared/messaging/systemSmsTemplates');
/** {{name}} → the child's first name(s) for that phone (ready-made templates) */
const personalize = (text, names) => text.replace(/\{\{\s*name\s*\}\}/gi, names && names.length ? names.join(' & ') : 'your ward');

const cleanMessage = (value) => {
  const message = typeof value === 'string' ? value.trim() : '';
  if (!message) throw new ValidationError('A message is required');
  if (message.length > MAX_LENGTH) throw new ValidationError(`A message can be at most ${MAX_LENGTH} characters`);
  // a ready-made template's [blanks] (date, time, reason…) must be filled in first
  const blanks = blanksIn(message);
  if (blanks.length) throw new ValidationError(`Fill in ${[...new Set(blanks)].join(', ')} before sending`);
  return message;
};

/** The classes this staff member can message (for the picker), with their student counts. */
const getMySections = async (req, res, next) => {
  try {
    const sectionIds = await getTaughtSectionIds(req.user.staffId);
    if (sectionIds.length === 0) return sendSuccess(res, [], 'No assigned classes yet');
    const sections = await prisma.section.findMany({
      where: { id: { in: sectionIds } },
      select: { id: true, name: true, _count: { select: { students: { where: { status: 'ACTIVE' } } } } },
      orderBy: { name: 'asc' },
    });
    return sendSuccess(res, sections.map((s) => ({ id: s.id, name: s.name, students: s._count.students })), 'Classes retrieved');
  } catch (err) {
    next(err);
  }
};

/** Who a class broadcast would reach — computed once, used by the preview and the send. */
const audienceOf = async (sectionId) => {
  const students = await prisma.student.findMany({
    where: { sectionId, status: 'ACTIVE' },
    select: { id: true, firstName: true, parents: { take: 1, select: { parent: { select: PARENT_PHONES } } } },
  });
  const namesByPhone = new Map(); // one SMS per phone; brothers / sisters share it
  const studentByPhone = new Map(); // the first child on that phone — whose family language a template uses
  let withoutPhone = 0;
  for (const s of students) {
    const phone = primaryPhone(s.parents[0]?.parent);
    if (phone) {
      namesByPhone.set(phone, [...(namesByPhone.get(phone) || []), s.firstName]);
      if (!studentByPhone.has(phone)) studentByPhone.set(phone, s.id);
    } else withoutPhone += 1;
  }
  return { totalStudents: students.length, withoutPhone, phones: [...namesByPhone.keys()], namesByPhone, studentByPhone };
};

/**
 * A ready-made template in each family's language (shared/messaging/smsTemplateLanguages.js):
 * template = { category (CLASS_*), blanks, language: FAMILY | EN | TA | HI } → Map phone → { lang, text }.
 */
const templateTexts = async (req, template, { phones, namesByPhone, studentByPhone }) => {
  const langs = require('../../../shared/messaging/smsTemplateLanguages');
  const request = langs.readTemplateRequest(template, { portal: 'STAFF' });
  const [inst, pick] = await Promise.all([
    prisma.institution.findUnique({ where: { id: req.institutionId }, select: { name: true } }),
    langs.languagePicker(prisma, req.institutionId, request, [...studentByPhone.values()]),
  ]);
  const base = {};
  return new Map(phones.map((to) => {
    const lang = pick(studentByPhone.get(to));
    base[lang] = base[lang] || langs.render(request, lang, inst?.name);
    return [to, { lang, text: personalize(base[lang], namesByPhone.get(to)) }];
  }));
};

/** POST /sms/estimate { sectionId, template } — people per language and the credits, before sending */
const estimateBroadcast = async (req, res, next) => {
  try {
    const { sectionId, template } = req.body || {};
    if (!sectionId) throw new ValidationError('sectionId is required');
    if (!template) throw new ValidationError('Choose a template');
    const sectionIds = await getTaughtSectionIds(req.user.staffId);
    if (!sectionIds.includes(sectionId)) throw new BusinessRuleError('You are not assigned to this section');
    const audience = await audienceOf(sectionId);
    const texts = await templateTexts(req, template, audience);
    const est = require('../../../shared/messaging/smsTemplateLanguages').estimate([...texts.values()]);
    return sendSuccess(res, { ...est, totalStudents: audience.totalStudents, noPhone: audience.withoutPhone }, 'SMS estimate');
  } catch (err) {
    next(err);
  }
};

/** GET /sms/preview?sectionId= — what a broadcast to this class would do, before it is sent. */
const previewBroadcast = async (req, res, next) => {
  try {
    const { sectionId } = req.query;
    if (!sectionId) throw new ValidationError('sectionId is required');
    const sectionIds = await getTaughtSectionIds(req.user.staffId);
    if (!sectionIds.includes(sectionId)) throw new BusinessRuleError('You are not assigned to this section');

    const [{ totalStudents, withoutPhone, phones }, used] = await Promise.all([audienceOf(sectionId), sentToday(req.user.staffId)]);
    const limit = dailyLimit();
    return sendSuccess(res, {
      totalStudents,
      recipients: phones.length,
      skippedNoPhone: withoutPhone,
      sentToday: used,
      dailyLimit: limit,
      remainingToday: Math.max(0, limit - used),
      maxLength: MAX_LENGTH,
    }, 'Broadcast preview');
  } catch (err) {
    next(err);
  }
};

/** Sends a real SMS to the parents of one of the staff member's own sections — one per phone number. */
const broadcastToSection = async (req, res, next) => {
  try {
    const { sectionId, template } = req.body;
    if (!sectionId) throw new ValidationError('sectionId and message are required');
    const message = template ? null : cleanMessage(req.body.message);

    const sectionIds = await getTaughtSectionIds(req.user.staffId);
    if (!sectionIds.includes(sectionId)) throw new BusinessRuleError('You are not assigned to this section');

    const audience = await audienceOf(sectionId);
    const { totalStudents, withoutPhone, phones, namesByPhone } = audience;
    if (phones.length === 0) throw new BusinessRuleError('No parent in this class has a phone number on file');
    // a ready-made template: each family in their own language; typed text goes as typed
    const texts = template ? await templateTexts(req, template, audience) : null;

    const remaining = Math.max(0, dailyLimit() - (await sentToday(req.user.staffId)));
    if (phones.length > remaining) {
      throw new BusinessRuleError(`This would send ${phones.length} SMS but you can send ${remaining} more today (limit ${dailyLimit()} a day)`);
    }

    let sentCount = 0;
    for (let i = 0; i < phones.length; i += PARALLEL) {
      const results = await Promise.all(
        phones.slice(i, i + PARALLEL).map((to) =>
          sendSMSNotification({ to, message: texts ? texts.get(to).text : personalize(message, namesByPhone.get(to)), institutionId: req.institutionId, purpose: 'STAFF_BROADCAST', sentByStaffId: req.user.staffId }).catch(() => false),
        ),
      );
      sentCount += results.filter(Boolean).length;
    }

    return sendSuccess(
      res,
      { sentCount, failedCount: phones.length - sentCount, skippedCount: withoutPhone, totalStudents },
      `SMS sent to ${sentCount} parent(s)${withoutPhone > 0 ? ` (${withoutPhone} student(s) skipped — no phone on file)` : ''}`,
    );
  } catch (err) {
    next(err);
  }
};

/** Parent/guardian contacts for students in the staff member's own sections (optionally one class). */
const getParentContacts = async (req, res, next) => {
  try {
    const sectionIds = await getTaughtSectionIds(req.user.staffId);
    if (sectionIds.length === 0) return sendSuccess(res, [], 'No assigned classes yet');
    const { sectionId } = req.query;
    if (sectionId && !sectionIds.includes(sectionId)) throw new BusinessRuleError('You are not assigned to this section');

    const students = await prisma.student.findMany({
      where: { sectionId: sectionId || { in: sectionIds }, status: 'ACTIVE' },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        rollNumber: true,
        section: { select: { name: true } },
        // only the contact fields — never the rest of the parent's record
        parents: { take: 1, select: { parent: { select: { fatherName: true, motherName: true, guardianName: true, ...PARENT_PHONES } } } },
      },
      orderBy: { rollNumber: 'asc' },
      take: 600,
    });

    const contacts = students.map((s) => {
      const parent = s.parents[0]?.parent;
      return {
        studentId: s.id,
        studentName: `${s.firstName} ${s.lastName}`,
        rollNumber: s.rollNumber,
        section: s.section?.name,
        fatherName: parent?.fatherName || null,
        fatherPhone: parent?.fatherPhone || null,
        motherName: parent?.motherName || null,
        motherPhone: parent?.motherPhone || null,
        guardianName: parent?.guardianName || null,
        guardianPhone: parent?.guardianPhone || null,
      };
    });

    return sendSuccess(res, contacts, 'Parent contacts retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/** Sends one SMS to a parent of a student in the staff member's own section — on a number that is on file for that student. */
const sendToParent = async (req, res, next) => {
  try {
    const { studentId, phone } = req.body;
    if (!studentId || !phone) throw new ValidationError('studentId, phone and message are required');
    const message = cleanMessage(req.body.message);

    const sectionIds = await getTaughtSectionIds(req.user.staffId);
    const student = await prisma.student.findFirst({
      where: { id: studentId, sectionId: { in: sectionIds } },
      select: { firstName: true, parents: { select: { parent: { select: PARENT_PHONES } } } },
    });
    if (!student) throw new BusinessRuleError('You may only contact parents of students in your own assigned classes');

    // The phone used to be taken from the request as it came, so a teacher could have the school's
    // credits send a message to ANY number. It must be one of this student's parents' numbers.
    const onFile = student.parents.flatMap((p) => [p.parent?.fatherPhone, p.parent?.motherPhone, p.parent?.guardianPhone]).filter(Boolean);
    const match = onFile.find((p) => digits(p) === digits(phone));
    if (!match || digits(phone).length < 10) throw new BusinessRuleError("That number is not on file for this student's parents");

    if ((await sentToday(req.user.staffId)) >= dailyLimit()) {
      throw new BusinessRuleError(`You have reached today's limit of ${dailyLimit()} SMS. Try again tomorrow.`);
    }

    const ok = await sendSMSNotification({
      to: match,
      message: personalize(message, [student.firstName]),
      institutionId: req.institutionId,
      purpose: 'STAFF_BROADCAST',
      sentByStaffId: req.user.staffId,
    });

    return sendSuccess(res, { sent: ok }, ok ? 'Message sent to parent' : 'Message could not be sent — check institution SMS credits');
  } catch (err) {
    next(err);
  }
};

/** GET /sms/templates — ready-made class messages (shared/messaging/systemSmsTemplates.js) + the school's own
 * SMS templates; {{school}} already filled in, {{name}} filled per parent when sent. */
const getSmsTemplates = async (req, res, next) => {
  try {
    const { withSchool } = require('../../../shared/messaging/systemSmsTemplates');
    const [templates, inst] = await Promise.all([
      prisma.messageTemplate.findMany({
        where: { channel: 'SMS', OR: [{ isSystem: true, category: { startsWith: 'CLASS_' } }, { institutionId: req.institutionId }] },
        select: { id: true, category: true, title: true, body: true, isSystem: true },
        orderBy: [{ isSystem: 'desc' }, { category: 'asc' }],
      }),
      prisma.institution.findUnique({ where: { id: req.institutionId }, select: { name: true } }),
    ]);
    // the built-in class messages also come in Tamil / Hindi (shared/messaging/smsTemplateLanguages.js)
    const { translationsOf } = require('../../../shared/messaging/smsTemplateLanguages');
    return sendSuccess(res, templates.map((t) => ({
      ...t,
      body: withSchool(t.body, inst?.name),
      ...(t.isSystem && translationsOf(t.category, inst?.name) ? { translations: translationsOf(t.category, inst?.name) } : {}),
    })), 'SMS templates');
  } catch (err) {
    next(err);
  }
};

/** This staff member's own sent SMS history — both broadcasts and automatic absence alerts. */
const getMyHistory = async (req, res, next) => {
  try {
    const logs = await prisma.smsLog.findMany({
      where: { sentByStaffId: req.user.staffId },
      select: { id: true, recipientPhone: true, message: true, purpose: true, status: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return sendSuccess(res, logs, 'SMS history retrieved successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getSmsTemplates, estimateBroadcast, personalize, broadcastToSection, sendToParent, getMyHistory, getParentContacts, getMySections, previewBroadcast, MAX_LENGTH };
