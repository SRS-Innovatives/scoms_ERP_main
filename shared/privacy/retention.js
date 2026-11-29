/**
 * Data retention (DPDP Act 2023 — keep personal data only as long as needed).
 *
 *   Former students     after `formerStudentYears` (7) from their completed exit (TC / withdrawal), unless they
 *                       joined the alumni network: documents, health, discipline, counselling and early-warning
 *                       records are deleted; Aadhaar, bank, community, income, medical and contact details are
 *                       cleared; their login (and a parent login with no other current child) is switched off.
 *                       KEPT, as the law requires: name, admission number, date of birth, class, marks, fee records
 *                       (transfer certificates, marksheets and accounts can still be re-issued).
 *   Activity logs       audit / login records older than `auditLogYears` (2) are deleted.
 *   Message logs        SMS / email / WhatsApp logs older than `messageLogYears` (1) are deleted.
 *   Expired codes       login challenges and password-reset codes older than 30 days.
 *   (Bus positions: 30 days — shared/transport/liveTracking.js housekeeping.)
 *
 * SAFETY: deleting is permanent, so the daily job only PREVIEWS (counts) until Super Admin switches
 * "Apply automatically" on (PlatformSetting.privacy.autoApply). Every applied run is written to the audit log.
 */
const DEFAULTS = { autoApply: false, formerStudentYears: 7, auditLogYears: 2, messageLogYears: 1 };
const YEAR = 365.25 * 86400000;

const settingsOf = async (db) => {
  const row = await db.platformSetting.findUnique({ where: { id: 'global' }, select: { privacy: true } }).catch(() => null);
  return { ...DEFAULTS, ...(row?.privacy || {}) };
};

const saveSettings = async (db, input = {}, userId = null) => {
  const { ValidationError } = require('../errors/customErrors');
  const cur = await settingsOf(db);
  const int = (v, min, max, label) => {
    if (v === undefined) return undefined;
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new ValidationError(`${label} must be a whole number from ${min} to ${max}`);
    return n;
  };
  const next = {
    ...cur,
    ...(input.autoApply !== undefined ? { autoApply: Boolean(input.autoApply) } : {}),
    ...(int(input.formerStudentYears, 3, 30, 'Former students (years)') !== undefined ? { formerStudentYears: Number(input.formerStudentYears) } : {}),
    ...(int(input.auditLogYears, 1, 10, 'Activity logs (years)') !== undefined ? { auditLogYears: Number(input.auditLogYears) } : {}),
    ...(int(input.messageLogYears, 1, 10, 'Message logs (years)') !== undefined ? { messageLogYears: Number(input.messageLogYears) } : {}),
  };
  await db.platformSetting.upsert({ where: { id: 'global' }, update: { privacy: next, updatedBy: userId }, create: { id: 'global', privacy: next, updatedBy: userId } });
  return next;
};

// a former student still holding something to remove
const STUDENT_SCRUB = {
  aadhaarNumber: null, religion: null, category: null, subCaste: null, medicalConditions: null, allergies: null,
  bankAccountNumber: null, bankIfscCode: null, bankName: null, phone: null, alternatePhone: null, address: null,
  permanentAddress: null, landmark: null, pincode: null, emergencyContactName: null, emergencyContactPhone: null,
};
const PARENT_SCRUB = { fatherPhone: null, fatherEmail: null, motherPhone: null, motherEmail: null, guardianPhone: null, annualIncome: null, address: null, fatherOccupation: null, motherOccupation: null };

const formerStudentWhere = (cutoff) => ({
  deletedAt: null,
  alumniRecord: null,
  exitRecords: { some: { status: 'COMPLETED', exitDate: { lt: cutoff } } },
  NOT: { exitRecords: { some: { status: { in: ['REQUESTED', 'CLEARANCE_PENDING', 'APPROVED'] } } } },
  OR: [
    ...Object.keys(STUDENT_SCRUB).map((f) => ({ [f]: { not: null } })),
    { documents: { some: {} } }, { healthRecords: { some: {} } }, { disciplineRecords: { some: {} } }, { user: { status: 'ACTIVE' } },
  ],
});

/** What a run would do now → { formerStudents, auditLogs, smsLogs, emailLogs, whatsappLogs, expiredCodes } */
const plan = async (db, settings, now = new Date()) => {
  const studentCut = new Date(now - settings.formerStudentYears * YEAR);
  const auditCut = new Date(now - settings.auditLogYears * YEAR);
  const msgCut = new Date(now - settings.messageLogYears * YEAR);
  const codeCut = new Date(now - 30 * 86400000);
  const [formerStudents, auditLogs, smsLogs, emailLogs, whatsappLogs, challenges, resets] = await Promise.all([
    db.student.count({ where: formerStudentWhere(studentCut) }),
    db.auditLog.count({ where: { createdAt: { lt: auditCut } } }),
    db.smsLog.count({ where: { createdAt: { lt: msgCut } } }),
    db.emailLog.count({ where: { createdAt: { lt: msgCut } } }).catch(() => 0),
    db.whatsappLog.count({ where: { createdAt: { lt: msgCut } } }).catch(() => 0),
    db.loginChallenge.count({ where: { createdAt: { lt: codeCut } } }).catch(() => 0),
    db.passwordResetOtp.count({ where: { createdAt: { lt: codeCut } } }).catch(() => 0),
  ]);
  return { formerStudents, auditLogs, smsLogs, emailLogs, whatsappLogs, expiredCodes: challenges + resets, cutoffs: { studentCut, auditCut, msgCut } };
};

/** Clears one former student's sensitive data (and a parent who has no other current child). */
const scrubStudent = async (db, studentId) => {
  const s = await db.student.findUnique({ where: { id: studentId }, select: { id: true, userId: true, institutionId: true, parents: { select: { parentId: true, parent: { select: { userId: true } } } } } });
  if (!s) return;
  await db.$transaction([
    db.studentDocument.deleteMany({ where: { studentId } }),
    db.healthRecord.deleteMany({ where: { studentId } }),
    db.disciplineRecord.deleteMany({ where: { studentId } }),
    db.appointment.deleteMany({ where: { studentId } }),
    db.studentRiskNote.deleteMany({ where: { studentId } }),
    db.studentRisk.deleteMany({ where: { studentId } }),
    db.student.update({ where: { id: studentId }, data: { ...STUDENT_SCRUB, email: `former-${studentId}@removed.invalid`, notificationPrefs: require('@prisma/client').Prisma.DbNull } }),
    db.user.update({ where: { id: s.userId }, data: { status: 'INACTIVE', mobile: null, avatar: null } }),
    db.refreshToken.deleteMany({ where: { userId: s.userId } }),
  ]);
  for (const { parentId, parent } of s.parents) {
    // a parent with another child still at a school keeps everything
    // eslint-disable-next-line no-await-in-loop
    const others = await db.parentStudent.count({ where: { parentId, studentId: { not: studentId }, student: { deletedAt: null, exitRecords: { none: { status: 'COMPLETED' } } } } });
    if (others) continue;
    // eslint-disable-next-line no-await-in-loop
    await db.$transaction([
      db.parent.update({ where: { id: parentId }, data: PARENT_SCRUB }),
      db.user.update({ where: { id: parent.userId }, data: { status: 'INACTIVE', mobile: null, avatar: null } }),
      db.refreshToken.deleteMany({ where: { userId: parent.userId } }),
    ]);
  }
};

/** One run: preview only, or apply when allowed. → { applied, counts, done } */
const run = async (db, { now = new Date(), apply = null, userId = null } = {}) => {
  const settings = await settingsOf(db);
  const doApply = apply === null ? settings.autoApply : apply;
  const p = await plan(db, settings, now);
  const counts = { formerStudents: p.formerStudents, auditLogs: p.auditLogs, smsLogs: p.smsLogs, emailLogs: p.emailLogs, whatsappLogs: p.whatsappLogs, expiredCodes: p.expiredCodes };
  const done = { formerStudents: 0, auditLogs: 0, smsLogs: 0, emailLogs: 0, whatsappLogs: 0, expiredCodes: 0 };
  if (doApply) {
    for (;;) {
      // eslint-disable-next-line no-await-in-loop
      const batch = await db.student.findMany({ where: formerStudentWhere(p.cutoffs.studentCut), select: { id: true }, take: 50 });
      if (!batch.length) break;
      // eslint-disable-next-line no-await-in-loop
      for (const b of batch) { await scrubStudent(db, b.id); done.formerStudents += 1; }
      if (batch.length < 50) break;
    }
    done.auditLogs = (await db.auditLog.deleteMany({ where: { createdAt: { lt: p.cutoffs.auditCut } } })).count;
    done.smsLogs = (await db.smsLog.deleteMany({ where: { createdAt: { lt: p.cutoffs.msgCut } } })).count;
    done.emailLogs = (await db.emailLog.deleteMany({ where: { createdAt: { lt: p.cutoffs.msgCut } } }).catch(() => ({ count: 0 }))).count;
    done.whatsappLogs = (await db.whatsappLog.deleteMany({ where: { createdAt: { lt: p.cutoffs.msgCut } } }).catch(() => ({ count: 0 }))).count;
    const codeCut = new Date(now - 30 * 86400000);
    done.expiredCodes = (await db.loginChallenge.deleteMany({ where: { createdAt: { lt: codeCut } } }).catch(() => ({ count: 0 }))).count
      + (await db.passwordResetOtp.deleteMany({ where: { createdAt: { lt: codeCut } } }).catch(() => ({ count: 0 }))).count;
    await db.auditLog.create({ data: { userId, action: 'RETENTION_APPLIED', module: 'PRIVACY', entity: 'Platform', newValues: done } }).catch(() => {});
  }
  const lastRun = { at: now, applied: doApply, counts: doApply ? done : counts };
  await db.platformSetting.upsert({ where: { id: 'global' }, update: { privacy: { ...settings, lastRun } }, create: { id: 'global', privacy: { ...settings, lastRun } } });
  return { applied: doApply, counts, done: doApply ? done : null, settings };
};

module.exports = { DEFAULTS, settingsOf, saveSettings, plan, run, scrubStudent };
