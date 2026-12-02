/**
 * Starting an online payment: a PaymentOrder row (who pays, for what, how much — fixed here, never
 * taken from the browser later), then an order at the institution's own gateway. Returns what the
 * web page / app needs to open the payment:
 *   checkout.type RAZORPAY   → open Razorpay's pop-up with { key, orderId }
 *   checkout.type REDIRECT   → send the payer to checkout.url (PhonePe / Paytm payment page)
 *   checkout.type SIMULATED  → test payment: confirm straight away with { paymentId, signature }
 */
const crypto = require('crypto');
const { PaymentError, ValidationError } = require('../errors/customErrors');
const logger = require('../utils/logger');
const { activeGateway, providerImpl, simulationAllowed } = require('./gateways');

const newMerchantOrderId = () => `SC${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

/** This API's public address, for the gateway's return / webhook links. PUBLIC_API_URL overrides. */
const apiBaseOf = (req) => String(process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');

/** 'APP' for the mobile apps' routes, otherwise 'WEB' (the public pre-admission API passes 'WEBSITE') */
const clientOf = (req) => (/\/api\/v1\/mobile\//.test(req.originalUrl || '') ? 'APP' : 'WEB');

/**
 * A page to send the payer back to after a PhonePe / Paytm payment — only an http(s) address, and for
 * the portals only one of the allowed portal origins (CORS_ORIGINS), so nobody can bounce a payer to
 * a look-alike site. `anyHttp` (the institution's own website, pre-admission) skips the origin list.
 */
const safeReturnUrl = (raw, { anyHttp = false } = {}) => {
  if (!raw) return null;
  let url;
  try { url = new URL(String(raw)); } catch { throw new ValidationError('returnUrl is not a valid address'); }
  if (!['https:', 'http:'].includes(url.protocol)) throw new ValidationError('returnUrl must be an http(s) address');
  if (url.protocol === 'http:' && process.env.NODE_ENV === 'production' && !/^(localhost|127\.0\.0\.1)$/.test(url.hostname)) {
    throw new ValidationError('returnUrl must use https');
  }
  if (!anyHttp && process.env.CORS_ORIGINS) {
    const allowed = process.env.CORS_ORIGINS.split(',').map((o) => o.trim().replace(/\/+$/, ''));
    if (!allowed.includes(url.origin)) throw new ValidationError('returnUrl is not one of this platform\'s pages');
  }
  return url.toString();
};

const startPayment = async (db, {
  institutionId, purpose, amount, studentId = null, assignmentId = null, applicationId = null,
  createdById = null, client = 'WEB', returnUrl = null, apiBase,
}) => {
  const gw = await activeGateway(db, institutionId);
  let provider = gw?.provider;
  if (!gw) {
    if (!simulationAllowed()) throw new PaymentError('Online payment is not set up for this institution yet. Please pay at the fee office.');
    provider = 'SIMULATED';
  }
  const order = await db.paymentOrder.create({
    data: {
      institutionId, provider, environment: gw?.environment || 'TEST', purpose,
      studentId, studentFeeAssignmentId: assignmentId, preAdmissionApplicationId: applicationId,
      amount: Math.round(Number(amount) * 100) / 100, merchantOrderId: newMerchantOrderId(),
      client, returnUrl, createdById,
    },
  });
  let made;
  try {
    made = await providerImpl(provider).createOrder({
      gw, order, apiBase,
      returnUrl: `${apiBase}/api/v1/payments/return/${order.id}`,
      webhookUrl: `${apiBase}/api/v1/payments/webhook/${provider.toLowerCase()}`,
    });
  } catch (err) {
    logger.error(`Payment order ${order.id} (${provider}) could not be created: ${err.message}`);
    await db.paymentOrder.update({ where: { id: order.id }, data: { status: 'FAILED', failureReason: String(err.message).slice(0, 300) } }).catch(() => {});
    throw new PaymentError(err.userMessage || 'The payment gateway is not responding right now. Please try again in a few minutes.');
  }
  await db.paymentOrder.update({
    where: { id: order.id },
    data: { gatewayOrderId: made.gatewayOrderId, ...(made.checkoutData && { checkoutData: made.checkoutData }) },
  });
  return {
    paymentOrderId: order.id,
    provider,
    environment: order.environment,
    amount: order.amount,
    currency: 'INR',
    checkout: made.checkout,
  };
};

module.exports = { startPayment, apiBaseOf, clientOf, safeReturnUrl, newMerchantOrderId };
