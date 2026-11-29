/**
 * Carry unpaid fees forward into a later academic year — Fee Policy carryForward = MOVE.
 *
 * For each student, every fee of an EARLIER academic year that still has a balance is closed and the
 * balance becomes one line of that student's "Previous Year Arrears" fee in the new year:
 *   old fee   carriedForwardAmount += balance, dueAmount → 0, status CARRIED_FORWARD (not PAID, and
 *             never a discount — concession / scholarship figures are untouched), linked to the arrears fee
 *   new year  one arrears fee per student (structure "Previous Year Arrears", kept ARCHIVED so fee rules
 *             never auto-assign it), one line per old fee, e.g. "Arrears 2025-26 — Annual Fee"
 * With carryForwardLateFee the unpaid late fee moves too (recorded on the old fee as a late-fee entry
 * "Carried forward to …"); without it the late fee stays on the old fee. Payments already made are
 * never touched. Running it again moves nothing more (old fees have no balance left).
 *
 * Triggers: promoting students into a class of a later year (when the policy says MOVE), and the
 * year-end "Carry forward now" on Fee Policy (preview first).
 */
const { round2, inr } = require('./feePolicy');
const { refreshLateFee } = require('./lateFee');

const ARREARS_NAME = 'Previous Year Arrears';
const ARREARS_HEAD_CODE = 'ARREARS';

const unpaidLate = (a) => round2(Math.max(0, (a.lateFeeCharged || 0) - (a.lateFeeWaived || 0) - (a.lateFeePaid || 0)));

/** The year to move into: { id, yearName, startDate } of this institution, or null. */
const yearOf = (db, institutionId, yearId) => db.academicYear.findFirst({ where: { id: yearId, institutionId }, select: { id: true, yearName: true, startDate: true } });

/**
 * What would move, without changing anything.
 * → { toYear, students: [{ studentId, name, admissionNumber, fees: [{ assignmentId, name, yearName, balance, lateFee, moves }], total }], total, count }
 */
const planCarryForward = async (db, { institutionId, toYearId, studentIds = null, includeLateFee = true, studentWhere = {} }) => {
  const toYear = await yearOf(db, institutionId, toYearId);
  if (!toYear) return { toYear: null, students: [], total: 0, count: 0 };
  const rows = await db.studentFeeAssignment.findMany({
    where: {
      feeStructure: { institutionId, academicYear: { startDate: { lt: toYear.startDate } } },
      student: { ...studentWhere, institutionId, deletedAt: null, ...(studentIds ? { id: { in: studentIds } } : {}) },
      OR: [{ dueAmount: { gt: 0 } }, ...(includeLateFee ? [{ lateFeeCharged: { gt: 0 } }] : [])],
    },
    select: {
      id: true, studentId: true, dueAmount: true, lateFeeCharged: true, lateFeeWaived: true, lateFeePaid: true,
      feeStructure: { select: { name: true, academicYear: { select: { yearName: true, startDate: true } } } },
      student: { select: { firstName: true, lastName: true, admissionNumber: true, rollNumber: true, course: { select: { name: true } }, section: { select: { name: true } } } },
    },
    orderBy: [{ studentId: 'asc' }, { createdAt: 'asc' }],
  });
  const per = new Map();
  for (const a of rows) {
    const balance = round2(Math.max(0, a.dueAmount));
    const lateFee = includeLateFee ? unpaidLate(a) : 0;
    const moves = round2(balance + lateFee);
    if (moves <= 0.009) continue;
    const e = per.get(a.studentId) || {
      studentId: a.studentId, name: `${a.student.firstName} ${a.student.lastName}`.trim(), admissionNumber: a.student.admissionNumber, rollNumber: a.student.rollNumber,
      className: [a.student.course?.name, a.student.section?.name].filter(Boolean).join(' · ') || '—', fees: [], total: 0,
    };
    e.fees.push({ assignmentId: a.id, name: a.feeStructure.name, yearName: a.feeStructure.academicYear.yearName, startDate: a.feeStructure.academicYear.startDate, balance, lateFee, moves });
    e.total = round2(e.total + moves);
    per.set(a.studentId, e);
  }
  const students = [...per.values()].sort((x, y) => y.total - x.total);
  return { toYear, students, total: round2(students.reduce((s, x) => s + x.total, 0)), count: students.length };
};

/** The arrears fee structure of a year (ARCHIVED → never auto-assigned) and the ARREARS fee head. */
const arrearsSetup = async (db, institutionId, toYear) => {
  let head = await db.feeHead.findFirst({ where: { institutionId, code: ARREARS_HEAD_CODE } });
  if (!head) {
    head = await db.feeHead.upsert({
      where: { institutionId_code: { institutionId, code: ARREARS_HEAD_CODE } },
      update: {},
      create: { institutionId, code: ARREARS_HEAD_CODE, name: ARREARS_NAME, description: 'Unpaid fees carried forward from earlier academic years', mandatory: true },
    });
  }
  let structure = await db.feeStructure.findFirst({ where: { institutionId, academicYearId: toYear.id, name: ARREARS_NAME } });
  if (!structure) {
    structure = await db.feeStructure.create({
      data: {
        institutionId, academicYearId: toYear.id, name: ARREARS_NAME, totalAmount: 0, dueDate: toYear.startDate,
        frequency: 'ONE_TIME', status: 'ARCHIVED', lateFeePerDay: 0,
      },
    });
  }
  return { head, structure };
};

// one carry-forward per institution at a time (two admins pressing the button together)
const running = new Set();

/**
 * Moves the balances. Each student is one transaction (all of their fees or none).
 * → { toYear, moved: [{ studentId, name, total, arrearsAssignmentId }], total, count, skipped: [{ studentId, reason }] }
 */
const applyCarryForward = async (db, { institutionId, toYearId, studentIds = null, includeLateFee = true, userId = null, source = 'MANUAL' }) => {
  if (running.has(institutionId)) {
    const { BusinessRuleError } = require('../errors/customErrors');
    throw new BusinessRuleError('A carry-forward is already running for this institution — try again in a minute');
  }
  running.add(institutionId);
  try {
    const { recomputeItems } = require('./feeItems');
    // bring late fees up to date first, so what moves is today's figure
    const before = await planCarryForward(db, { institutionId, toYearId, studentIds, includeLateFee });
    if (!before.toYear || !before.count) return { toYear: before.toYear, moved: [], total: 0, count: 0, skipped: [] };
    if (includeLateFee) for (const s of before.students) for (const f of s.fees) await refreshLateFee(db, f.assignmentId).catch(() => {});
    const plan = await planCarryForward(db, { institutionId, toYearId, studentIds: before.students.map((s) => s.studentId), includeLateFee });
    const { head, structure } = await arrearsSetup(db, institutionId, plan.toYear);

    const moved = [];
    const skipped = [];
    for (const s of plan.students) {
      try {
        const result = await db.$transaction(async (tx) => {
          const ids = s.fees.map((f) => f.assignmentId);
          // lock the student's old fees: a payment arriving meanwhile waits, then sees due 0
          await tx.$queryRawUnsafe(`SELECT id FROM "StudentFeeAssignment" WHERE id IN (${ids.map((_, i) => `$${i + 1}`).join(',')}) FOR UPDATE`, ...ids);
          const fresh = await tx.studentFeeAssignment.findMany({
            where: { id: { in: ids } },
            select: { id: true, dueAmount: true, carriedForwardAmount: true, lateFeeCharged: true, lateFeeWaived: true, lateFeePaid: true },
          });
          const byId = new Map(fresh.map((f) => [f.id, f]));

          let arrears = await tx.studentFeeAssignment.findUnique({ where: { feeStructureId_studentId: { feeStructureId: structure.id, studentId: s.studentId } } });
          if (!arrears) {
            arrears = await tx.studentFeeAssignment.create({
              data: { feeStructureId: structure.id, studentId: s.studentId, totalAmount: 0, dueAmount: 0, status: 'PENDING', customFields: { carriedForward: true } },
            });
          }

          const lines = [];
          for (const f of s.fees) {
            const cur = byId.get(f.assignmentId);
            if (!cur) continue;
            const balance = round2(Math.max(0, cur.dueAmount));
            const late = includeLateFee ? unpaidLate(cur) : 0;
            if (balance + late <= 0.009) continue; // paid in the meantime
            await tx.studentFeeAssignment.update({
              where: { id: cur.id },
              data: {
                carriedForwardAmount: round2((cur.carriedForwardAmount || 0) + balance),
                dueAmount: 0,
                status: balance > 0 ? 'CARRIED_FORWARD' : undefined,
                carriedForwardToId: arrears.id,
                carriedForwardAt: new Date(),
                ...(late > 0 ? { lateFeeWaived: round2((cur.lateFeeWaived || 0) + late) } : {}),
              },
            });
            if (late > 0) {
              await tx.lateFeeEntry.create({ data: { institutionId, studentFeeAssignmentId: cur.id, type: 'WAIVER', amount: late, reason: `Carried forward to ${plan.toYear.yearName} arrears`, createdById: userId } });
            }
            await recomputeItems(tx, cur.id);
            const amount = round2(balance + late);
            lines.push({ from: cur.id, amount, label: `Arrears ${f.yearName} — ${f.name}${late > 0 ? ` (incl. late fee ${inr(late)})` : ''}`.slice(0, 190) });
          }
          if (!lines.length) return null;

          const add = round2(lines.reduce((t, l) => t + l.amount, 0));
          await tx.studentFeeItem.createMany({
            data: lines.map((l) => ({ studentFeeAssignmentId: arrears.id, feeHeadId: head.id, feeHeadName: l.label, amount: l.amount, dueAmount: l.amount, note: `carried-from:${l.from}` })),
          });
          const total = round2(arrears.totalAmount + add);
          const due = round2(arrears.dueAmount + add);
          await tx.studentFeeAssignment.update({ where: { id: arrears.id }, data: { totalAmount: total, dueAmount: due, status: arrears.paidAmount > 0 ? 'PARTIAL' : 'PENDING' } });
          await recomputeItems(tx, arrears.id);
          await tx.auditLog.create({
            data: {
              institutionId, userId, action: 'FEES_CARRIED_FORWARD', module: 'FEES', entity: 'Student', entityId: s.studentId,
              newValues: { source, toYear: plan.toYear.yearName, arrearsAssignmentId: arrears.id, total: add, fees: lines.map((l) => ({ assignmentId: l.from, amount: l.amount })) },
            },
          });
          return { studentId: s.studentId, name: s.name, total: add, arrearsAssignmentId: arrears.id };
        }, { timeout: 60000, maxWait: 15000 });
        if (result) moved.push(result);
      } catch (err) {
        skipped.push({ studentId: s.studentId, name: s.name, reason: err.message });
      }
    }
    return { toYear: plan.toYear, moved, total: round2(moved.reduce((t, m) => t + m.total, 0)), count: moved.length, skipped };
  } finally {
    running.delete(institutionId);
  }
};

module.exports = { planCarryForward, applyCarryForward, ARREARS_NAME, ARREARS_HEAD_CODE };
