/**
 * Razorpay — the institution's own key id + key secret (Dashboard → Account & Settings → API Keys).
 * Checkout is Razorpay's pop-up (web: checkout.js, app: react-native-razorpay). A payment counts only
 * when Razorpay's Orders API lists a CAPTURED payment for the order with the full amount.
 * Test keys start with rzp_test_ (no real money), live keys with rzp_live_.
 */
const crypto = require('crypto');
const { call, GatewayError, toPaise } = require('../http');

const BASE = 'https://api.razorpay.com/v1';
const auth = (gw) => `Basic ${Buffer.from(`${gw.merchantId}:${gw.secret}`).toString('base64')}`;

const validate = ({ merchantId, environment }) => {
  const errors = [];
  if (!/^rzp_(test|live)_[A-Za-z0-9]+$/.test(merchantId || '')) errors.push('The Razorpay Key ID looks like rzp_live_… or rzp_test_…');
  if (merchantId && environment === 'LIVE' && merchantId.startsWith('rzp_test_')) errors.push('A rzp_test_ key cannot be used for Live payments — choose Test, or use the rzp_live_ key');
  if (merchantId && environment === 'TEST' && merchantId.startsWith('rzp_live_')) errors.push('A rzp_live_ key takes real money — choose Live, or use the rzp_test_ key');
  return errors;
};

const createOrder = async ({ gw, order }) => {
  const r = await call(`${BASE}/orders`, {
    method: 'POST',
    headers: { Authorization: auth(gw) },
    body: { amount: toPaise(order.amount), currency: 'INR', receipt: order.merchantOrderId.slice(0, 40), notes: { scoms_order: order.id } },
  });
  if (!r.ok || !r.data.id) {
    throw new GatewayError(`Razorpay order failed (${r.status}): ${r.data.error?.description || JSON.stringify(r.data).slice(0, 200)}`, { status: r.status });
  }
  return {
    gatewayOrderId: r.data.id,
    checkout: { type: 'RAZORPAY', key: gw.merchantId, orderId: r.data.id, amount: order.amount, currency: 'INR' },
  };
};

/** The Checkout pop-up's own proof — HMAC-SHA256(order_id|payment_id, key secret). */
const signatureValid = (gw, { orderId, paymentId, signature }) => {
  if (!orderId || !paymentId || !signature) return false;
  const expected = crypto.createHmac('sha256', gw.secret).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const checkStatus = async ({ gw, order }) => {
  const r = await call(`${BASE}/orders/${encodeURIComponent(order.gatewayOrderId)}/payments`, { headers: { Authorization: auth(gw) } });
  if (!r.ok) throw new GatewayError(`Razorpay status failed (${r.status}): ${r.data.error?.description || ''}`, { status: r.status });
  const items = r.data.items || [];
  const captured = items.find((p) => p.status === 'captured');
  if (captured) return { state: 'PAID', amountPaise: captured.amount, gatewayPaymentId: captured.id, method: (captured.method || '').toUpperCase() || null };
  if (items.some((p) => p.status === 'authorized')) return { state: 'PENDING', reason: 'Authorised — waiting for Razorpay to capture it' };
  const failed = items.filter((p) => p.status === 'failed');
  // the pop-up lets the payer try again on the same order, so a failed attempt is not the end
  return { state: 'PENDING', reason: failed.length ? (failed[failed.length - 1].error_description || 'Last attempt failed') : null };
};

const testConnection = async (gw) => {
  const r = await call(`${BASE}/orders?count=1`, { headers: { Authorization: auth(gw) } });
  if (r.ok) return { ok: true, message: `Razorpay accepted the keys (${gw.merchantId.startsWith('rzp_test_') ? 'test mode — no real money' : 'live mode'}).` };
  if (r.status === 401) return { ok: false, message: 'Razorpay rejected the Key ID / Key Secret — check both.' };
  return { ok: false, message: `Razorpay answered ${r.status}: ${r.data.error?.description || 'unknown error'}` };
};

/** Webhook body (payment.captured / order.paid …) → which order it is about. Never trusted for the amount. */
const webhookRef = (req) => {
  const p = req.body?.payload || {};
  const orderId = p.payment?.entity?.order_id || p.order?.entity?.id;
  return orderId ? { gatewayOrderId: orderId } : null;
};

module.exports = { label: 'Razorpay', validate, createOrder, checkStatus, testConnection, signatureValid, webhookRef };
