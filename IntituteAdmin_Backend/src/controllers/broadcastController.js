/**
 * Institute Admin — Bulk SMS & Email Broadcast Controller
 *
 * Reuses the real sendSMSNotification/sendEmailNotification pipeline (real gateway when
 * configured, honestly-logged SIMULATED otherwise, institution wallet credit enforcement)
 * — this controller's only job is resolving a recipient group into real contacts and
 * looping the real send, then returning genuine sent/failed/skipped counts.
 */
const { prisma, sendSuccess, sendPaginated, ValidationError, sendSMSNotification, sendEmailNotification, sendWhatsAppNotification } = require('../../../shared');

const RECIPIENT_GROUPS = ['absentees', 'pending_fees', 'course', 'all_students', 'staff', 'pre_admission'];

// The one placeholder we can honestly auto-fill — every other {{token}} in a template
// (otp, amount, dueDate, ...) is left for the sender to fill in by hand, since the
// compose flow has no real per-recipient value for those.
const personalize = (text, recipientName) => text.replace(/\{\{\s*name\s*\}\}/gi, recipientName);

const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const endOfDay = (d) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; };

const parentContact = (student) => {
  const p = student.parents?.[0]?.parent;
  return { phone: p?.fatherPhone || p?.motherPhone || p?.guardianPhone || student.phone || null, email: p?.fatherEmail || p?.motherEmail || student.email || null };
};

/** Resolves a recipient group into { id, name, phone, email } contacts. */
const resolveRecipients = async (institutionId, group, courseId) => {
  if (group === 'absentees') {
    const today = new Date();
    const records = await prisma.attendanceRecord.findMany({
      where: { status: 'ABSENT', session: { institutionId, date: { gte: startOfDay(today), lte: endOfDay(today) } } },
      select: {
        student: {
          select: { id: true, firstName: true, lastName: true, phone: true, email: true, parents: { include: { parent: { select: { fatherPhone: true, motherPhone: true, guardianPhone: true, fatherEmail: true, motherEmail: true } } } } },
        },
      },
      distinct: ['studentId'],
    });
    return records.map((r) => ({ id: r.student.id, name: `${r.student.firstName} ${r.student.lastName}`, ...parentContact(r.student) }));
  }

  if (group === 'pending_fees') {
    // StudentFeeAssignment has no institutionId column (the old filter here was rejected
    // by Prisma, so this group always failed) — scope through the student, one row each
    const students = await prisma.student.findMany({
      where: { institutionId, feeAssignments: { some: { dueAmount: { gt: 0 } } } },
      select: { id: true, firstName: true, lastName: true, phone: true, email: true, parents: { include: { parent: { select: { fatherPhone: true, motherPhone: true, guardianPhone: true, fatherEmail: true, motherEmail: true } } } } },
    });
    return students.map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`, ...parentContact(s) }));
  }

  if (group === 'course') {
    if (!courseId) throw new ValidationError('courseId is required for the "course" recipient group');
    const students = await prisma.student.findMany({
      where: { institutionId, courseId, status: 'ACTIVE' },
      select: { id: true, firstName: true, lastName: true, phone: true, email: true, parents: { include: { parent: { select: { fatherPhone: true, motherPhone: true, guardianPhone: true, fatherEmail: true, motherEmail: true } } } } },
    });
    return students.map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`, ...parentContact(s) }));
  }

  if (group === 'all_students') {
    const students = await prisma.student.findMany({
      where: { institutionId, status: 'ACTIVE' },
      select: { id: true, firstName: true, lastName: true, phone: true, email: true, parents: { include: { parent: { select: { fatherPhone: true, motherPhone: true, guardianPhone: true, fatherEmail: true, motherEmail: true } } } } },
    });
    return students.map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`, ...parentContact(s) }));
  }

  if (group === 'pre_admission') {
    const applications = await prisma.preAdmissionApplication.findMany({
      where: { institutionId, status: { notIn: ['REJECTED', 'CONVERTED'] } },
      select: { id: true, studentFirstName: true, studentLastName: true, parentPhone: true, parentEmail: true },
    });
    return applications.map((a) => ({ id: a.id, name: `${a.studentFirstName} ${a.studentLastName || ''}`.trim(), phone: a.parentPhone, email: a.parentEmail }));
  }

  if (group === 'staff') {
    const staff = await prisma.staff.findMany({
      where: { institutionId, status: 'ACTIVE' },
      select: { id: true, firstName: true, lastName: true, user: { select: { mobile: true, email: true } } },
    });
    return staff.map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`, phone: s.user?.mobile || null, email: s.user?.email || null }));
  }

  throw new ValidationError(`recipientGroup must be one of ${RECIPIENT_GROUPS.join(', ')}`);
};

const STUDENT_GROUPS = ['absentees', 'pending_fees', 'course', 'all_students'];

/**
 * A ready-made template in each family's language (shared/messaging/smsTemplateLanguages.js):
 * body.template = { category, blanks, language: FAMILY | EN | TA | HI } → per recipient { lang, text }.
 * Students' parents: their family's language; applicants: the school's default; staff: English.
 * One query for the school name, one for all the families' languages.
 */
const templateMessages = async (req, recipients, group) => {
  const langs = require('../../../shared/messaging/smsTemplateLanguages');
  const request = langs.readTemplateRequest(req.body.template, { portal: 'ADMIN' });
  const inst = await prisma.institution.findUnique({ where: { id: req.institutionId }, select: { name: true } });
  const forStudents = STUDENT_GROUPS.includes(group);
  const pick = await langs.languagePicker(prisma, req.institutionId, request, forStudents ? recipients.map((r) => r.id) : [], { noStudent: group === 'pre_admission' ? 'SCHOOL' : 'EN' });
  const texts = {};
  return recipients.map((r) => {
    const lang = group === 'staff' && request.language === 'FAMILY' ? 'EN' : pick(forStudents ? r.id : null);
    texts[lang] = texts[lang] || langs.render(request, lang, inst?.name);
    return { ...r, lang, text: personalize(texts[lang], r.name) };
  });
};

const broadcastSms = async (req, res, next) => {
  try {
    const { recipientGroup, courseId, message, template } = req.body;
    if (!template) {
      if (!message) throw new ValidationError('message is required');
      // a ready-made template's [blanks] (date, time, reason…) must be filled in first
      const blanks = require('../../../shared/messaging/systemSmsTemplates').blanksIn(message);
      if (blanks.length) throw new ValidationError(`Fill in ${[...new Set(blanks)].join(', ')} before sending`);
    }

    const recipients = await resolveRecipients(req.institutionId, recipientGroup, courseId);
    const outgoing = template
      ? await templateMessages(req, recipients, recipientGroup)
      : recipients.map((r) => ({ ...r, text: personalize(message, r.name) }));
    let sent = 0;
    let skipped = 0;
    const byLanguage = {};
    for (const r of outgoing) {
      if (!r.phone) { skipped++; continue; }
      const ok = await sendSMSNotification({ to: r.phone, message: r.text, institutionId: req.institutionId, purpose: 'BULK_BROADCAST', sentByStaffId: req.user.staffId || null });
      if (ok) { sent++; if (r.lang) byLanguage[r.lang] = (byLanguage[r.lang] || 0) + 1; } else skipped++;
    }
    return sendSuccess(res, { totalRecipients: recipients.length, sent, skipped, ...(template ? { byLanguage } : {}) }, `SMS sent to ${sent} of ${recipients.length} recipients`);
  } catch (err) {
    next(err);
  }
};

/** POST /broadcast/sms/estimate — before sending a template: how many people in each language, the credits */
const estimateSms = async (req, res, next) => {
  try {
    const { recipientGroup, courseId } = req.body;
    if (!req.body.template) throw new ValidationError('Choose a template');
    const recipients = await resolveRecipients(req.institutionId, recipientGroup, courseId);
    const outgoing = await templateMessages(req, recipients, recipientGroup);
    const withPhone = outgoing.filter((r) => r.phone);
    const est = require('../../../shared/messaging/smsTemplateLanguages').estimate(withPhone.map((r) => ({ lang: r.lang, text: r.text })));
    return sendSuccess(res, { ...est, totalRecipients: recipients.length, noPhone: recipients.length - withPhone.length }, 'SMS estimate');
  } catch (err) {
    next(err);
  }
};

const broadcastEmail = async (req, res, next) => {
  try {
    const { recipientGroup, courseId, subject, message } = req.body;
    if (!subject || !message) throw new ValidationError('subject and message are required');

    const recipients = await resolveRecipients(req.institutionId, recipientGroup, courseId);
    let sent = 0;
    let skipped = 0;
    for (const r of recipients) {
      if (!r.email) { skipped++; continue; }
      const ok = await sendEmailNotification({ to: r.email, subject: personalize(subject, r.name), text: personalize(message, r.name), institutionId: req.institutionId, purpose: 'BULK_BROADCAST' });
      if (ok) sent++; else skipped++;
    }
    return sendSuccess(res, { totalRecipients: recipients.length, sent, skipped }, `Email sent to ${sent} of ${recipients.length} recipients`);
  } catch (err) {
    next(err);
  }
};

const broadcastWhatsapp = async (req, res, next) => {
  try {
    const { recipientGroup, courseId, message } = req.body;
    if (!message) throw new ValidationError('message is required');
    // a ready-made template's [blanks] (date, time, reason…) must be filled in first
    const blanks = require('../../../shared/messaging/systemSmsTemplates').blanksIn(message);
    if (blanks.length) throw new ValidationError(`Fill in ${[...new Set(blanks)].join(', ')} before sending`);

    const recipients = await resolveRecipients(req.institutionId, recipientGroup, courseId);
    let sent = 0;
    let skipped = 0;
    for (const r of recipients) {
      if (!r.phone) { skipped++; continue; }
      const ok = await sendWhatsAppNotification({ to: r.phone, message: personalize(message, r.name), institutionId: req.institutionId, purpose: 'BULK_BROADCAST' });
      if (ok) sent++; else skipped++;
    }
    return sendSuccess(res, { totalRecipients: recipients.length, sent, skipped }, `WhatsApp sent to ${sent} of ${recipients.length} recipients`);
  } catch (err) {
    next(err);
  }
};

/**
 * Message logs. Without ?page the latest 100 come back as before (older callers); with
 * ?page=&limit= (≤ 200) the whole history is paged, newest first, and can be narrowed by
 * status (SENT / FAILED / …), purpose, q (recipient or text contains) and from / to dates.
 */
const listLogs = (model, textFields, label) => async (req, res, next) => {
  try {
    const where = { institutionId: req.institutionId };
    if (req.query.page === undefined) {
      const logs = await prisma[model].findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 });
      return sendSuccess(res, logs, `${label} logs retrieved successfully`);
    }
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 25));
    if (req.query.status) where.status = String(req.query.status);
    if (req.query.purpose) where.purpose = String(req.query.purpose);
    const q = String(req.query.q || '').trim();
    if (q) where.OR = textFields.map((field) => ({ [field]: { contains: q, mode: 'insensitive' } }));
    const from = req.query.from ? new Date(req.query.from) : null;
    const to = req.query.to ? new Date(req.query.to) : null;
    if ((from && !Number.isNaN(from.getTime())) || (to && !Number.isNaN(to.getTime()))) {
      where.createdAt = {};
      if (from && !Number.isNaN(from.getTime())) where.createdAt.gte = from;
      if (to && !Number.isNaN(to.getTime())) { to.setHours(23, 59, 59, 999); where.createdAt.lte = to; }
    }
    const [logs, total] = await Promise.all([
      prisma[model].findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
      prisma[model].count({ where }),
    ]);
    return sendPaginated(res, logs, page, limit, total, `${label} logs retrieved successfully`);
  } catch (err) {
    next(err);
  }
};

const getWhatsappLogs = listLogs('whatsappLog', ['recipientPhone', 'message'], 'WhatsApp');
const getSmsLogs = listLogs('smsLog', ['recipientPhone', 'message'], 'SMS');
const getEmailLogs = listLogs('emailLog', ['recipientEmail', 'subject'], 'Email');

module.exports = {
  estimateSms,
  broadcastSms,
  broadcastEmail,
  broadcastWhatsapp,
  getSmsLogs,
  getEmailLogs,
  getWhatsappLogs,
  // Exported for notificationSchedulerController / the scheduled-dispatch job to reuse
  // the exact same audience resolution and {{name}} personalization — never duplicated.
  resolveRecipients,
  personalize,
  RECIPIENT_GROUPS,
};
