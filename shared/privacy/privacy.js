/**
 * DPDP Act 2023 — consent, "download my data", and correction / deletion requests.
 *
 *   Consent    students and parents accept the privacy notice (shared/privacy/notice.js) at their first login and
 *              again when its version changes; the school can record a parent's signed consent at admission.
 *   My data    one JSON file with everything held about the student (and the parent's own details), unmasked —
 *              it is their own data; written to the audit log (DATA_EXPORT).
 *   Requests   CORRECTION / DELETION requests to the school, due in 30 days; the Institute Admin answers them.
 */
const { NOTICE, NOTICE_VERSION } = require('./notice');
const { ValidationError, NotFoundError, AuthorizationError } = require('../errors/customErrors');

const FAMILY = ['STUDENT', 'PARENT'];
const RESPONSE_DAYS = 30;
const REQUEST_TYPES = ['CORRECTION', 'DELETION'];
const REQUEST_STATUS = ['OPEN', 'IN_PROGRESS', 'DONE', 'REJECTED'];

// ------------------------------------------------------------------ consent
/** The students this login decides for: a student → themself; a parent → all their children at the school. */
const familyStudentIds = async (db, user) => {
  if (user.role === 'STUDENT') return user.studentId ? [user.studentId] : [];
  if (user.role === 'PARENT') {
    const kids = await db.parentStudent.findMany({ where: { parent: { userId: user.id } }, select: { studentId: true } });
    return kids.map((k) => k.studentId);
  }
  return [];
};

const consentStatus = async (db, user) => {
  if (!FAMILY.includes(user.role)) return { required: false, notice: NOTICE };
  const last = await db.privacyConsent.findFirst({ where: { userId: user.id, noticeVersion: NOTICE_VERSION }, orderBy: { acceptedAt: 'desc' } });
  return { required: !last, acceptedAt: last?.acceptedAt || null, version: NOTICE_VERSION, notice: NOTICE };
};

const acceptConsent = async (db, user, req) => {
  if (!FAMILY.includes(user.role)) throw new AuthorizationError('Only students and parents accept the privacy notice here');
  const forStudentIds = user.role === 'PARENT' ? await familyStudentIds(db, user) : null;
  return db.privacyConsent.create({
    data: {
      userId: user.id, institutionId: user.institutionId || null, noticeVersion: NOTICE_VERSION, method: 'LOGIN', forStudentIds,
      ipAddress: req?.ip || null, userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 300) || null,
    },
  });
};

/** Admission: the school records that the parent signed the consent form. */
const recordAdmissionConsent = async (db, { parentUserId, studentId, institutionId, recordedById }) => {
  if (!parentUserId) return null;
  return db.privacyConsent.create({ data: { userId: parentUserId, institutionId, noticeVersion: NOTICE_VERSION, method: 'ADMISSION', forStudentIds: [studentId], recordedById: recordedById || null } });
};

// ------------------------------------------------------------------ download my data
const omit = (o, keys) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !keys.includes(k)));

/** Everything held about one student, for the student / their parent. Unmasked (their own data). */
const myData = async (db, user, studentId) => {
  const allowed = await familyStudentIds(db, user);
  const sid = studentId || allowed[0];
  if (!sid || !allowed.includes(sid)) throw new AuthorizationError('You can download only your own (or your child\'s) data');
  const [student, attendance, marks, fees, payments, documents, health, discipline, leave, appointments, consents, requests] = await Promise.all([
    db.student.findUnique({ where: { id: sid }, include: { course: { select: { name: true } }, section: { select: { name: true } }, parents: { select: { relation: true, parent: true } }, user: { select: { email: true, mobile: true, createdAt: true, lastLoginAt: true } } } }),
    db.attendanceRecord.findMany({ where: { studentId: sid }, select: { status: true, remarks: true, session: { select: { date: true, periodNumber: true, subject: { select: { name: true } } } } }, orderBy: { session: { date: 'asc' } } }),
    db.studentMark.findMany({ where: { studentId: sid }, select: { marksObtained: true, grade: true, isAbsent: true, examSchedule: { select: { maxMarks: true, subject: { select: { name: true } }, exam: { select: { name: true } } } } } }),
    db.studentFeeAssignment.findMany({ where: { studentId: sid }, select: { totalAmount: true, discountAmount: true, paidAmount: true, dueAmount: true, status: true, feeStructure: { select: { name: true } } } }),
    db.feePayment.findMany({ where: { studentId: sid }, select: { amountPaid: true, paidAt: true, paymentMode: true, paymentStatus: true, transactionReference: true }, orderBy: { paidAt: 'asc' } }),
    db.studentDocument.findMany({ where: { studentId: sid }, select: { title: true, documentType: true, fileName: true, mimeType: true, uploadedAt: true } }),
    db.healthRecord.findMany({ where: { studentId: sid }, select: { visitDate: true, symptoms: true, diagnosis: true, actionTaken: true } }),
    db.disciplineRecord.findMany({ where: { studentId: sid }, select: { incidentDate: true, category: true, description: true, actionTaken: true, status: true } }),
    db.leaveRequest.findMany({ where: { studentId: sid }, select: { type: true, startDate: true, endDate: true, reason: true, status: true } }),
    db.appointment.findMany({ where: { studentId: sid }, select: { slotTime: true, purpose: true, status: true } }),
    db.privacyConsent.findMany({ where: { userId: user.id }, select: { noticeVersion: true, method: true, acceptedAt: true } }),
    db.dataRequest.findMany({ where: { userId: user.id }, select: { type: true, details: true, status: true, response: true, createdAt: true, closedAt: true } }),
  ]);
  if (!student) throw new NotFoundError('Student not found');
  await db.auditLog.create({ data: { institutionId: user.institutionId || null, userId: user.id, action: 'DATA_EXPORT', module: 'PRIVACY', entity: 'Student', entityId: sid, newValues: { by: user.role } } }).catch(() => {});
  const SECRET = ['password', 'userId', 'institutionId', 'notificationPrefs', 'deletedAt'];
  return {
    exportedAt: new Date().toISOString(),
    note: 'Everything your school holds about you in SCOMS. Document files themselves are listed by name — ask the school office for copies.',
    student: {
      ...omit(student, [...SECRET, 'parents', 'user', 'photo', 'avatar']),
      class: [student.course?.name, student.section?.name].filter(Boolean).join(' · '),
      login: student.user,
    },
    parents: student.parents.map((p) => ({ relation: p.relation, ...omit(p.parent, SECRET) })),
    attendance: attendance.map((a) => ({ date: a.session.date, period: a.session.periodNumber, subject: a.session.subject?.name || null, status: a.status, remarks: a.remarks })),
    marks: marks.map((m) => ({ exam: m.examSchedule.exam?.name, subject: m.examSchedule.subject?.name, marks: m.isAbsent ? 'Absent' : m.marksObtained, outOf: m.examSchedule.maxMarks, grade: m.grade })),
    fees: fees.map((f) => ({ fee: f.feeStructure?.name, total: f.totalAmount, discount: f.discountAmount, paid: f.paidAmount, due: f.dueAmount, status: f.status })),
    payments, documents, health, discipline, leave, counselling: appointments, consents, requests,
  };
};

// ------------------------------------------------------------------ correction / deletion requests
const createRequest = async (db, user, { type, details, studentId } = {}) => {
  const t = String(type || '').toUpperCase();
  if (!REQUEST_TYPES.includes(t)) throw new ValidationError('Choose what you are asking for: correct or delete information');
  const text = String(details || '').trim();
  if (text.length < 10) throw new ValidationError('Say which information and what should change (at least a sentence)');
  if (text.length > 2000) throw new ValidationError('Please keep it under 2000 characters');
  const allowed = await familyStudentIds(db, user);
  const sid = studentId || allowed[0] || null;
  if (sid && !allowed.includes(sid)) throw new AuthorizationError('That student is not yours');
  const due = new Date(Date.now() + RESPONSE_DAYS * 86400000);
  const r = await db.dataRequest.create({ data: { institutionId: user.institutionId, userId: user.id, studentId: sid, type: t, details: text, dueAt: due } });
  // tell the school office
  const admins = await db.user.findMany({ where: { institutionId: user.institutionId, role: 'INSTITUTE_ADMIN', status: 'ACTIVE' }, select: { id: true } });
  if (admins.length) {
    const { pushNotificationsBatch } = require('../utils/notificationCenter');
    await pushNotificationsBatch([{ userIds: admins.map((a) => a.id), institutionId: user.institutionId, type: 'PRIVACY_REQUEST', title: `New data ${t === 'DELETION' ? 'deletion' : 'correction'} request`, message: `Answer by ${due.toLocaleDateString('en-IN')} (30 days, DPDP Act).`, link: '/admin/student/privacy-requests' }]).catch(() => {});
  }
  return r;
};

const myRequests = (db, user) => db.dataRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' } });

const listRequests = async (db, institutionId, { status } = {}) => {
  const rows = await db.dataRequest.findMany({ where: { institutionId, ...(REQUEST_STATUS.includes(status) ? { status } : {}) }, orderBy: [{ status: 'asc' }, { dueAt: 'asc' }], take: 500 });
  const userIds = [...new Set(rows.map((r) => r.userId))];
  const studentIds = [...new Set(rows.map((r) => r.studentId).filter(Boolean))];
  const [users, students] = await Promise.all([
    db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true, role: true } }),
    db.student.findMany({ where: { id: { in: studentIds } }, select: { id: true, firstName: true, lastName: true, admissionNumber: true } }),
  ]);
  const now = Date.now();
  return rows.map((r) => {
    const u = users.find((x) => x.id === r.userId); const s = students.find((x) => x.id === r.studentId);
    return { ...r, requester: u ? `${u.role === 'PARENT' ? 'Parent' : 'Student'} (${u.email || '—'})` : '—', student: s ? `${s.firstName} ${s.lastName} (${s.admissionNumber})` : null, overdue: ['OPEN', 'IN_PROGRESS'].includes(r.status) && r.dueAt.getTime() < now };
  });
};

const answerRequest = async (db, institutionId, id, actingUserId, { status, response } = {}) => {
  const r = await db.dataRequest.findFirst({ where: { id, institutionId } });
  if (!r) throw new NotFoundError('Request not found');
  if (!REQUEST_STATUS.includes(status)) throw new ValidationError('Choose a status');
  const closing = ['DONE', 'REJECTED'].includes(status);
  const text = String(response || '').trim();
  if (closing && text.length < 5) throw new ValidationError('Tell the family what was done (or why not)');
  const updated = await db.dataRequest.update({ where: { id }, data: { status, response: text || r.response, handledById: actingUserId, closedAt: closing ? new Date() : null } });
  await db.auditLog.create({ data: { institutionId, userId: actingUserId, action: `DATA_REQUEST_${status}`, module: 'PRIVACY', entity: 'DataRequest', entityId: id } }).catch(() => {});
  if (closing) {
    const { pushNotification } = require('../utils/notificationCenter');
    await pushNotification({ userId: r.userId, institutionId, type: 'PRIVACY_REQUEST', title: `Your ${r.type === 'DELETION' ? 'deletion' : 'correction'} request was ${status === 'DONE' ? 'completed' : 'answered'}`, message: text, link: '/student/settings' }).catch(() => {});
  }
  return updated;
};

module.exports = { consentStatus, acceptConsent, recordAdmissionConsent, myData, createRequest, myRequests, listRequests, answerRequest, familyStudentIds, RESPONSE_DAYS };
