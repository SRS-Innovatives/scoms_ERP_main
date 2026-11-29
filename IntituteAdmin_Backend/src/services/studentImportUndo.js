/**
 * Undo for a bulk student import (Excel / CSV upload).
 *
 * An import is remembered as an audit-log entry (action BULK_CREATE) that lists the ids of the
 * students it created. Undoing it removes those students — but ONLY the ones that are still
 * exactly as the import left them. A student is kept ("has activity") as soon as anything has
 * been built on them: attendance, marks, a fee payment, documents, a library card … The list of
 * "things that count" is read from the database schema itself (every table that points at a
 * student), so a table added later is protected automatically instead of being silently deleted
 * by a cascade.
 *
 * What an import creates, and so what undo removes: the student, their login, the parent record
 * + parent login + link (only when no other student is linked to that parent), and the fee
 * records the automatic fee assignment made (installments / items / assignments — only while
 * nothing was paid, waived or conceded on them). The "student created" audit entries stay as history.
 *
 * Safety:
 *   - only within UNDO_WINDOW_DAYS of the import, and only once per import
 *   - all-or-nothing: one transaction — any failure removes nothing
 *   - the student rows are locked first (SELECT … FOR UPDATE), so nobody can record attendance
 *     for them between "checked" and "deleted"; activity is checked again inside the lock
 *   - messages, SMS or emails already sent cannot be recalled (stated in the screen)
 */
const { Prisma } = require('@prisma/client');
const { NotFoundError, BusinessRuleError, ConflictError } = require('../../../shared/errors/customErrors');

const UNDO_WINDOW_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const running = new Set(); // imports being undone right now (this process)

// ---------------------------------------------------------------- what counts as "activity"
const model = (name) => Prisma.dmmf.datamodel.models.find((m) => m.name === name);
/** Relations whose foreign key lives on the OTHER table, i.e. things that point at this record. */
const childRelations = (name, skip = []) => model(name).fields
  .filter((f) => f.kind === 'object' && !(f.relationFromFields || []).length && !skip.includes(f.name));

// made by the import itself — handled separately below
const STUDENT_IMPORT_MADE = ['parents', 'feeAssignments'];
const studentChildren = childRelations('Student', STUDENT_IMPORT_MADE);
const studentLists = studentChildren.filter((f) => f.isList).map((f) => f.name);
const studentSingles = studentChildren.filter((f) => !f.isList).map((f) => f.name);

// login clean-up: these hold no real history of a login nobody has used
const USER_CLEANUP = ['refreshTokens', 'passwordResetOtps', 'notifications', 'deviceTokens'];
const userBlockers = childRelations('User', ['student', 'staff', 'parent', ...USER_CLEANUP]).filter((f) => f.isList).map((f) => f.name);

const WORDS = {
  attendanceRecords: 'attendance records', attendanceCorrections: 'attendance correction requests', studentMarks: 'marks',
  markCorrections: 'mark correction requests', feePayments: 'fee payments', feeReceipts: 'fee receipts', feeChallans: 'fee challans',
  feeRefunds: 'fee refunds', feeCredits: 'fee credit', feeHoldExemptions: 'fee hold exemptions', feeDuesExceptions: 'fee dues exceptions',
  concessions: 'concession applications', documents: 'uploaded documents', bookIssues: 'library book issues', leaveRequests: 'leave requests',
  submissions: 'homework submissions', certificates: 'certificates', certificateRequests: 'certificate requests', exitRecords: 'withdrawal records',
  electives: 'elective choices', materialDownloads: 'material downloads', libraryMember: 'a library membership', transport: 'a transport allocation',
  hostelBed: 'a hostel bed', resume: 'a resume', alumniRecord: 'an alumni record', sentMessages: 'sent messages', auditLogs: 'activity of their own',
  announcements: 'announcements', savedReports: 'saved reports',
};
const words = (name) => WORDS[name] || name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

const ASSESS_SELECT = {
  id: true, userId: true, admissionNumber: true, firstName: true, lastName: true, createdAt: true,
  _count: { select: Object.fromEntries(studentLists.map((n) => [n, true])) },
  ...Object.fromEntries(studentSingles.map((n) => [n, { select: { id: true } }])),
  feeAssignments: { select: { id: true, paidAmount: true, _count: { select: { payments: true, lateFeeEntries: true, concessions: true } } } },
  parents: { select: { parentId: true } },
  user: { select: { _count: { select: Object.fromEntries(userBlockers.map((n) => [n, true])) } } },
};

/** Why this student must stay — [] means it is exactly as the import left it. */
const reasonsToKeep = (s) => {
  const out = [];
  studentLists.forEach((n) => { if (s._count[n] > 0) out.push(`${s._count[n]} ${words(n)}`); });
  studentSingles.forEach((n) => { if (s[n]) out.push(words(n)); });
  const paidOn = s.feeAssignments.filter((a) => Number(a.paidAmount) > 0 || a._count.payments > 0 || a._count.lateFeeEntries > 0 || a._count.concessions > 0);
  if (paidOn.length) out.push('fees already paid, waived or conceded');
  userBlockers.forEach((n) => { if (s.user?._count?.[n] > 0) out.push(`${s.user._count[n]} ${words(n)}`); });
  return out;
};

/** Reads the students of an import (in chunks — the activity query joins ~35 tables). Map id → row. */
const assess = async (db, institutionId, ids) => {
  const found = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const rows = await db.student.findMany({ where: { id: { in: ids.slice(i, i + 100) }, institutionId }, select: ASSESS_SELECT });
    rows.forEach((r) => found.set(r.id, r));
  }
  return found;
};

// ---------------------------------------------------------------- the import record
const parseValues = (v) => {
  if (v && typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
};

const loadImport = async (db, institutionId, importId) => {
  const row = await db.auditLog.findFirst({ where: { id: String(importId), institutionId, action: 'BULK_CREATE', module: 'STUDENT' } });
  if (!row) throw new NotFoundError('Import not found');
  const info = parseValues(row.newValues) || {};
  const undone = await db.auditLog.findFirst({ where: { institutionId, action: 'BULK_CREATE_UNDONE', module: 'STUDENT', entityId: row.id } });
  const ageMs = Date.now() - new Date(row.createdAt).getTime();
  return {
    row,
    info,
    studentIds: Array.isArray(info.studentIds) ? info.studentIds : null,
    undone,
    expired: ageMs > UNDO_WINDOW_DAYS * DAY_MS,
  };
};

/** Recent imports for the "Recent imports" table. */
const listImports = async (db, institutionId) => {
  const rows = await db.auditLog.findMany({
    where: { institutionId, action: 'BULK_CREATE', module: 'STUDENT' },
    orderBy: { createdAt: 'desc' },
    take: 10,
  });
  const undoRows = rows.length
    ? await db.auditLog.findMany({ where: { institutionId, action: 'BULK_CREATE_UNDONE', module: 'STUDENT', entityId: { in: rows.map((r) => r.id) } } })
    : [];
  const undoneBy = new Map(undoRows.map((u) => [u.entityId, parseValues(u.newValues) || {}]));
  const out = [];
  for (const row of rows) {
    const info = parseValues(row.newValues) || {};
    const ids = Array.isArray(info.studentIds) ? info.studentIds : null;
    const remaining = ids ? await db.student.count({ where: { id: { in: ids }, institutionId } }) : null;
    const undo = undoneBy.get(row.id);
    const expired = Date.now() - new Date(row.createdAt).getTime() > UNDO_WINDOW_DAYS * DAY_MS;
    let status = 'ACTIVE';
    let note = null;
    if (undo) { status = 'UNDONE'; note = `${undo.removed ?? 0} removed${undo.kept?.length ? `, ${undo.kept.length} kept` : ''}`; }
    else if (!ids) { status = 'NOT_AVAILABLE'; note = 'Imported before undo existed'; }
    else if (!ids.length) { status = 'NOT_AVAILABLE'; note = 'Nothing was admitted'; }
    else if (remaining === 0) { status = 'NOT_AVAILABLE'; note = 'Students are no longer in the system'; }
    else if (expired) { status = 'EXPIRED'; note = `Older than ${UNDO_WINDOW_DAYS} days`; }
    out.push({
      id: row.id,
      importedAt: row.createdAt,
      file: info.file || null,
      total: info.total ?? null,
      admitted: info.created ?? null,
      failed: info.failed ?? null,
      remaining,
      status,
      note,
      canUndo: status === 'ACTIVE',
    });
  }
  return { windowDays: UNDO_WINDOW_DAYS, imports: out };
};

// ---------------------------------------------------------------- preview + undo
const explain = (imp) => {
  if (imp.undone) throw new ConflictError('This import was already undone.');
  if (!imp.studentIds) throw new BusinessRuleError('This import was made before undo existed, so it cannot be undone automatically.');
  if (imp.expired) throw new BusinessRuleError(`Imports can be undone for ${UNDO_WINDOW_DAYS} days. For older students use Withdrawal / Transfer.`);
};

const summarize = (rows, studentIds) => {
  const removable = [];
  const kept = [];
  studentIds.forEach((id) => {
    const s = rows.get(id);
    if (!s) return;
    const reasons = reasonsToKeep(s);
    const person = { id, name: `${s.firstName} ${s.lastName}`.trim(), admissionNumber: s.admissionNumber };
    if (reasons.length) kept.push({ ...person, reasons }); else removable.push(person);
  });
  return { removable, kept, alreadyGone: studentIds.filter((id) => !rows.has(id)).length };
};

/** What undo WOULD do — nothing is changed. */
const previewUndo = async (db, institutionId, importId) => {
  const imp = await loadImport(db, institutionId, importId);
  explain(imp);
  const rows = await assess(db, institutionId, imp.studentIds);
  const { removable, kept, alreadyGone } = summarize(rows, imp.studentIds);
  return {
    importId: imp.row.id,
    file: imp.info.file || null,
    importedAt: imp.row.createdAt,
    total: imp.studentIds.length,
    willRemove: removable.length,
    willKeep: kept.length,
    alreadyGone,
    removable: removable.slice(0, 20),
    kept: kept.slice(0, 50),
  };
};

/** Removes the untouched students of an import. All-or-nothing. */
const undoImport = async (prisma, { institutionId, importId, userId }) => {
  const imp = await loadImport(prisma, institutionId, importId);
  explain(imp);
  if (running.has(imp.row.id)) throw new ConflictError('This import is already being undone.');
  running.add(imp.row.id);
  try {
    return await prisma.$transaction(async (tx) => {
      // lock the students: nobody can add attendance / payments to them until we are done
      await tx.$queryRaw`SELECT id FROM "Student" WHERE id IN (${Prisma.join(imp.studentIds)}) AND "institutionId" = ${institutionId} FOR UPDATE`;
      const rows = await assess(tx, institutionId, imp.studentIds); // looked at again, inside the lock
      const { removable, kept, alreadyGone } = summarize(rows, imp.studentIds);
      const ids = removable.map((s) => s.id);
      const userIds = ids.map((id) => rows.get(id).userId);
      let feeRecords = 0;
      let parentAccounts = 0;

      if (ids.length) {
        const assignments = await tx.studentFeeAssignment.findMany({ where: { studentId: { in: ids } }, select: { id: true } });
        const aIds = assignments.map((a) => a.id);
        if (aIds.length) {
          await tx.feeInstallment.deleteMany({ where: { studentFeeAssignmentId: { in: aIds } } });
          await tx.studentFeeItem.deleteMany({ where: { studentFeeAssignmentId: { in: aIds } } });
          feeRecords = (await tx.studentFeeAssignment.deleteMany({ where: { id: { in: aIds } } })).count;
        }
        const links = await tx.parentStudent.findMany({ where: { studentId: { in: ids } }, select: { parentId: true } });
        const parentIds = [...new Set(links.map((l) => l.parentId))];

        await clearLoginHistory(tx, userIds);
        await tx.student.deleteMany({ where: { id: { in: ids } } }); // the parent links go with them
        await tx.user.deleteMany({ where: { id: { in: userIds } } });

        // parents that now have nobody linked (and never did anything) go too
        if (parentIds.length) {
          const parents = await tx.parent.findMany({
            where: { id: { in: parentIds }, students: { none: {} } },
            select: { id: true, userId: true, user: { select: { _count: { select: Object.fromEntries(userBlockers.map((n) => [n, true])) } } } },
          });
          const free = parents.filter((p) => userBlockers.every((n) => !(p.user?._count?.[n] > 0)));
          if (free.length) {
            const pUserIds = free.map((p) => p.userId);
            await clearLoginHistory(tx, pUserIds);
            await tx.parent.deleteMany({ where: { id: { in: free.map((p) => p.id) } } });
            await tx.user.deleteMany({ where: { id: { in: pUserIds } } });
            parentAccounts = free.length;
          }
        }
      }

      const summary = { importId: imp.row.id, file: imp.info.file || null, removed: ids.length, kept, alreadyGone, feeRecords, parentAccounts };
      await tx.auditLog.create({
        data: {
          institutionId,
          userId,
          action: 'BULK_CREATE_UNDONE',
          module: 'STUDENT',
          entity: 'Student',
          entityId: imp.row.id,
          newValues: { ...summary, kept: kept.map((k) => ({ admissionNumber: k.admissionNumber, name: k.name, reasons: k.reasons })) },
        },
      });
      return summary;
    }, { timeout: 120000, maxWait: 15000 });
  } finally {
    running.delete(imp.row.id);
  }
};

const clearLoginHistory = async (tx, userIds) => {
  if (!userIds.length) return;
  await tx.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await tx.passwordResetOtp.deleteMany({ where: { userId: { in: userIds } } });
  await tx.notification.deleteMany({ where: { userId: { in: userIds } } });
  await tx.deviceToken.deleteMany({ where: { userId: { in: userIds } } });
};

module.exports = { listImports, previewUndo, undoImport, reasonsToKeep, UNDO_WINDOW_DAYS, _internals: { studentLists, studentSingles, userBlockers } };
