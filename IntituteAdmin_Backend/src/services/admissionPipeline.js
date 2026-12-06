/**
 * Admission pipeline — one view of the admission season, from first enquiry to admitted student.
 *
 *   ENQUIRY → APPLIED → DOCUMENTS → TEST → OFFER → ENROLLED (fee paid) → ADMITTED      (+ LOST)
 *
 * It sits on what already exists: an Enquiry (front office) is the ENQUIRY stage; a
 * PreAdmissionApplication's status gives every later stage (NEW / UNDER_REVIEW / SHORTLISTED =
 * APPLIED, DOCUMENTS_VERIFIED, TEST_SCHEDULED, OFFERED, ENROLLED, CONVERTED = ADMITTED,
 * REJECTED / WITHDRAWN = LOST). "Convert to application" turns an enquiry into an application
 * without retyping; the enquiry is then represented by its application. Admitting (creating the
 * student) stays the existing "Admit" action. Every move is written to AdmissionStageLog.
 */
const prisma = require('../../../shared/database/client');
const { ValidationError, NotFoundError, ConflictError } = require('../../../shared/errors/customErrors');
const { createApplicationWithNumber } = require('./preAdmissionCore');

const DAY = 24 * 60 * 60 * 1000;
const STAGES = [
  { key: 'ENQUIRY', label: 'Enquiry' },
  { key: 'APPLIED', label: 'Applied' },
  { key: 'DOCUMENTS', label: 'Documents verified' },
  { key: 'TEST', label: 'Test / interview' },
  { key: 'OFFER', label: 'Offer made' },
  { key: 'ENROLLED', label: 'Fee paid / enrolled' },
  { key: 'ADMITTED', label: 'Admitted' },
  { key: 'LOST', label: 'Lost / withdrawn' },
];
const ORDER = STAGES.filter((s) => s.key !== 'LOST').map((s) => s.key);
const STAGE_LABEL = Object.fromEntries(STAGES.map((s) => [s.key, s.label]));

const APP_STAGE = {
  NEW: 'APPLIED', UNDER_REVIEW: 'APPLIED', SHORTLISTED: 'APPLIED', DOCUMENTS_VERIFIED: 'DOCUMENTS', TEST_SCHEDULED: 'TEST',
  OFFERED: 'OFFER', ENROLLED: 'ENROLLED', CONVERTED: 'ADMITTED', REJECTED: 'LOST', WITHDRAWN: 'LOST',
};
const STAGE_STATUS = { APPLIED: 'UNDER_REVIEW', DOCUMENTS: 'DOCUMENTS_VERIFIED', TEST: 'TEST_SCHEDULED', OFFER: 'OFFERED', ENROLLED: 'ENROLLED' };
const OPEN_ENQUIRY = ['NEW', 'CONTACTED', 'FOLLOW_UP'];
const CLOSED_APP = ['CONVERTED', 'REJECTED', 'WITHDRAWN'];
const OFFER_COUNTS = ['OFFERED', 'ENROLLED', 'CONVERTED'];

const appStage = (a) => APP_STAGE[a.status] || 'APPLIED';
const enquiryStage = (e) => (e.status === 'LOST' ? 'LOST' : e.status === 'CONVERTED' ? (e.convertedStudentId && !e.convertedApplicationId ? 'ADMITTED' : 'APPLIED') : 'ENQUIRY');
const classOf = (a) => a.classAppliedFor || a.courseApplied || '';
const fullName = (a) => `${a.studentFirstName || ''} ${a.studentLastName || ''}`.trim();
const endOfToday = (now = new Date()) => { const d = new Date(now); d.setHours(23, 59, 59, 999); return d; };
// a follow-up date is a day (stored as midnight) — it is overdue only from the next day, never earlier the same day
const startOfToday = (now = new Date()) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d; };

const staffNames = async (db, ids) => {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return new Map();
  const rows = await db.staff.findMany({ where: { id: { in: list } }, select: { id: true, firstName: true, lastName: true, userId: true } });
  return new Map(rows.map((s) => [s.id, { name: `${s.firstName} ${s.lastName}`.trim() || 'Staff', userId: s.userId }]));
};

const log = (db, { institutionId, applicationId = null, enquiryId = null, fromStage, toStage, note, userId }) => db.admissionStageLog.create({
  data: { institutionId, applicationId, enquiryId, fromStage: fromStage || null, toStage, note: note ? String(note).slice(0, 500) : null, byUserId: userId || null },
});

// ------------------------------------------------------------------ the board
const appWhere = (institutionId, { academicYear, className, search, counsellorId }) => ({
  institutionId,
  ...(academicYear ? { academicYear } : {}),
  ...(className ? { OR: [{ classAppliedFor: className }, { courseApplied: className }] } : {}),
  ...(counsellorId ? { counsellorId } : {}),
  ...(search ? { AND: [{ OR: ['studentFirstName', 'studentLastName', 'parentPhone', 'applicationNumber', 'parentName'].map((f) => ({ [f]: { contains: search, mode: 'insensitive' } })) }] } : {}),
});
const enquiryWhere = (institutionId, { className, search, counsellorId }) => ({
  institutionId,
  ...(className ? { classAppliedFor: className } : {}),
  ...(counsellorId ? { counsellorId } : {}),
  ...(search ? { OR: ['studentName', 'parentName', 'phone'].map((f) => ({ [f]: { contains: search, mode: 'insensitive' } })) } : {}),
});

const appCard = (a, names, now) => ({
  kind: 'APPLICATION', id: a.id, number: a.applicationNumber, name: fullName(a), className: classOf(a), phone: a.parentPhone, parentName: a.parentName,
  source: a.source, status: a.status, stage: appStage(a), followUpDate: a.followUpDate, testAt: a.testAt, testVenue: a.testVenue, testResult: a.testResult,
  feePaid: a.feePaid, counsellorId: a.counsellorId, counsellor: names.get(a.counsellorId)?.name || null, lostReason: a.lostReason,
  daysInStage: Math.floor((now - new Date(a.stageChangedAt || a.createdAt)) / DAY),
  overdue: Boolean(a.followUpDate && new Date(a.followUpDate) < startOfToday(now) && !CLOSED_APP.includes(a.status)),
});
const enquiryCard = (e, names, now) => ({
  kind: 'ENQUIRY', id: e.id, number: null, name: e.studentName, className: e.classAppliedFor || '', phone: e.phone, parentName: e.parentName,
  source: e.source, status: e.status, stage: enquiryStage(e), followUpDate: e.followUpDate, counsellorId: e.counsellorId, counsellor: names.get(e.counsellorId)?.name || null,
  lostReason: e.lostReason, daysInStage: Math.floor((now - new Date(e.updatedAt || e.createdAt)) / DAY),
  overdue: Boolean(e.followUpDate && new Date(e.followUpDate) < startOfToday(now) && OPEN_ENQUIRY.includes(e.status)),
});

/**
 * Columns with their cards (up to `perColumn` each, newest movement first) and true counts.
 * includeEnquiries: false when the Front Office module is off.
 */
const getBoard = async (db, institutionId, filters = {}, { includeEnquiries = true, perColumn = 100, now = new Date() } = {}) => {
  const apps = await db.preAdmissionApplication.findMany({
    where: appWhere(institutionId, filters),
    orderBy: [{ stageChangedAt: 'desc' }, { createdAt: 'desc' }],
    take: 5000,
  });
  const enquiries = includeEnquiries && !filters.academicYear
    ? await db.enquiry.findMany({ where: { ...enquiryWhere(institutionId, filters), status: { in: [...OPEN_ENQUIRY, 'LOST'] } }, orderBy: { updatedAt: 'desc' }, take: 5000 })
    : [];
  const names = await staffNames(db, [...apps.map((a) => a.counsellorId), ...enquiries.map((e) => e.counsellorId)]);
  const cards = [...enquiries.map((e) => enquiryCard(e, names, now)), ...apps.map((a) => appCard(a, names, now))];
  const columns = STAGES.map((s) => {
    const inStage = cards.filter((c) => c.stage === s.key);
    return { stage: s.key, label: s.label, count: inStage.length, cards: inStage.slice(0, perColumn) };
  });
  const seats = await seatStatus(db, institutionId, filters.academicYear);
  return { stages: STAGES, columns, seats, truncated: apps.length >= 5000 || enquiries.length >= 5000 };
};

// ------------------------------------------------------------------ seats
/** Seats per class against offers (OFFERED + ENROLLED + ADMITTED). academicYear '' = seats that apply to any year. */
const seatStatus = async (db, institutionId, academicYear) => {
  const seats = await db.admissionSeat.findMany({ where: { institutionId, ...(academicYear ? { academicYear: { in: [academicYear, ''] } } : {}) }, orderBy: { className: 'asc' } });
  if (!seats.length) return [];
  const apps = await db.preAdmissionApplication.findMany({
    where: { institutionId, status: { in: OFFER_COUNTS } },
    select: { classAppliedFor: true, courseApplied: true, academicYear: true },
  });
  return seats.map((s) => {
    const filled = apps.filter((a) => classOf(a).toLowerCase() === s.className.toLowerCase() && (!s.academicYear || a.academicYear === s.academicYear)).length;
    return { id: s.id, className: s.className, academicYear: s.academicYear, seats: s.seats, filled, remaining: s.seats - filled };
  });
};

const setSeats = async (db, institutionId, rows) => {
  if (!Array.isArray(rows)) throw new ValidationError('seats must be a list');
  const out = [];
  for (const r of rows) {
    const className = String(r.className || '').trim();
    const academicYear = String(r.academicYear || '').trim();
    const seats = parseInt(r.seats, 10);
    if (!className) throw new ValidationError('Each row needs a class');
    if (!(seats >= 0)) throw new ValidationError(`Seats for ${className} must be zero or more`);
    if (r.remove) {
      await db.admissionSeat.deleteMany({ where: { institutionId, academicYear, className } });
      continue;
    }
    out.push(await db.admissionSeat.upsert({
      where: { institutionId_academicYear_className: { institutionId, academicYear, className } },
      update: { seats }, create: { institutionId, academicYear, className, seats },
    }));
  }
  return out;
};

// ------------------------------------------------------------------ moving a card
const loadApp = async (db, institutionId, id) => {
  const a = await db.preAdmissionApplication.findFirst({ where: { id, institutionId } });
  if (!a) throw new NotFoundError('Application not found');
  return a;
};
const loadEnquiry = async (db, institutionId, id) => {
  const e = await db.enquiry.findFirst({ where: { id, institutionId } });
  if (!e) throw new NotFoundError('Enquiry not found');
  return e;
};

/** Enquiry → application: the details already entered are carried over; the enquiry is closed as converted. */
const convertEnquiry = async (db, institutionId, enquiryId, { userId, code } = {}) => {
  const e = await loadEnquiry(db, institutionId, enquiryId);
  if (e.convertedApplicationId) {
    const existing = await db.preAdmissionApplication.findFirst({ where: { id: e.convertedApplicationId, institutionId } });
    if (existing) return { application: existing, already: true };
  }
  // an enquiry marked CONVERTED by hand (before Convert existed) has no application — create it now
  const parts = String(e.studentName || '').trim().split(/\s+/);
  const first = parts.shift() || e.studentName;
  const { application } = await createApplicationWithNumber({
    institutionId, code,
    data: {
      studentFirstName: first, studentLastName: parts.join(' ') || null, parentName: e.parentName || null, parentPhone: e.phone, parentEmail: e.email || null,
      classAppliedFor: e.classAppliedFor || null, source: 'MANUAL', enquiryId: e.id, counsellorId: e.counsellorId || null, followUpDate: e.followUpDate || null,
      status: 'UNDER_REVIEW', stageChangedAt: new Date(), reviewNotes: e.notes || null,
    },
  });
  await db.enquiry.update({ where: { id: e.id }, data: { status: 'CONVERTED', convertedApplicationId: application.id } });
  await log(db, { institutionId, enquiryId: e.id, applicationId: application.id, fromStage: 'ENQUIRY', toStage: 'APPLIED', note: `Converted to application ${application.applicationNumber}`, userId });
  return { application, already: false };
};

const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const firstWord = (n) => String(n || '').trim().split(/\s+/)[0].toLowerCase();

/** Applications that look like this enquiry's (same parent phone and same student first name) — shown
 * as a warning before converting; converting is still allowed. */
const enquiryDuplicates = async (db, institutionId, enquiryId) => {
  const e = await loadEnquiry(db, institutionId, enquiryId);
  const phone = last10(e.phone);
  if (phone.length < 6) return [];
  const candidates = await db.preAdmissionApplication.findMany({
    where: { institutionId, parentPhone: { contains: phone.slice(-4) }, ...(e.convertedApplicationId && { id: { not: e.convertedApplicationId } }) },
    select: { id: true, applicationNumber: true, status: true, studentFirstName: true, studentLastName: true, parentPhone: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  return candidates
    .filter((a) => last10(a.parentPhone) === phone && firstWord(a.studentFirstName) === firstWord(e.studentName))
    .map(({ parentPhone, ...a }) => ({ ...a, studentName: [a.studentFirstName, a.studentLastName].filter(Boolean).join(' ') }));
};

/**
 * Move one card. kind APPLICATION | ENQUIRY; toStage one of STAGES (not ADMITTED — that is the
 * Admit action, which creates the student). LOST needs a reason; lostType REJECTED | WITHDRAWN.
 * OFFER checks the class's seats: refused when full unless overrideSeats (then noted in the log).
 */
const moveCard = async (db, institutionId, { kind, id, toStage, note, lostReason, lostType = 'WITHDRAWN', overrideSeats = false, userId, code }) => {
  if (!STAGE_LABEL[toStage]) throw new ValidationError(`Unknown stage ${toStage}`);
  if (toStage === 'ADMITTED') throw new ValidationError('Admitting creates the student — use "Admit" on the application');

  if (kind === 'ENQUIRY') {
    const e = await loadEnquiry(db, institutionId, id);
    const from = enquiryStage(e);
    if (toStage === 'LOST') {
      if (!String(lostReason || '').trim()) throw new ValidationError('Say why this enquiry was lost');
      await db.enquiry.update({ where: { id }, data: { status: 'LOST', lostReason: String(lostReason).slice(0, 300) } });
      await log(db, { institutionId, enquiryId: id, fromStage: from, toStage: 'LOST', note: lostReason, userId });
      return { kind, id, stage: 'LOST' };
    }
    if (toStage === 'ENQUIRY') {
      if (from !== 'LOST') return { kind, id, stage: from };
      await db.enquiry.update({ where: { id }, data: { status: 'FOLLOW_UP', lostReason: null } });
      await log(db, { institutionId, enquiryId: id, fromStage: 'LOST', toStage: 'ENQUIRY', note, userId });
      return { kind, id, stage: 'ENQUIRY' };
    }
    if (toStage !== 'APPLIED') throw new ValidationError('An enquiry first becomes an application — move it to "Applied"');
    const r = await convertEnquiry(db, institutionId, id, { userId, code });
    return { kind: 'APPLICATION', id: r.application.id, stage: 'APPLIED', converted: true, applicationNumber: r.application.applicationNumber };
  }

  if (kind !== 'APPLICATION') throw new ValidationError('kind must be ENQUIRY or APPLICATION');
  const a = await loadApp(db, institutionId, id);
  const from = appStage(a);
  if (a.status === 'CONVERTED') throw new ValidationError('Already admitted as a student');
  if (toStage === 'ENQUIRY') throw new ValidationError('An application cannot go back to an enquiry');
  if (from === toStage) return { kind, id, stage: from };

  const data = { stageChangedAt: new Date() };
  let logNote = note;
  if (toStage === 'LOST') {
    if (!String(lostReason || '').trim()) throw new ValidationError('Say why this application was lost');
    if (!['REJECTED', 'WITHDRAWN'].includes(lostType)) throw new ValidationError('lostType must be REJECTED or WITHDRAWN');
    Object.assign(data, { status: lostType, lostAtStage: from, lostReason: String(lostReason).slice(0, 300) });
    logNote = `${lostType === 'REJECTED' ? 'Rejected' : 'Withdrawn'}: ${lostReason}`;
  } else {
    data.status = STAGE_STATUS[toStage];
    if (from === 'LOST') Object.assign(data, { lostAtStage: null, lostReason: null });
    if (toStage === 'OFFER') {
      data.offeredAt = a.offeredAt || new Date();
      const seat = (await seatStatus(db, institutionId, a.academicYear)).find((s) => s.className.toLowerCase() === classOf(a).toLowerCase() && (!s.academicYear || s.academicYear === a.academicYear));
      if (seat && seat.remaining <= 0 && !OFFER_COUNTS.includes(a.status)) {
        if (!overrideSeats) throw new ConflictError(`${seat.className} is full: ${seat.filled} of ${seat.seats} seats already offered. Confirm to offer anyway.`);
        logNote = `${note ? `${note} — ` : ''}offered over the ${seat.seats}-seat limit`;
      }
    }
    if (toStage === 'ENROLLED' && !a.enrolledAt) data.enrolledAt = new Date();
  }
  await db.preAdmissionApplication.update({ where: { id }, data });
  await log(db, { institutionId, applicationId: id, fromStage: from, toStage, note: logNote, userId });
  return { kind, id, stage: toStage };
};

/** Follow-up date, counsellor and a note on one card (no stage change). */
const updateCard = async (db, institutionId, { kind, id, followUpDate, counsellorId, note, userId }) => {
  const data = {};
  if (followUpDate !== undefined) {
    const d = followUpDate ? new Date(followUpDate) : null;
    if (d && Number.isNaN(d.getTime())) throw new ValidationError('Invalid follow-up date');
    data.followUpDate = d;
  }
  if (counsellorId !== undefined) {
    if (counsellorId) {
      const s = await db.staff.findFirst({ where: { id: counsellorId, institutionId }, select: { id: true } });
      if (!s) throw new ValidationError('Counsellor not found in this institution');
    }
    data.counsellorId = counsellorId || null;
  }
  if (kind === 'ENQUIRY') {
    const e = await loadEnquiry(db, institutionId, id);
    if (note) data.notes = [e.notes, `${new Date().toLocaleDateString('en-IN')}: ${note}`].filter(Boolean).join('\n').slice(-4000);
    if (data.followUpDate && e.status === 'NEW') data.status = 'FOLLOW_UP';
    await db.enquiry.update({ where: { id }, data });
  } else {
    const a = await loadApp(db, institutionId, id);
    if (note) data.reviewNotes = [a.reviewNotes, `${new Date().toLocaleDateString('en-IN')}: ${note}`].filter(Boolean).join('\n').slice(-4000);
    await db.preAdmissionApplication.update({ where: { id }, data });
  }
  if (note) await log(db, { institutionId, [kind === 'ENQUIRY' ? 'enquiryId' : 'applicationId']: id, fromStage: null, toStage: 'NOTE', note, userId });
  return { kind, id };
};

// ------------------------------------------------------------------ follow-ups
/** Due today and overdue, oldest first. */
const followUps = async (db, institutionId, { counsellorId, now = new Date() } = {}) => {
  const until = endOfToday(now);
  const [enquiries, apps] = await Promise.all([
    db.enquiry.findMany({ where: { institutionId, status: { in: OPEN_ENQUIRY }, followUpDate: { lte: until }, ...(counsellorId ? { counsellorId } : {}) }, orderBy: { followUpDate: 'asc' }, take: 1000 }),
    db.preAdmissionApplication.findMany({ where: { institutionId, status: { notIn: CLOSED_APP }, followUpDate: { lte: until }, ...(counsellorId ? { counsellorId } : {}) }, orderBy: { followUpDate: 'asc' }, take: 1000 }),
  ]);
  const names = await staffNames(db, [...apps.map((a) => a.counsellorId), ...enquiries.map((e) => e.counsellorId)]);
  const startToday = new Date(now); startToday.setHours(0, 0, 0, 0);
  const rows = [...enquiries.map((e) => enquiryCard(e, names, now)), ...apps.map((a) => appCard(a, names, now))]
    .map((c) => ({ ...c, due: new Date(c.followUpDate) < startToday ? 'OVERDUE' : 'TODAY', daysOverdue: Math.max(0, Math.floor((startToday - new Date(c.followUpDate)) / DAY)) }))
    .sort((x, y) => new Date(x.followUpDate) - new Date(y.followUpDate));
  return { rows, overdue: rows.filter((r) => r.due === 'OVERDUE').length, today: rows.filter((r) => r.due === 'TODAY').length };
};

// ------------------------------------------------------------------ tests / interviews
const fill = (tpl, v) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => (v[k] !== undefined ? String(v[k]) : m));
const DEFAULT_TEST_SMS = '{institution}: {name}\'s admission {kind} is on {date} at {time}, {venue}. Please arrive 15 minutes early.';

/** Fixes a test / interview for several applications and (optionally) tells the families by SMS / email. */
const scheduleTest = async (db, institutionId, { applicationIds, testAt, venue, kind = 'test', sms = true, email = true, message, userId }) => {
  const { sendSMSNotification, sendEmailNotification } = require('../../../shared/utils/notifications');
  const ids = [...new Set(Array.isArray(applicationIds) ? applicationIds : [])].slice(0, 500);
  if (!ids.length) throw new ValidationError('Choose at least one application');
  const at = new Date(testAt);
  if (Number.isNaN(at.getTime())) throw new ValidationError('Choose the date and time');
  if (!String(venue || '').trim()) throw new ValidationError('Say where it is (venue)');
  // only families before the offer — an offered / enrolled / admitted / lost one is never moved back
  const apps = await db.preAdmissionApplication.findMany({ where: { id: { in: ids }, institutionId, status: { in: ['NEW', 'UNDER_REVIEW', 'SHORTLISTED', 'DOCUMENTS_VERIFIED', 'TEST_SCHEDULED'] } } });
  const inst = await db.institution.findUnique({ where: { id: institutionId }, select: { name: true } });
  const date = at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const time = at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  const smsLang = require('../../../shared/sms/smsLanguage');
  const lang = message ? 'EN' : await smsLang.schoolLanguage(db, institutionId);
  const smsDefault = (a) => smsLang.smsText('ADMISSION_TEST', lang, {
    institution: inst?.name || '', name: fullName(a), kind: smsLang.smsText(kind === 'interview' ? 'KIND_INTERVIEW' : 'KIND_TEST', lang),
    date: smsLang.smsDate(at, lang), time: lang === 'EN' ? time : at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }), venue,
  });
  const out = { scheduled: 0, sms: 0, email: 0, skipped: ids.length - apps.length };
  for (const a of apps) {
    const from = appStage(a);
    await db.preAdmissionApplication.update({ where: { id: a.id }, data: { status: 'TEST_SCHEDULED', testAt: at, testVenue: String(venue).slice(0, 200), testResult: null, testScore: null, stageChangedAt: new Date() } });
    await log(db, { institutionId, applicationId: a.id, fromStage: from, toStage: 'TEST', note: `${kind === 'interview' ? 'Interview' : 'Test'} on ${date} ${time}, ${venue}`, userId });
    out.scheduled += 1;
    const text = fill(message || DEFAULT_TEST_SMS, { institution: inst?.name || '', name: fullName(a), kind: kind === 'interview' ? 'interview' : 'test', date, time, venue });
    if (sms && a.parentPhone && await sendSMSNotification({ to: a.parentPhone, message: message ? text : smsDefault(a), institutionId, purpose: 'ADMISSION' }).catch(() => false)) out.sms += 1;
    if (email && a.parentEmail && await sendEmailNotification({ to: a.parentEmail, subject: `Admission ${kind} — ${fullName(a)}`, text, institutionId, purpose: 'ADMISSION' }).catch(() => false)) out.email += 1;
  }
  return out;
};

const setTestResult = async (db, institutionId, { id, result, score, note, userId }) => {
  if (!['PASS', 'FAIL', 'ABSENT'].includes(result)) throw new ValidationError('result must be PASS, FAIL or ABSENT');
  const a = await loadApp(db, institutionId, id);
  if (!a.testAt) throw new ValidationError('No test / interview was scheduled for this application');
  const s = score === undefined || score === null || score === '' ? null : Number(score);
  if (s !== null && !Number.isFinite(s)) throw new ValidationError('Score must be a number');
  await db.preAdmissionApplication.update({ where: { id }, data: { testResult: result, testScore: s } });
  await log(db, { institutionId, applicationId: id, fromStage: 'TEST', toStage: 'TEST_RESULT', note: `${result}${s !== null ? ` (${s})` : ''}${note ? ` — ${note}` : ''}`, userId });
  return { id, result, score: s };
};

// ------------------------------------------------------------------ message a stage
/** SMS / email everyone in one stage (optionally one class). {name} and {institution} are filled in. */
const messageStage = async (db, institutionId, { stage, channel = 'SMS', message, subject, className, academicYear, userId }) => {
  const { sendSMSNotification, sendEmailNotification } = require('../../../shared/utils/notifications');
  if (!STAGE_LABEL[stage]) throw new ValidationError(`Unknown stage ${stage}`);
  if (!['SMS', 'EMAIL'].includes(channel)) throw new ValidationError('channel must be SMS or EMAIL');
  const text = String(message || '').trim();
  if (!text) throw new ValidationError('Write the message');
  if (channel === 'SMS' && text.length > 300) throw new ValidationError('An SMS can be at most 300 characters');
  const board = await getBoard(db, institutionId, { className, academicYear }, { perColumn: 1000 });
  const cards = board.columns.find((c) => c.stage === stage).cards;
  const inst = await db.institution.findUnique({ where: { id: institutionId }, select: { name: true } });
  const emails = new Map();
  if (channel === 'EMAIL') {
    const appIds = cards.filter((c) => c.kind === 'APPLICATION').map((c) => c.id);
    const enqIds = cards.filter((c) => c.kind === 'ENQUIRY').map((c) => c.id);
    (await db.preAdmissionApplication.findMany({ where: { id: { in: appIds } }, select: { id: true, parentEmail: true } })).forEach((r) => emails.set(r.id, r.parentEmail));
    (await db.enquiry.findMany({ where: { id: { in: enqIds } }, select: { id: true, email: true } })).forEach((r) => emails.set(r.id, r.email));
  }
  const seen = new Set();
  const out = { recipients: 0, sent: 0, skipped: 0 };
  for (const c of cards) {
    const to = channel === 'SMS' ? c.phone : emails.get(c.id);
    if (!to || seen.has(to)) { out.skipped += 1; continue; }
    seen.add(to);
    out.recipients += 1;
    const body = fill(text, { name: c.name, institution: inst?.name || '' });
    const ok = channel === 'SMS'
      ? await sendSMSNotification({ to, message: body, institutionId, purpose: 'ADMISSION' }).catch(() => false)
      : await sendEmailNotification({ to, subject: subject || `${inst?.name || 'Admissions'} — admission update`, text: body, institutionId, purpose: 'ADMISSION' }).catch(() => false);
    if (ok) out.sent += 1;
  }
  await db.auditLog.create({ data: { institutionId, userId: userId || null, action: 'ADMISSION_STAGE_MESSAGE', module: 'ADMISSIONS', entity: 'AdmissionStage', entityId: stage, newValues: { stage, channel, className: className || null, ...out } } }).catch(() => {});
  return out;
};

// ------------------------------------------------------------------ reports
/**
 * Funnel (how many leads reached each stage, and conversion from the first), by source, by
 * counsellor, and the top reasons for losing families. A lead = an application, or an enquiry that
 * never became one. from / to filter by when the lead came in.
 */
const report = async (db, institutionId, { academicYear, from, to } = {}) => {
  const created = {};
  if (from) created.gte = new Date(from);
  if (to) { const t = new Date(to); t.setHours(23, 59, 59, 999); created.lte = t; }
  const when = Object.keys(created).length ? { createdAt: created } : {};
  const apps = await db.preAdmissionApplication.findMany({ where: { institutionId, ...when, ...(academicYear ? { academicYear } : {}) }, select: { id: true, status: true, source: true, enquiryId: true, counsellorId: true, lostAtStage: true, lostReason: true } });
  const enquiries = academicYear ? [] : await db.enquiry.findMany({ where: { institutionId, ...when }, select: { id: true, status: true, source: true, counsellorId: true, lostReason: true, convertedApplicationId: true, convertedStudentId: true } });
  const enqSource = new Map((await db.enquiry.findMany({ where: { id: { in: apps.map((a) => a.enquiryId).filter(Boolean) } }, select: { id: true, source: true } })).map((e) => [e.id, e.source]));

  const leads = [
    ...apps.map((a) => {
      const st = appStage(a);
      const reached = st === 'LOST' ? ORDER.indexOf(a.lostAtStage || 'APPLIED') : ORDER.indexOf(st);
      return { source: a.enquiryId ? enqSource.get(a.enquiryId) || 'WALK_IN' : a.source, counsellorId: a.counsellorId, reached, admitted: st === 'ADMITTED', lost: st === 'LOST', reason: a.lostReason };
    }),
    // enquiries that never became an application (the converted ones are counted through their application)
    ...enquiries.filter((e) => !e.convertedApplicationId).map((e) => {
      const st = enquiryStage(e);
      return { source: e.source, counsellorId: e.counsellorId, reached: st === 'ADMITTED' ? ORDER.indexOf('ADMITTED') : 0, admitted: st === 'ADMITTED', lost: st === 'LOST', reason: e.lostReason };
    }),
  ];
  const total = leads.length;
  const funnel = ORDER.map((key, i) => {
    const n = leads.filter((l) => l.reached >= i).length;
    return { stage: key, label: i === 0 ? 'All leads' : STAGE_LABEL[key], count: n, percent: total ? Math.round((n / total) * 1000) / 10 : 0 };
  });
  const group = (keyOf) => {
    const m = new Map();
    leads.forEach((l) => {
      const k = keyOf(l) || 'UNASSIGNED';
      const g = m.get(k) || { key: k, leads: 0, admitted: 0, lost: 0 };
      g.leads += 1; if (l.admitted) g.admitted += 1; if (l.lost) g.lost += 1;
      m.set(k, g);
    });
    return [...m.values()].map((g) => ({ ...g, conversion: g.leads ? Math.round((g.admitted / g.leads) * 1000) / 10 : 0 })).sort((x, y) => y.leads - x.leads);
  };
  const names = await staffNames(db, leads.map((l) => l.counsellorId));
  const reasons = new Map();
  leads.filter((l) => l.lost && l.reason).forEach((l) => { const k = l.reason.trim().toLowerCase(); reasons.set(k, { reason: l.reason.trim(), count: (reasons.get(k)?.count || 0) + 1 }); });
  return {
    total,
    admitted: leads.filter((l) => l.admitted).length,
    lost: leads.filter((l) => l.lost).length,
    funnel,
    bySource: group((l) => l.source),
    byCounsellor: group((l) => l.counsellorId).map((g) => ({ ...g, name: g.key === 'UNASSIGNED' ? 'Not assigned' : names.get(g.key)?.name || 'Staff' })),
    lostReasons: [...reasons.values()].sort((x, y) => y.count - x.count).slice(0, 10),
  };
};

/** One card's history (newest first). */
const history = async (db, institutionId, { kind, id }) => {
  const where = kind === 'ENQUIRY' ? { enquiryId: id } : { applicationId: id };
  const rows = await db.admissionStageLog.findMany({ where: { institutionId, ...where }, orderBy: { createdAt: 'desc' }, take: 200 });
  const users = new Map((await db.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.byUserId).filter(Boolean))] } }, select: { id: true, email: true, staff: { select: { firstName: true, lastName: true } } } }))
    .map((u) => [u.id, u.staff ? `${u.staff.firstName} ${u.staff.lastName}`.trim() : u.email]));
  return rows.map((r) => ({ ...r, fromLabel: STAGE_LABEL[r.fromStage] || r.fromStage, toLabel: STAGE_LABEL[r.toStage] || (r.toStage === 'NOTE' ? 'Note' : r.toStage === 'TEST_RESULT' ? 'Test result' : r.toStage), by: users.get(r.byUserId) || null }));
};

/**
 * Daily reminder (job, 9 am India time): each counsellor gets one in-app message with their follow-ups
 * due today / overdue; unassigned ones go to the institution's admins. Once a day per person
 * (a Notification of type ADMISSION_FOLLOWUP is the marker). Returns how many were sent.
 */
/** One institution's follow-up reminders (the automation scheduler calls this at the school's chosen time). */
const sendInstitutionFollowUps = async (db, institutionId, now = new Date()) => {
  const { pushNotificationsBatch } = require('../../../shared/utils/notificationCenter');
  const { getInstitutionEnabledModules } = require('../../../shared/appModules/resolveAppModules');
  const startToday = new Date(now); startToday.setHours(0, 0, 0, 0);
  if (!(await getInstitutionEnabledModules(institutionId)).includes('pre_admission')) return 0;
  const { rows } = await followUps(db, institutionId, { now });
  if (!rows.length) return 0;
  const byOwner = new Map();
  rows.forEach((r) => { const k = r.counsellorId || 'ADMINS'; byOwner.set(k, [...(byOwner.get(k) || []), r]); });
  const owners = await staffNames(db, [...byOwner.keys()].filter((k) => k !== 'ADMINS'));
  const admins = byOwner.has('ADMINS') ? (await db.user.findMany({ where: { institutionId, role: 'INSTITUTE_ADMIN', status: 'ACTIVE', deletedAt: null }, select: { id: true } })).map((u) => u.id) : [];
  const items = [];
  for (const [owner, list] of byOwner) {
    const userIds = owner === 'ADMINS' ? admins : [owners.get(owner)?.userId].filter(Boolean);
    if (!userIds.length) continue;
    const done = new Set((await db.notification.findMany({ where: { userId: { in: userIds }, type: 'ADMISSION_FOLLOWUP', createdAt: { gte: startToday } }, select: { userId: true } })).map((n) => n.userId));
    const todo = userIds.filter((u) => !done.has(u));
    if (!todo.length) continue;
    const overdue = list.filter((r) => r.due === 'OVERDUE').length;
    const names = list.slice(0, 3).map((r) => r.name).join(', ') + (list.length > 3 ? ` +${list.length - 3} more` : '');
    items.push({
      userIds: todo, institutionId, type: 'ADMISSION_FOLLOWUP', link: '/admin/admissions/pipeline?tab=followups',
      title: `${list.length} admission follow-up${list.length === 1 ? '' : 's'} today`,
      message: `${overdue ? `${overdue} overdue. ` : ''}${owner === 'ADMINS' ? 'Not assigned to anyone: ' : ''}${names}`,
    });
  }
  return items.length ? (await pushNotificationsBatch(items)).reduce((t, n) => t + n, 0) : 0;
};

/** Every active institution (kept for scripts; the automation scheduler runs schools one by one). */
const sendFollowUpReminders = async (db, now = new Date()) => {
  const institutions = await db.institution.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
  let sent = 0;
  for (const { id: institutionId } of institutions) {
    try {
      sent += await sendInstitutionFollowUps(db, institutionId, now);
    } catch (err) {
      require('../../../shared/utils/logger').error(`Admission follow-up reminders failed for ${institutionId}: ${err.message}`);
    }
  }
  return sent;
};

module.exports = {
  sendFollowUpReminders, sendInstitutionFollowUps,
  STAGES, ORDER, appStage, enquiryStage,
  getBoard, seatStatus, setSeats, moveCard, convertEnquiry, enquiryDuplicates, updateCard, followUps, scheduleTest, setTestResult, messageStage, report, history,
};
