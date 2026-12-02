/**
 * Settling a payment order — THE one place money is credited. Every route ends here: the payer coming
 * back from the payment page, the Razorpay pop-up's confirm call, the gateway's webhook, the
 * "Check again" button and the reconcile job. It always asks the gateway's own status API (or, for a
 * test payment, checks the server-made signature) — nothing the browser sends is believed — and
 * records the payment only when the gateway confirms the FULL amount. Safe to call any number of
 * times, at the same moment too: the receipt is made once (idempotency key per order).
 */
const logger = require('../utils/logger');
const { reportServerError } = require('../monitoring/alerts');
const { gatewayFor, providerImpl, MODE_OF } = require('./gateways');
const { toPaise } = require('./http');

const EXPIRE_AFTER_MS = 48 * 3600 * 1000;

const RECORDERS = {
  STUDENT_FEE: async (db, order, st) => {
    const { recordOnlineFeePayment } = require('../fees/onlineFeePayment');
    const result = await recordOnlineFeePayment(db, {
      institutionId: order.institutionId,
      studentId: order.studentId,
      assignmentId: order.studentFeeAssignmentId,
      amount: order.amount,
      provider: order.provider,
      paymentMode: MODE_OF[order.provider],
      gatewayPaymentId: st.gatewayPaymentId,
      gatewayOrderId: order.gatewayOrderId || order.merchantOrderId,
      idempotencyKey: `order:${order.id}`,
    });
    return { feePaymentId: result.payment?.id || null, receiptNumber: result.receipt?.receiptNumber || null, result };
  },

  PRE_ADMISSION: async (db, order, st) => {
    const appId = order.preAdmissionApplicationId;
    // only flips an UNPAID application — two confirms at once can't both "pay" it
    const { count } = await db.preAdmissionApplication.updateMany({
      where: { id: appId, institutionId: order.institutionId, feePaid: false },
      data: { feePaid: true, feePaymentId: st.gatewayPaymentId, feePaidAt: new Date() },
    });
    const app = await db.preAdmissionApplication.findUnique({
      where: { id: appId }, select: { feePaymentId: true, applicationNumber: true, studentFirstName: true, studentLastName: true, feeAmount: true },
    });
    let note = null;
    if (count === 0 && app?.feePaymentId !== st.gatewayPaymentId) {
      note = `Application was already paid by another payment (${app?.feePaymentId}) — this one (${st.gatewayPaymentId}) needs a refund`;
      logger.error(`Pre-admission ${appId}: ${note}`);
    }
    if (count > 0) {
      const { ROLES } = require('../constants/roles');
      const { pushNotificationToMany } = require('../utils/notificationCenter');
      db.user.findMany({ where: { institutionId: order.institutionId, role: ROLES.INSTITUTE_ADMIN, status: 'ACTIVE' }, select: { id: true } })
        .then((admins) => admins.length && pushNotificationToMany({
          userIds: admins.map((a) => a.id), institutionId: order.institutionId, type: 'ADMISSION', link: '/admin/admissions/pre-admission',
          title: 'Application Fee Received',
          message: `₹${order.amount} application fee paid online for ${[app?.studentFirstName, app?.studentLastName].filter(Boolean).join(' ')} — ${app?.applicationNumber}.`,
        }))
        .catch((err) => logger.error('Pre-admission admin notification failed:', err));
    }
    return { feePaymentId: null, receiptNumber: null, note, result: { id: appId, feePaid: true, amountPaid: order.amount, duplicate: count === 0 } };
  },
};

const publicOrder = (o) => ({
  id: o.id, status: o.status, provider: o.provider, environment: o.environment, purpose: o.purpose, amount: o.amount,
  merchantOrderId: o.merchantOrderId, gatewayPaymentId: o.gatewayPaymentId, paymentMethod: o.paymentMethod,
  receiptNumber: o.receiptNumber, failureReason: o.failureReason, paidAt: o.paidAt, createdAt: o.createdAt,
});

/**
 * → { status: 'PAID'|'PENDING'|'FAILED'|'EXPIRED', order, result?, message }
 * proof: what the browser got from the pop-up — only used for test payments and as a quick
 * signature check for Razorpay; the gateway's status API still decides.
 */
const settle = async (db, orderId, { proof = null } = {}) => {
  let order = await db.paymentOrder.findUnique({ where: { id: orderId } });
  if (!order) return { status: 'NOT_FOUND', order: null, message: 'Payment not found' };
  if (order.status === 'PAID') return { status: 'PAID', order: publicOrder(order), already: true, message: 'Payment received' };
  if (!order.gatewayOrderId) return { status: order.status, order: publicOrder(order), message: order.failureReason || 'This payment was not started' };

  let gw = null;
  if (order.provider !== 'SIMULATED') {
    gw = await gatewayFor(db, order.institutionId, order.provider);
    if (!gw) return { status: order.status, order: publicOrder(order), message: 'The payment gateway for this payment has been removed — check it at the gateway' };
  }
  const impl = providerImpl(order.provider);
  if (proof && order.provider === 'RAZORPAY' && !impl.signatureValid(gw, { orderId: order.gatewayOrderId, paymentId: proof.paymentId, signature: proof.signature })) {
    logger.warn(`Payment ${order.id}: Razorpay signature from the browser did not match — checking with Razorpay anyway`);
  }

  let st;
  try {
    st = await impl.checkStatus({ gw, order, proof });
  } catch (err) {
    logger.error(`Payment ${order.id} (${order.provider}) status check failed: ${err.message}`);
    await db.paymentOrder.update({ where: { id: order.id }, data: { lastCheckedAt: new Date(), checkCount: { increment: 1 } } }).catch(() => {});
    return { status: order.status, order: publicOrder(order), message: 'Could not reach the payment gateway — we will check again automatically.' };
  }
  const checked = { lastCheckedAt: new Date(), checkCount: { increment: 1 } };

  if (st.state === 'PAID') {
    if (st.amountPaise !== toPaise(order.amount)) {
      const reason = `Gateway reports ₹${(st.amountPaise / 100).toFixed(2)} paid but ₹${order.amount.toFixed(2)} was expected — not recorded, check with the gateway`;
      logger.error(`Payment ${order.id}: ${reason}`);
      reportServerError(new Error(`Payment amount mismatch on order ${order.id}`), null, { kind: 'payment' });
      order = await db.paymentOrder.update({ where: { id: order.id }, data: { ...checked, status: 'FAILED', failureReason: reason, gatewayPaymentId: st.gatewayPaymentId } });
      return { status: 'FAILED', order: publicOrder(order), message: reason };
    }
    const rec = await RECORDERS[order.purpose](db, order, st);
    order = await db.paymentOrder.update({
      where: { id: order.id },
      data: {
        ...checked, status: 'PAID', paidAt: order.paidAt || new Date(), gatewayPaymentId: st.gatewayPaymentId, paymentMethod: st.method || null,
        feePaymentId: rec.feePaymentId, receiptNumber: rec.receiptNumber, failureReason: rec.note || null,
      },
    });
    return { status: 'PAID', order: publicOrder(order), result: rec.result, message: 'Payment received' };
  }

  if (st.state === 'FAILED') {
    order = await db.paymentOrder.update({ where: { id: order.id }, data: { ...checked, status: 'FAILED', failureReason: String(st.reason || 'Payment failed').slice(0, 300) } });
    return { status: 'FAILED', order: publicOrder(order), message: order.failureReason };
  }

  const expired = Date.now() - new Date(order.createdAt).getTime() > EXPIRE_AFTER_MS;
  order = await db.paymentOrder.update({
    where: { id: order.id },
    data: { ...checked, ...(expired && { status: 'EXPIRED', failureReason: 'Not completed within 48 hours' }), ...(!expired && st.reason && { failureReason: String(st.reason).slice(0, 300) }) },
  });
  return { status: order.status === 'EXPIRED' ? 'EXPIRED' : 'PENDING', order: publicOrder(order), message: expired ? 'This payment was not completed.' : 'Waiting for the payment gateway to confirm.' };
};

module.exports = { settle, publicOrder, EXPIRE_AFTER_MS };
