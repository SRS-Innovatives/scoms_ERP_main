/**
 * No gateway set up: test payments for development and demo servers ONLY (never real money).
 * Refused on a production server unless PAYMENT_SIMULATION_ALLOWED=true (shared/payments/orders.js).
 * Works like the Razorpay pop-up that always succeeds: the server hands back a payment id + an HMAC
 * signature only it can make, and the confirm step must return exactly those.
 */
const crypto = require('crypto');

const SECRET = () => process.env.PAYMENT_TOKEN_SECRET || process.env.JWT_ACCESS_SECRET || 'scoms_mock_secret';
const sign = (orderId, paymentId) => crypto.createHmac('sha256', SECRET()).update(`sim|${orderId}|${paymentId}`).digest('hex');

const createOrder = async ({ order }) => {
  const orderId = `order_sim_${crypto.randomBytes(10).toString('hex')}`;
  const paymentId = `pay_sim_${crypto.randomBytes(10).toString('hex')}`;
  return {
    gatewayOrderId: orderId,
    checkout: { type: 'SIMULATED', orderId, paymentId, signature: sign(orderId, paymentId), amount: order.amount, currency: 'INR' },
  };
};

const checkStatus = async ({ order, proof }) => {
  if (!proof?.paymentId || !proof?.signature) return { state: 'PENDING', reason: 'Waiting for the test payment' };
  const expected = Buffer.from(sign(order.gatewayOrderId, proof.paymentId));
  const given = Buffer.from(String(proof.signature));
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return { state: 'PENDING', reason: 'Signature did not match' };
  return { state: 'PAID', amountPaise: Math.round(order.amount * 100), gatewayPaymentId: proof.paymentId, method: 'TEST' };
};

module.exports = { label: 'Test payments (no gateway)', createOrder, checkStatus, sign };
