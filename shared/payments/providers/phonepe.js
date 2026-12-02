/**
 * PhonePe Payment Gateway — two kinds of merchant account:
 *   • new (Standard Checkout v2, the default since 2025): Client ID + Client Secret + Client Version
 *     → an O-Bearer token, then /checkout/v2/pay and /checkout/v2/order/{id}/status;
 *   • older (PG v1): Merchant ID + Salt Key + Salt Index → X-VERIFY checksums on /pg/v1/pay and
 *     /pg/v1/status. Chosen with config.apiVersion = 'v1'.
 * The payer is sent to PhonePe's own payment page and comes back to /api/v1/payments/return/:id;
 * the payment counts only when PhonePe's status API says COMPLETED with the full amount.
 * Docs: developer.phonepe.com → Payment Gateway → Website integration → Standard Checkout.
 */
const crypto = require('crypto');
const { call, GatewayError, toPaise } = require('../http');

const V2 = {
  TEST: { token: 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token', pg: 'https://api-preprod.phonepe.com/apis/pg-sandbox' },
  LIVE: { token: 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token', pg: 'https://api.phonepe.com/apis/pg' },
};
const V1 = { TEST: 'https://api-preprod.phonepe.com/apis/pg-sandbox', LIVE: 'https://api.phonepe.com/apis/hermes' };

const isV1 = (gw) => (gw.config?.apiVersion || 'v2') === 'v1';
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

const validate = ({ merchantId, secret, config = {} }) => {
  const errors = [];
  if (!merchantId) errors.push(config.apiVersion === 'v1' ? 'Enter the PhonePe Merchant ID' : 'Enter the PhonePe Client ID');
  if (secret !== undefined && !secret) errors.push(config.apiVersion === 'v1' ? 'Enter the Salt Key' : 'Enter the Client Secret');
  if (config.apiVersion === 'v1') {
    if (!/^\d+$/.test(String(config.saltIndex ?? ''))) errors.push('Enter the Salt Index (a number, usually 1)');
  } else if (config.clientVersion !== undefined && !/^\d+$/.test(String(config.clientVersion))) {
    errors.push('Client Version is a number (usually 1)');
  }
  return errors;
};

// ------------------------------------------------------------------ v2 token (cached until it expires)
const tokens = new Map();
const tokenFor = async (gw) => {
  const cacheKey = `${gw.id}:${new Date(gw.updatedAt || 0).getTime()}`;
  const hit = tokens.get(cacheKey);
  if (hit && hit.expiresAt - 60 > Date.now() / 1000) return hit.token;
  const r = await call(V2[gw.environment].token, {
    method: 'POST',
    form: { client_id: gw.merchantId, client_version: String(gw.config?.clientVersion || 1), client_secret: gw.secret, grant_type: 'client_credentials' },
  });
  if (!r.ok || !r.data.access_token) {
    throw new GatewayError(`PhonePe token failed (${r.status}): ${r.data.message || r.data.code || ''}`, {
      status: r.status,
      userMessage: r.status === 400 || r.status === 401 ? 'PhonePe rejected the Client ID / Secret / Version.' : undefined,
    });
  }
  const expiresAt = Number(r.data.expires_at) || Date.now() / 1000 + 600;
  tokens.set(cacheKey, { token: r.data.access_token, expiresAt });
  return r.data.access_token;
};
const v2Headers = async (gw) => ({ Authorization: `O-Bearer ${await tokenFor(gw)}` });

// ------------------------------------------------------------------ v1 checksums
const v1Mid = (gw) => gw.merchantId;
const xVerify = (gw, s) => `${sha256(s + gw.secret)}###${gw.config?.saltIndex ?? 1}`;

const createOrder = async ({ gw, order, returnUrl, webhookUrl }) => {
  if (isV1(gw)) {
    const payload = {
      merchantId: v1Mid(gw),
      merchantTransactionId: order.merchantOrderId,
      merchantUserId: `U${sha256(order.studentId || order.preAdmissionApplicationId || order.id).slice(0, 20)}`,
      amount: toPaise(order.amount),
      redirectUrl: returnUrl,
      redirectMode: 'REDIRECT',
      callbackUrl: webhookUrl,
      paymentInstrument: { type: 'PAY_PAGE' },
    };
    const b64 = Buffer.from(JSON.stringify(payload)).toString('base64');
    const r = await call(`${V1[gw.environment]}/pg/v1/pay`, {
      method: 'POST', headers: { 'X-VERIFY': xVerify(gw, `${b64}/pg/v1/pay`) }, body: { request: b64 },
    });
    const url = r.data?.data?.instrumentResponse?.redirectInfo?.url;
    if (!r.ok || !r.data.success || !url) throw new GatewayError(`PhonePe v1 pay failed (${r.status}): ${r.data.code || ''} ${r.data.message || ''}`, { status: r.status });
    return { gatewayOrderId: order.merchantOrderId, checkout: { type: 'REDIRECT', url } };
  }
  const r = await call(`${V2[gw.environment].pg}/checkout/v2/pay`, {
    method: 'POST',
    headers: await v2Headers(gw),
    body: {
      merchantOrderId: order.merchantOrderId,
      amount: toPaise(order.amount),
      expireAfter: 1200,
      metaInfo: { udf1: order.id },
      paymentFlow: { type: 'PG_CHECKOUT', message: 'Fee payment', merchantUrls: { redirectUrl: returnUrl } },
    },
  });
  if (!r.ok || !r.data.redirectUrl) throw new GatewayError(`PhonePe pay failed (${r.status}): ${r.data.code || ''} ${r.data.message || ''}`, { status: r.status });
  return { gatewayOrderId: r.data.orderId || order.merchantOrderId, checkout: { type: 'REDIRECT', url: r.data.redirectUrl } };
};

const checkStatus = async ({ gw, order }) => {
  if (isV1(gw)) {
    const path = `/pg/v1/status/${v1Mid(gw)}/${order.merchantOrderId}`;
    const r = await call(`${V1[gw.environment]}${path}`, { headers: { 'X-VERIFY': xVerify(gw, path), 'X-MERCHANT-ID': v1Mid(gw) } });
    const code = r.data?.code;
    const d = r.data?.data || {};
    if (code === 'PAYMENT_SUCCESS' && d.state === 'COMPLETED') {
      return { state: 'PAID', amountPaise: d.amount, gatewayPaymentId: d.providerReferenceId || d.transactionId, method: d.paymentInstrument?.type || null };
    }
    if (['PAYMENT_ERROR', 'PAYMENT_DECLINED', 'TIMED_OUT'].includes(code)) return { state: 'FAILED', reason: r.data.message || code };
    if (r.status === 401) throw new GatewayError('PhonePe v1 status: unauthorised (check Merchant ID / Salt Key / Salt Index)', { status: 401 });
    return { state: 'PENDING', reason: code || null };
  }
  const r = await call(`${V2[gw.environment].pg}/checkout/v2/order/${encodeURIComponent(order.merchantOrderId)}/status?details=false`, { headers: await v2Headers(gw) });
  if (r.status === 404 || r.data?.code === 'ORDER_NOT_FOUND') return { state: 'PENDING', reason: 'Not started at PhonePe yet' };
  if (!r.ok) throw new GatewayError(`PhonePe status failed (${r.status}): ${r.data.code || ''} ${r.data.message || ''}`, { status: r.status });
  const attempt = (r.data.paymentDetails || [])[0] || {};
  if (r.data.state === 'COMPLETED') return { state: 'PAID', amountPaise: r.data.amount, gatewayPaymentId: attempt.transactionId || r.data.orderId, method: attempt.paymentMode || null };
  if (r.data.state === 'FAILED') return { state: 'FAILED', reason: r.data.errorCode || attempt.errorCode || 'Payment failed at PhonePe' };
  return { state: 'PENDING', reason: null };
};

const testConnection = async (gw) => {
  try {
    if (isV1(gw)) {
      // a status check for an order that does not exist: a wrong key is refused, right keys get "not found"
      const fake = { merchantOrderId: `SCOMSTEST${Date.now()}` };
      const path = `/pg/v1/status/${v1Mid(gw)}/${fake.merchantOrderId}`;
      const r = await call(`${V1[gw.environment]}${path}`, { headers: { 'X-VERIFY': xVerify(gw, path), 'X-MERCHANT-ID': v1Mid(gw) } });
      if (r.status === 401 || ['UNAUTHORIZED', 'KEY_NOT_CONFIGURED', 'AUTHORIZATION_FAILED'].includes(r.data?.code)) {
        return { ok: false, message: `PhonePe refused the keys (${r.data?.code || r.status}) — check the Merchant ID, Salt Key and Salt Index.` };
      }
      return { ok: true, message: `PhonePe accepted the keys (${gw.environment === 'TEST' ? 'sandbox — no real money' : 'live'}).` };
    }
    tokens.clear();
    await tokenFor(gw);
    return { ok: true, message: `PhonePe accepted the Client ID / Secret (${gw.environment === 'TEST' ? 'sandbox — no real money' : 'live'}).` };
  } catch (err) {
    return { ok: false, message: err.userMessage && err.status ? err.userMessage : `Could not reach PhonePe: ${err.message}` };
  }
};

/** Webhook / server callback → which order. v2: JSON { payload: { merchantOrderId } }; v1: { response: base64 }. */
const webhookRef = (req) => {
  const b = req.body || {};
  if (b.payload?.merchantOrderId) return { merchantOrderId: b.payload.merchantOrderId };
  if (typeof b.response === 'string') {
    try {
      const d = JSON.parse(Buffer.from(b.response, 'base64').toString('utf8'));
      if (d.data?.merchantTransactionId) return { merchantOrderId: d.data.merchantTransactionId };
    } catch { /* not ours */ }
  }
  return null;
};

module.exports = { label: 'PhonePe', validate, createOrder, checkStatus, testConnection, webhookRef, _internals: { xVerify, tokens } };
