/**
 * Records ONE online fee payment the gateway has confirmed (shared/payments/settle.js) — same rules as
 * the fee office: the institution's Fee Policy decides where the money goes (previous-year dues first
 * when AUTO_ADJUST, late fee first / last, extra money as credit), each part gets its receipt, and
 * the receipt numbers come from the institution's own counter.
 *
 * Idempotent: `idempotencyKey` (one per payment order) means a second call — the webhook and the
 * return page arriving together, a retry — returns the first result instead of crediting twice.
 */
const { round2, getFeePolicy, effectivePolicy, planPayment, applyToAssignment, recordLatePart, addCredit, autoApplyCredit } = require('./feePolicy');
const { refreshLateFee } = require('./lateFee');
const { previousDuesRule, spreadOverPreviousDues, recordPreviousDuesPayments } = require('./previousDues');
const { takeReceiptNumbers } = require('./receiptNumbers');
const { NotFoundError } = require('../errors/customErrors');

const LABEL = { RAZORPAY: 'Razorpay', PHONEPE: 'PhonePe', PAYTM: 'Paytm', SIMULATED: 'test payment' };

const existingResult = async (db, key) => {
  const payment = await db.feePayment.findUnique({ where: { idempotencyKey: key }, include: { receipt: true } });
  return payment ? { payment, receipt: payment.receipt, duplicate: true } : null;
};

const recordOnlineFeePayment = async (db, {
  institutionId, studentId, assignmentId, amount, provider, paymentMode, gatewayPaymentId, gatewayOrderId, idempotencyKey,
}) => {
  const already = await existingResult(db, idempotencyKey);
  if (already) return already;

  const assignment = await db.studentFeeAssignment.findFirst({ where: { id: assignmentId, studentId } });
  if (!assignment) throw new NotFoundError('Fee assignment not found');
  // bring the late fee up to date BEFORE this payment, so lateness counts up to today
  const lateFee = await refreshLateFee(db, assignment.id);
  const full = await db.studentFeeAssignment.findUnique({
    where: { id: assignment.id },
    include: { feeStructure: { select: { policyOverride: true } }, installments: true },
  });
  const policy = effectivePolicy(await getFeePolicy(db, institutionId), full.feeStructure);
  // AUTO_ADJUST: the previous academic year's dues are cleared first; the rest goes to this fee.
  // The rules (minimum, whole instalments, …) were checked when the payment started — the money has
  // arrived now, so this only decides where it goes (skipRules).
  const pyRule = await previousDuesRule(db, { policy, assignment: full });
  const spread = spreadOverPreviousDues(pyRule, amount);
  const onlyPrevious = spread.previous.length > 0 && !(spread.rest > 0.009);
  const split = onlyPrevious
    ? { fee: 0, late: 0, credit: 0 }
    : await planPayment(db, { policy, assignment: full, installments: full.installments, lateDue: lateFee.due, amount: spread.rest, channel: 'ONLINE', skipRules: true });
  const received = round2(split.fee + split.credit);
  const via = `Online payment via ${LABEL[provider] || provider} (Order ${gatewayOrderId || '-'}, Txn ${gatewayPaymentId})`;

  let result;
  try {
    result = await db.$transaction(async (tx) => {
      const numbers = await takeReceiptNumbers(tx, institutionId, spread.previous.length + (onlyPrevious ? 0 : 1));
      const previousDuesPayments = await recordPreviousDuesPayments(tx, {
        institutionId, studentId, previous: spread.previous, receiptNo: (i) => numbers[i],
        keyOf: (i) => (i === 0 && onlyPrevious ? idempotencyKey : `${idempotencyKey}:prev${i + 1}`),
        base: { paymentMode, transactionReference: gatewayPaymentId, remarks: via },
      });
      if (onlyPrevious) {
        const first = await tx.feePayment.findUnique({ where: { id: previousDuesPayments[0].paymentId }, include: { receipt: true } });
        return { payment: first, receipt: first.receipt, split: { fee: 0, lateFee: 0, credit: 0 }, lateFeeReceipt: null, previousDuesPayments };
      }
      const receiptNumber = numbers[spread.previous.length];
      // always recorded (it carries the idempotency key), even when it all went to the late fee
      const payment = await tx.feePayment.create({
        data: {
          institutionId, studentId, studentFeeAssignmentId: assignmentId,
          amountPaid: received, creditAmount: split.credit,
          paymentMode, paymentStatus: 'SUCCESS',
          transactionReference: gatewayPaymentId,
          idempotencyKey,
          receivedBy: `Online (${LABEL[provider] || provider})`,
          remarks: `${via}${split.late > 0 ? ` — ₹${split.late} late fee` : ''}`,
        },
      });
      const receipt = await tx.feeReceipt.create({ data: { receiptNumber, institutionId, studentId, paymentId: payment.id, amount: received } });
      if (split.fee > 0) await applyToAssignment(tx, { assignmentId, paymentId: payment.id, amount: split.fee });
      if (split.credit > 0) await addCredit(tx, { institutionId, studentId, amount: split.credit, feePaymentId: payment.id, reason: 'Paid more than was due (online)' });
      const lateFeeEntry = await recordLatePart(tx, { institutionId, assignmentId, amount: split.late, paymentMode: 'OTHER', receiptNumber });
      return { payment, receipt, split: { fee: split.fee, lateFee: split.late, credit: split.credit }, lateFeeReceipt: lateFeeEntry?.receiptNumber || null, previousDuesPayments };
    });
  } catch (err) {
    // the webhook and the return page recorded it at the same moment — the other one won
    if (err.code === 'P2002') {
      const again = await existingResult(db, idempotencyKey);
      if (again) return again;
    }
    throw err;
  }
  if (split.credit > 0) await autoApplyCredit(db, { institutionId, studentId });
  return result;
};

module.exports = { recordOnlineFeePayment };
