/**
 * Student Fee Overview & Razorpay Payment Gateway Controller
 *
 * Every fee assignment lookup here is scoped to req.user.studentId (and, transitively,
 * the assignment's institution) — a student can only ever see or pay their own fee
 * assignments, never one reached by guessing another student's assignment id. Payment
 * Online payments go through the institution's OWN gateway (shared/payments): a payment is
 * credited only after the gateway's own status API confirms it (settle.js), never on what
 * the browser sends — so a forged payment id can't mark any assignment paid.
 */
const {
  prisma,
  sendSuccess,
  PaymentError,
  NotFoundError,
  ValidationError,
} = require('../../../shared');
const { attachInstallments } = require('../../../shared/fees/feeView');
const { isFeatureOn } = require('../../../shared/utils/featureFlags');
const { refreshLateFee, refreshLateFees } = require('../../../shared/fees/lateFee');
const {
  getFeePolicy, effectivePolicy, planPayment, autoApplyCredit, round2,
  wholeInstalmentAmounts, minimumPayment, creditBalance, getFeeHolds, HOLD_TYPES,
} = require('../../../shared/fees/feePolicy');
const { previousDuesRule, spreadOverPreviousDues } = require('../../../shared/fees/previousDues');
const { startPayment, apiBaseOf, clientOf, safeReturnUrl } = require('../../../shared/payments/orders');
const { settle, publicOrder } = require('../../../shared/payments/settle');
const { readiness } = require('../../../shared/payments/gateways');

/** The fee with what the policy needs (its override and instalments). */
const loadForPolicy = (id) => prisma.studentFeeAssignment.findUnique({
  where: { id },
  include: { feeStructure: { select: { policyOverride: true } }, installments: true },
});

const getFeesOverview = async (req, res, next) => {
  try {
    // Fee Policy "use credit automatically": settle new dues from any credit first
    await autoApplyCredit(prisma, { institutionId: req.institutionId, studentId: req.user.studentId });
    const feeAssignments = await prisma.studentFeeAssignment.findMany({
      where: { studentId: req.user.studentId },
      include: {
        feeStructure: true,
        payments: { include: { receipt: true } },
      },
    });
    // each fee's instalments (due dates, paid, which heads they cover)
    await attachInstallments(prisma, feeAssignments);
    // each fee's late fee, brought up to date (payable at the fee office)
    // Batched: computed from the rows already loaded above (one grouped write per distinct
    // new amount) instead of a read + write per fee, one after another.
    const lateFees = await refreshLateFees(
      prisma,
      feeAssignments.map((a) => ({
        id: a.id, dueAmount: a.dueAmount, lateFeeCharged: a.lateFeeCharged, lateFeeWaived: a.lateFeeWaived, lateFeePaid: a.lateFeePaid,
        feeStructure: a.feeStructure,
        installments: (a.installments || []).map((i) => ({ dueDate: i.dueDate, status: i.status })),
      })),
    );
    for (const a of feeAssignments) a.lateFee = lateFees.get(a.id) ?? null;

    return sendSuccess(res, feeAssignments, 'Fee ledger retrieved');
  } catch (err) {
    next(err);
  }
};

/**
 * The "Fee Overview" menu badge — instead of a fixed "Pending" shown to everyone:
 *   overdue  a fee (or one of its instalments) is past its due date and still unpaid
 *   due      something is unpaid but not late yet
 *   (none)   everything is paid
 * Light on purpose (no late-fee recalculation): the sidebar asks for it on every page change.
 */
const getFeeBadge = async (req, res, next) => {
  try {
    const fees = await prisma.studentFeeAssignment.findMany({
      where: { studentId: req.user.studentId, dueAmount: { gt: 0 } },
      select: {
        dueAmount: true, lateFeeCharged: true, lateFeeWaived: true, lateFeePaid: true,
        feeStructure: { select: { dueDate: true } },
        installments: { select: { amount: true, paidAmount: true, dueDate: true, status: true } },
      },
    });
    const today = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
    let totalDue = 0;
    let overdue = false;
    for (const f of fees) {
      totalDue += f.dueAmount + Math.max(0, f.lateFeeCharged - f.lateFeeWaived - f.lateFeePaid);
      const open = f.installments.length
        ? f.installments.filter((i) => i.status !== 'PAID' && i.amount - i.paidAmount > 0.005).map((i) => i.dueDate)
        : [f.feeStructure.dueDate];
      if (open.some((d) => d && new Date(d) < today)) overdue = true;
    }
    totalDue = Math.round(totalDue * 100) / 100;
    return sendSuccess(res, { pendingFees: fees.length, totalDue, overdue, state: overdue ? 'OVERDUE' : totalDue > 0 ? 'DUE' : 'PAID' }, 'Fee badge retrieved');
  } catch (err) {
    next(err);
  }
};

const initiateOnlinePayment = async (req, res, next) => {
  try {
    // Feature Flag "Online fee payments" (Super Admin) — no new online payments while off
    // (verify below is never blocked, so a payment already in progress still completes)
    if (!(await isFeatureOn('online_payments'))) throw new PaymentError('Online payments are switched off right now. Please pay at the fee office.');
    const { studentFeeAssignmentId, amount } = req.body;
    if (!studentFeeAssignmentId || !amount) throw new ValidationError('studentFeeAssignmentId and amount are required');

    // Ownership check — the assignment must belong to the caller, not just exist.
    const assignment = await prisma.studentFeeAssignment.findFirst({
      where: { id: studentFeeAssignmentId, studentId: req.user.studentId },
    });
    if (!assignment) throw new NotFoundError('Fee assignment not found or access denied');

    if (!(Number(amount) > 0)) throw new ValidationError('Amount must be greater than zero');
    // the institution's Fee Policy: part payments, minimum, late fee first/last, older fee
    // first, extra money as credit — checked here, before the student is charged
    const lateFee = await refreshLateFee(prisma, assignment.id);
    const full = await loadForPolicy(assignment.id);
    const policy = effectivePolicy(await getFeePolicy(prisma, req.institutionId), full.feeStructure);
    // previous academic year's dues: BLOCK refuses (inside planPayment); AUTO_ADJUST sends the
    // money to them first — only the rest is checked against this fee (shared/fees/previousDues.js)
    const pyRule = await previousDuesRule(prisma, { policy, assignment: full });
    const spread = spreadOverPreviousDues(pyRule, amount);
    const clearedIds = spread.previous.filter((p) => p.amount >= (pyRule.dues.fees.find((x) => x.id === p.id)?.dueAmount || 0) - 0.009).map((p) => p.id);
    try {
      if (!spread.previous.length || spread.rest > 0.009) {
        await planPayment(prisma, { policy, assignment: full, installments: full.installments, lateDue: lateFee.due, amount: spread.rest, channel: 'ONLINE', clearedIds });
      }
    } catch (e) {
      if (e instanceof ValidationError && /exceeds/.test(e.message)) {
        const previous = round2(spread.previous.reduce((t, p) => t + p.amount, 0));
        throw new ValidationError(`Amount exceeds the outstanding due amount of ₹${round2(previous + full.dueAmount + (policy.lateFeeOrder === 'SEPARATE' ? 0 : lateFee.due))}${previous ? ' (including previous year dues)' : ''}`);
      }
      throw e;
    }

    // the institution's OWN gateway (Razorpay / PhonePe / Paytm) — shared/payments/orders.js.
    // Who pays, which fee and how much are fixed in the PaymentOrder now; nothing later can change them.
    const pay = await startPayment(prisma, {
      institutionId: req.institutionId,
      purpose: 'STUDENT_FEE',
      amount: Number(amount),
      studentId: req.user.studentId,
      assignmentId: assignment.id,
      createdById: req.user.id,
      client: clientOf(req),
      returnUrl: safeReturnUrl(req.body.returnUrl),
      apiBase: apiBaseOf(req),
    });
    const c = pay.checkout;
    return sendSuccess(res, {
      ...pay,
      // the fields the Razorpay pop-up / older app versions read
      orderId: c.orderId || null,
      key: c.key || null,
      simulated: c.type === 'SIMULATED',
      paymentId: c.paymentId,
      signature: c.signature,
      orderToken: pay.paymentOrderId,
    }, 'Payment order created successfully');
  } catch (err) {
    next(err);
  }
};

/** the student's own payment order — by id, or by the Razorpay order id the pop-up returned */
const findOwnOrder = async (req, { paymentOrderId, gatewayOrderId }) => {
  if (!paymentOrderId && !gatewayOrderId) throw new ValidationError('paymentOrderId is required');
  const order = await prisma.paymentOrder.findFirst({
    where: {
      studentId: req.user.studentId,
      institutionId: req.institutionId,
      ...(paymentOrderId ? { id: String(paymentOrderId) } : { gatewayOrderId: String(gatewayOrderId) }),
    },
  });
  if (!order) throw new PaymentError('This payment could not be matched to the order you started. Please start the payment again.');
  return order;
};

/** what the pages show after a payment: the receipt(s), or why it is not done */
const answerFor = async (out) => {
  if (out.status === 'PAID') {
    if (out.result) return out.result;
    const payment = out.order?.receiptNumber
      ? await prisma.feePayment.findFirst({ where: { receipt: { receiptNumber: out.order.receiptNumber } }, include: { receipt: true } })
      : null;
    return { payment, receipt: payment?.receipt || null, duplicate: true };
  }
  return null;
};

/**
 * POST /fees/pay/verify — the Razorpay pop-up (or a test payment) finished in the browser / app.
 * Never trusts what it is sent: settle() asks Razorpay's own API (a test payment checks the
 * server-made signature) and credits the amount fixed when the payment started.
 */
const verifyOnlinePayment = async (req, res, next) => {
  try {
    const { paymentOrderId, orderToken, razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;
    const order = await findOwnOrder(req, { paymentOrderId: paymentOrderId || orderToken, gatewayOrderId: razorpayOrderId });
    if (req.body.studentFeeAssignmentId && req.body.studentFeeAssignmentId !== order.studentFeeAssignmentId) {
      throw new PaymentError('This payment could not be matched to the order you started. Please start the payment again.');
    }
    const out = await settle(prisma, order.id, { proof: { paymentId: razorpayPaymentId, signature: razorpaySignature } });
    if (out.status === 'PAID') {
      const result = await answerFor(out);
      return sendSuccess(res, { ...result, order: out.order }, result.duplicate ? 'This payment was already recorded' : 'Payment verified and receipt generated successfully');
    }
    if (out.status === 'PENDING') return sendSuccess(res, { order: out.order, pending: true }, out.message, 202);
    throw new PaymentError(out.message || 'Payment verification failed. This payment was not confirmed by the gateway.');
  } catch (err) {
    next(err);
  }
};

/**
 * GET /fees/pay/orders/:id — where a payment stands (the page the payer comes back to after
 * PhonePe / Paytm asks this). Still waiting → asks the gateway again first.
 */
const getPaymentOrder = async (req, res, next) => {
  try {
    const order = await findOwnOrder(req, { paymentOrderId: req.params.id });
    const out = order.status === 'CREATED' ? await settle(prisma, order.id) : { status: order.status, order: publicOrder(order) };
    const result = await answerFor(out);
    return sendSuccess(res, { status: out.status, order: out.order, ...(result || {}) }, out.message || 'Payment status');
  } catch (err) {
    next(err);
  }
};

/**
 * GET /fees/status — what the student needs before paying online: per fee, the amounts the
 * Fee Policy accepts (whole instalments only? a minimum? late fee included?), their fee
 * credit, and any holds (hall ticket, results, …) with the amount that releases them.
 */
const getFeeStatus = async (req, res, next) => {
  try {
    const studentId = req.user.studentId;
    const base = await getFeePolicy(prisma, req.institutionId);
    if (base.creditUse === 'AUTO') await autoApplyCredit(prisma, { institutionId: req.institutionId, studentId, policy: base });
    const fees = await prisma.studentFeeAssignment.findMany({
      where: { studentId, dueAmount: { gt: 0 } },
      include: { feeStructure: { select: { name: true, policyOverride: true } }, installments: true },
    });
    const rows = [];
    for (const a of fees) {
      const p = effectivePolicy(base, a.feeStructure);
      const lf = await refreshLateFee(prisma, a.id);
      const lateIncluded = p.lateFeeOrder !== 'SEPARATE';
      const wholeOnly = p.partialPayment === 'NOT_ALLOWED' || p.partialPayment === 'COUNTER_ONLY';
      const lateFirst = p.lateFeeOrder === 'FIRST' ? lf.due : 0;
      // previous academic year's dues for this fee (Fee Policy) — BLOCK: can't be paid yet;
      // AUTO_ADJUST: a payment clears them first (so the most it can take includes them)
      const py = await previousDuesRule(prisma, { policy: p, assignment: a });
      const pyInfo = py.mode === 'NONE' ? null : {
        mode: py.mode,
        total: py.dues.total,
        years: [...new Set(py.dues.fees.map((x) => x.yearName))],
        fees: py.dues.fees.map((x) => ({ assignmentId: x.id, feeName: x.name, yearName: x.yearName, dueAmount: x.dueAmount })),
        message: py.message,
      };
      rows.push({
        assignmentId: a.id,
        feeName: a.feeStructure.name,
        dueAmount: a.dueAmount,
        lateFeeDue: lf.due,
        lateFeeIncluded: lateIncluded,
        lateFeeOrder: p.lateFeeOrder,
        maxAmount: round2(a.dueAmount + (lateIncluded ? lf.due : 0) + (pyInfo?.mode === 'AUTO_ADJUST' ? pyInfo.total : 0)), // more than this only when extra money is kept as credit
        previousYearDues: pyInfo,
        payable: pyInfo?.mode !== 'BLOCK',
        extraAllowed: p.excessPayment === 'CREDIT',
        wholeInstalmentsOnly: wholeOnly,
        allowedAmounts: wholeOnly ? wholeInstalmentAmounts(a.dueAmount, a.installments).map((x) => round2(x + lateFirst)) : null,
        minimumAmount: minimumPayment(p, { feeDue: a.dueAmount, installments: a.installments, lateFirst }),
      });
    }
    const holds = await getFeeHolds(prisma, { institutionId: req.institutionId, studentId, policy: base });
    const gateway = await readiness(prisma, req.institutionId); // the institution's own gateway (or none)
    return sendSuccess(res, {
      onlinePaymentsEnabled: (await isFeatureOn('online_payments')) && gateway.ready,
      gateway: { ready: gateway.ready, provider: gateway.provider, label: gateway.label, environment: gateway.environment, simulated: gateway.simulated, message: gateway.message || null },
      fees: rows,
      credit: { balance: await creditBalance(prisma, studentId), autoUse: base.creditUse === 'AUTO' },
      holds: { blocked: holds.holds.map((h) => ({ type: h, label: HOLD_TYPES[h] })), amountToClear: holds.amountToClear },
    }, 'Fee status retrieved');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getFeeBadge,
  getFeeStatus,
  getFeesOverview,
  initiateOnlinePayment,
  verifyOnlinePayment,
  getPaymentOrder,
};
