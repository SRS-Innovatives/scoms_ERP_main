/**
 * Paytm Payment Gateway — the institution's own MID + Merchant Key (Paytm for Business dashboard →
 * Developer Settings → API Keys; the key is 16 characters).
 *
 * Flow: Initiate Transaction (signed) → txnToken (15 minutes) → our page /api/v1/payments/pay/:id
 * posts { mid, orderId, txnToken } to Paytm's Show Payment Page → Paytm posts the result back to
 * /api/v1/payments/return/:id. The payment counts only when Paytm's Transaction Status API (signed)
 * says TXN_SUCCESS with the full amount — the posted-back form is never trusted on its own.
 *
 * Hosts: new merchants use secure.paytmpayments.com (staging securestage.paytmpayments.com); older
 * MIDs may still be on securegw.paytm.in (staging securegw-stage.paytm.in) — set config.host then.
 * Checksum: Paytm's own algorithm (Paytm_Node_Checksum): SHA-256(body|salt)+salt, AES-128-CBC with
 * the merchant key and Paytm's fixed IV, base64.
 */
const crypto = require('crypto');
const { call, GatewayError } = require('../http');

const HOSTS = { TEST: 'https://securestage.paytmpayments.com', LIVE: 'https://secure.paytmpayments.com' };
const IV = '@@@@&&&&####$$$$';

const hostOf = (gw) => String(gw.config?.host || HOSTS[gw.environment]).replace(/\/+$/, '');
const websiteOf = (gw) => gw.config?.websiteName || (gw.environment === 'TEST' ? 'WEBSTAGING' : 'DEFAULT');

// ------------------------------------------------------------------ checksum (same as Paytm's library)
const encrypt = (input, key) => {
  const c = crypto.createCipheriv('AES-128-CBC', key, IV);
  return c.update(input, 'binary', 'base64') + c.final('base64');
};
const decrypt = (input, key) => {
  const d = crypto.createDecipheriv('AES-128-CBC', key, IV);
  return d.update(input, 'base64', 'binary') + d.final('binary');
};
const hashWithSalt = (params, salt) => `${crypto.createHash('sha256').update(`${params}|${salt}`).digest('hex')}${salt}`;
const generateSignature = (params, key, salt = crypto.randomBytes(3).toString('base64')) => encrypt(hashWithSalt(params, salt), key);
const verifySignature = (params, key, checksum) => {
  try {
    const plain = decrypt(checksum, key);
    const expected = hashWithSalt(params, plain.slice(-4));
    return plain.length === expected.length && crypto.timingSafeEqual(Buffer.from(plain), Buffer.from(expected));
  } catch { return false; }
};
/** posted form fields → the string Paytm signs: keys sorted, values joined with | (CHECKSUMHASH left out) */
const stringOfParams = (params) => Object.keys(params).filter((k) => k !== 'CHECKSUMHASH').sort()
  .map((k) => (params[k] !== null && params[k] !== undefined ? params[k] : '')).join('|'); // as Paytm's own library does

/** { body, head: { signature } } with the body string exactly as it was signed */
const signedRequest = (bodyObj, key) => {
  const body = JSON.stringify(bodyObj);
  return `{"body":${body},"head":{"signature":${JSON.stringify(generateSignature(body, key))}}}`;
};

const validate = ({ merchantId, secret, config = {} }) => {
  const errors = [];
  if (!/^[A-Za-z0-9]{6,30}$/.test(merchantId || '')) errors.push('Enter the Paytm MID (letters and numbers)');
  if (secret !== undefined && Buffer.byteLength(String(secret || '')) !== 16) errors.push('The Paytm Merchant Key is 16 characters');
  if (config.host && !/^https:\/\/[a-z0-9.-]+$/i.test(config.host)) errors.push('Host must look like https://secure.paytmpayments.com');
  return errors;
};

const initiate = async (gw, { orderId, amount, callbackUrl, custId }) => {
  const body = {
    requestType: 'Payment',
    mid: gw.merchantId,
    websiteName: websiteOf(gw),
    orderId,
    callbackUrl,
    txnAmount: { value: Number(amount).toFixed(2), currency: 'INR' },
    userInfo: { custId },
  };
  const url = `${hostOf(gw)}/theia/api/v1/initiateTransaction?mid=${encodeURIComponent(gw.merchantId)}&orderId=${encodeURIComponent(orderId)}`;
  return call(url, { method: 'POST', body: signedRequest(body, gw.secret) });
};

const createOrder = async ({ gw, order, returnUrl, apiBase }) => {
  const custId = `C${crypto.createHash('sha256').update(String(order.studentId || order.preAdmissionApplicationId || order.id)).digest('hex').slice(0, 20)}`;
  const r = await initiate(gw, { orderId: order.merchantOrderId, amount: order.amount, callbackUrl: returnUrl, custId });
  const info = r.data?.body?.resultInfo || {};
  const txnToken = r.data?.body?.txnToken;
  if (!r.ok || info.resultStatus !== 'S' || !txnToken) {
    throw new GatewayError(`Paytm initiate failed (${r.status}): ${info.resultCode || ''} ${info.resultMsg || ''}`, { status: r.status });
  }
  return {
    gatewayOrderId: order.merchantOrderId,
    checkoutData: { txnToken, payUrl: `${hostOf(gw)}/theia/api/v1/showPaymentPage?mid=${encodeURIComponent(gw.merchantId)}&orderId=${encodeURIComponent(order.merchantOrderId)}` },
    checkout: { type: 'REDIRECT', url: `${apiBase}/api/v1/payments/pay/${order.id}` },
  };
};

/** what /api/v1/payments/pay/:id posts to Paytm */
const payPage = (gw, order) => ({
  action: order.checkoutData?.payUrl,
  fields: { mid: gw.merchantId, orderId: order.merchantOrderId, txnToken: order.checkoutData?.txnToken },
});

const checkStatus = async ({ gw, order }) => {
  const r = await call(`${hostOf(gw)}/v3/order/status`, { method: 'POST', body: signedRequest({ mid: gw.merchantId, orderId: order.merchantOrderId }, gw.secret) });
  const b = r.data?.body || {};
  const status = b.resultInfo?.resultStatus;
  if (!r.ok && !status) throw new GatewayError(`Paytm status failed (${r.status})`, { status: r.status });
  if (status === 'TXN_SUCCESS') return { state: 'PAID', amountPaise: Math.round(Number(b.txnAmount) * 100), gatewayPaymentId: b.txnId, method: b.paymentMode || null };
  if (status === 'TXN_FAILURE') return { state: 'FAILED', reason: b.resultInfo?.resultMsg || 'Payment failed at Paytm' };
  return { state: 'PENDING', reason: status === 'NO_RECORD_FOUND' ? 'Not started at Paytm yet' : (b.resultInfo?.resultMsg || null) };
};

const testConnection = async (gw) => {
  try {
    const r = await initiate(gw, { orderId: `SCOMSTEST${Date.now()}`, amount: 1, callbackUrl: 'https://example.com/scoms-test', custId: 'SCOMSTEST' });
    const info = r.data?.body?.resultInfo || {};
    if (info.resultStatus === 'S') return { ok: true, message: `Paytm accepted the MID and key (${gw.environment === 'TEST' ? 'staging — no real money' : 'live'}). No money was taken.` };
    return { ok: false, message: `Paytm refused: ${info.resultMsg || `HTTP ${r.status}`}${info.resultCode ? ` (${info.resultCode})` : ''}` };
  } catch (err) {
    return { ok: false, message: `Could not reach Paytm: ${err.message}` };
  }
};

/** Webhook / callback form → which order (the form is only a hint; the status API decides) */
const webhookRef = (req) => {
  const id = req.body?.ORDERID || req.body?.orderId;
  return id ? { merchantOrderId: String(id) } : null;
};

module.exports = {
  label: 'Paytm', validate, createOrder, checkStatus, testConnection, webhookRef, payPage,
  _internals: { generateSignature, verifySignature, stringOfParams, encrypt, decrypt },
};
