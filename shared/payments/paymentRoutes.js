/**
 * /api/v1/payments/* — the gateway-facing pages (no SCOMS login; the order id is an unguessable uuid
 * and nothing here credits money except settle(), which asks the gateway itself):
 *
 *   GET|POST /return/:id     the payer comes back from PhonePe / Paytm → settle → back to the portal
 *                            (order.returnUrl?payment=<id>&status=<..>) or to /done/:id (the app)
 *   GET      /pay/:id        Paytm: posts { mid, orderId, txnToken } to Paytm's payment page
 *   GET      /done/:id       a small result page (the student app's in-app browser closes on it)
 *   POST     /webhook/:provider   the gateway's server-to-server notice → settle (always answers 200)
 *
 * Mounted on every backend (and the combined server) so the links work whichever service started it.
 */
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const prisma = require('../database/client');
const logger = require('../utils/logger');
const { settle } = require('./settle');
const { gatewayFor, providerImpl } = require('./gateways');

const router = express.Router();
router.use(express.urlencoded({ extended: false, limit: '64kb' })); // Paytm posts forms back
router.use(express.json({ limit: '256kb' }));

const limiter = rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false });
router.use(limiter);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** a self-contained page with its own tight Content-Security-Policy */
const sendPage = (res, { title, body, nonce = null, formAction = null, status = 200 }) => {
  res.setHeader('Content-Security-Policy', [
    "default-src 'none'", "style-src 'unsafe-inline'", "img-src data:",
    nonce ? `script-src 'nonce-${nonce}'` : "script-src 'none'",
    `form-action ${formAction || "'none'"}`, "frame-ancestors 'none'", "base-uri 'none'",
  ].join('; '));
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f8fafc;color:#0f172a;margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:16px}
.c{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;max-width:420px;width:100%;text-align:center;box-shadow:0 4px 18px rgba(15,23,42,.06)}
h1{font-size:20px;margin:8px 0}p{color:#475569;font-size:14px;line-height:1.5;margin:6px 0}.ok{color:#15803d}.bad{color:#b91c1c}.wait{color:#b45309}
.big{font-size:40px}button{margin-top:14px;background:#4f46e5;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-weight:700;font-size:14px}
@media(prefers-color-scheme:dark){body{background:#0f172a;color:#e2e8f0}.c{background:#1e293b;border-color:#334155}p{color:#cbd5e1}}</style></head>
<body><div class="c">${body}</div></body></html>`);
};

const backToPortal = (order, status) => {
  if (!order?.returnUrl) return null;
  try {
    const u = new URL(order.returnUrl);
    u.searchParams.set('payment', order.id);
    u.searchParams.set('status', status);
    return u.toString();
  } catch { return null; }
};

// ------------------------------------------------------------------ the payer comes back
const onReturn = async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(404).send('Not found');
  let out;
  try {
    out = await settle(prisma, id);
  } catch (err) {
    logger.error(`Payment return ${id}: ${err.message}`);
    out = { status: 'PENDING' };
  }
  const order = out.order ? await prisma.paymentOrder.findUnique({ where: { id }, select: { id: true, returnUrl: true } }) : null;
  const to = backToPortal(order, out.status) || `../done/${id}`;
  return res.redirect(303, to);
};
router.get('/return/:id', onReturn);
router.post('/return/:id', onReturn);

// ------------------------------------------------------------------ Paytm hand-off page
router.get('/pay/:id', async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(404).send('Not found');
  const order = await prisma.paymentOrder.findUnique({ where: { id } });
  if (!order || order.provider !== 'PAYTM' || !order.checkoutData?.txnToken) return sendPage(res, { title: 'Payment', status: 404, body: '<h1>Payment not found</h1><p>Please start the payment again.</p>' });
  if (order.status !== 'CREATED') return res.redirect(303, `../done/${id}`);
  if (Date.now() - new Date(order.createdAt).getTime() > 14 * 60 * 1000) {
    return sendPage(res, { title: 'Payment expired', body: '<div class="big">⏱</div><h1>This payment link has expired</h1><p>Please go back and press Pay again.</p>' });
  }
  const gw = await gatewayFor(prisma, order.institutionId, 'PAYTM');
  if (!gw) return sendPage(res, { title: 'Payment', status: 404, body: '<h1>Payment not available</h1><p>Please pay at the fee office.</p>' });
  const { action, fields } = providerImpl('PAYTM').payPage(gw, order);
  const nonce = crypto.randomBytes(16).toString('base64');
  const inputs = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
  return sendPage(res, {
    title: 'Opening Paytm…', nonce, formAction: new URL(action).origin,
    body: `<h1>Opening Paytm…</h1><p>₹${esc(order.amount.toFixed(2))} — please wait.</p>
<form id="f" method="post" action="${esc(action)}">${inputs}<button type="submit">Continue to Paytm</button></form>
<script nonce="${nonce}">document.getElementById('f').submit();</script>`,
  });
});

// ------------------------------------------------------------------ result page
router.get('/done/:id', async (req, res) => {
  const { id } = req.params;
  if (!UUID.test(id)) return res.status(404).send('Not found');
  const o = await prisma.paymentOrder.findUnique({ where: { id }, select: { status: true, amount: true, receiptNumber: true, failureReason: true, purpose: true } });
  if (!o) return sendPage(res, { title: 'Payment', status: 404, body: '<h1>Payment not found</h1>' });
  const amount = `₹${o.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
  const page = {
    PAID: `<div class="big ok">✓</div><h1 class="ok">Payment received</h1><p>${amount}${o.receiptNumber ? ` — receipt ${esc(o.receiptNumber)}` : ''}</p><p>You can close this page.</p>`,
    FAILED: `<div class="big bad">✕</div><h1 class="bad">Payment failed</h1><p>${esc(o.failureReason || 'The payment did not go through.')}</p><p>No money was taken. If it was, it is returned by your bank automatically.</p>`,
    EXPIRED: '<div class="big bad">✕</div><h1 class="bad">Payment not completed</h1><p>Please start the payment again.</p>',
    CREATED: `<div class="big wait">…</div><h1 class="wait">Waiting for confirmation</h1><p>${amount} — the payment gateway has not confirmed it yet. If money was taken it will be recorded automatically within a few minutes.</p>`,
  }[o.status];
  return sendPage(res, { title: 'Payment', body: page });
});

// ------------------------------------------------------------------ gateway webhooks
router.post('/webhook/:provider', async (req, res) => {
  const provider = String(req.params.provider || '').toUpperCase();
  if (!['RAZORPAY', 'PHONEPE', 'PAYTM'].includes(provider)) return res.status(404).json({ ok: false });
  try {
    const ref = providerImpl(provider).webhookRef(req);
    if (!ref) return res.json({ ok: true, ignored: true });
    const order = await prisma.paymentOrder.findFirst({
      where: { provider, ...(ref.merchantOrderId ? { merchantOrderId: ref.merchantOrderId } : { gatewayOrderId: ref.gatewayOrderId }) },
      select: { id: true },
    });
    if (!order) return res.json({ ok: true, ignored: true });
    const out = await settle(prisma, order.id); // asks the gateway itself — the webhook body is only a hint
    return res.json({ ok: true, status: out.status });
  } catch (err) {
    logger.error(`Payment webhook (${provider}) failed: ${err.message}`);
    return res.status(500).json({ ok: false }); // the gateway retries later
  }
});

module.exports = router;
