/**
 * Promoting students who still owe fees — the Fee Policy's promotionWithDues:
 *   ALLOW  promote as usual
 *   WARN   the admin is shown who owes what and confirms (or promotes only the others)
 *   BLOCK  students who owe are held back; the admin may promote only the others, or override
 *          for everyone with a reason (recorded in the audit log)
 * "Owes" = any unpaid fee plus unpaid late fee, of any year. A student with an active dues
 * exception (Fee Policy → Dues exceptions, management approval) never counts as owing.
 */
const { round2, inr } = require('./feePolicy');

/** Students (of the given ids) who owe something → [{ studentId, name, admissionNumber, due, fees }], largest first. */
const studentsWithDues = async (db, { institutionId, studentIds }) => {
  if (!studentIds.length) return [];
  const fees = await db.studentFeeAssignment.findMany({
    where: {
      studentId: { in: studentIds },
      student: { institutionId },
      OR: [{ dueAmount: { gt: 0 } }, { lateFeeCharged: { gt: 0 } }],
    },
    select: { studentId: true, dueAmount: true, lateFeeCharged: true, lateFeeWaived: true, lateFeePaid: true },
  });
  const per = new Map();
  fees.forEach((f) => {
    const late = Math.max(0, f.lateFeeCharged - f.lateFeeWaived - f.lateFeePaid);
    const owed = Math.max(0, f.dueAmount) + late;
    if (owed <= 0.009) return;
    const e = per.get(f.studentId) || { due: 0, fees: 0 };
    e.due += owed;
    e.fees += 1;
    per.set(f.studentId, e);
  });
  if (!per.size) return [];

  const exempt = new Set((await db.feeDuesException.findMany({
    where: { institutionId, studentId: { in: [...per.keys()] }, revokedAt: null, validUntil: { gte: new Date() } },
    select: { studentId: true },
  })).map((x) => x.studentId));

  const students = await db.student.findMany({
    where: { id: { in: [...per.keys()].filter((id) => !exempt.has(id)) } },
    select: { id: true, firstName: true, lastName: true, admissionNumber: true },
  });
  return students
    .map((s) => ({ studentId: s.id, name: `${s.firstName} ${s.lastName}`.trim(), admissionNumber: s.admissionNumber, due: round2(per.get(s.id).due), fees: per.get(s.id).fees }))
    .sort((a, b) => b.due - a.due);
};

/**
 * What the rule allows for this promotion request.
 *   duesAction: undefined | 'CONFIRM' (WARN: promote everyone) | 'SKIP' (promote only those who owe nothing)
 *               | 'OVERRIDE' (BLOCK: promote everyone, overrideReason required)
 * → { promoteIds, heldBack: [...], owing: [...], needsDecision: null | { rule, message } }
 */
const decidePromotion = async (db, { institutionId, studentIds, policy, duesAction, overrideReason }) => {
  const rule = policy?.promotionWithDues || 'WARN';
  if (rule === 'ALLOW') return { rule, promoteIds: studentIds, heldBack: [], owing: [], needsDecision: null };
  const owing = await studentsWithDues(db, { institutionId, studentIds });
  if (!owing.length) return { rule, promoteIds: studentIds, heldBack: [], owing, needsDecision: null };

  const owingIds = new Set(owing.map((o) => o.studentId));
  const total = round2(owing.reduce((s, o) => s + o.due, 0));
  const others = studentIds.filter((id) => !owingIds.has(id));

  if (duesAction === 'SKIP') return { rule, promoteIds: others, heldBack: owing, owing, needsDecision: null };
  if (rule === 'WARN' && duesAction === 'CONFIRM') return { rule, promoteIds: studentIds, heldBack: [], owing, needsDecision: null };
  if (rule === 'BLOCK' && duesAction === 'OVERRIDE') {
    if (String(overrideReason || '').trim().length < 5) return { rule, promoteIds: [], heldBack: [], owing, needsDecision: { rule, message: 'Give a reason (at least 5 characters) to promote students who owe fees' } };
    return { rule, promoteIds: studentIds, heldBack: [], owing, needsDecision: null, overridden: true };
  }
  const message = rule === 'BLOCK'
    ? `${owing.length} student(s) owe fees (${inr(total)} in all) and can't be promoted until they pay. Promote only the others, or override with a reason.`
    : `${owing.length} student(s) still owe fees (${inr(total)} in all). Promote them anyway, or promote only the others?`;
  return { rule, promoteIds: [], heldBack: [], owing, needsDecision: { rule, message, total } };
};

module.exports = { studentsWithDues, decidePromotion };
