/**
 * Server-error alerts — tells you when something breaks in production, instead of waiting for a
 * user to complain.
 *
 * What triggers one:  a request that ends in a server error (HTTP 500 / 503 — see
 * shared/middleware/errorHandler.js), and a crash of the process (uncaught exception /
 * unhandled promise rejection). Bad input from a user (4xx) never alerts.
 *
 * Where it goes (each is optional — with neither set, nothing is sent and nothing changes):
 *   ALERT_WEBHOOK_URL   a Slack / Discord / Microsoft Teams / Google Chat / Telegram incoming-webhook URL
 *   ALERT_EMAIL_TO      one or more addresses (comma separated); uses the existing SMTP_* settings
 *
 * Built so it can never make things worse:
 *   - never blocks or fails the request (everything is fire-and-forget, with short time-outs)
 *   - the same problem alerts at most once per ALERT_COOLDOWN_MINUTES (default 15); repeats are
 *     counted and reported with the next alert — one broken screen can't flood a chat
 *   - at most ALERT_MAX_PER_HOUR alerts (default 20) per server process
 *   - never includes request bodies, query strings, headers or tokens; emails, long numbers,
 *     tokens and database URLs are scrubbed from the error text
 *   - in production each alert is also kept as a SERVER_ERROR entry in the platform audit log
 *     (Super Admin only — it carries no institution id in the visible columns)
 */
const logger = require('../utils/logger');

const state = { seen: new Map(), sent: [], capped: 0 };

const cooldownMs = () => Math.max(1, Number(process.env.ALERT_COOLDOWN_MINUTES) || 15) * 60 * 1000;
const maxPerHour = () => Math.max(1, Number(process.env.ALERT_MAX_PER_HOUR) || 20);
const serviceName = () => process.env.ALERT_SERVICE_NAME || process.env.RENDER_SERVICE_NAME || 'scoms-backend';
const hasWebhook = () => Boolean(process.env.ALERT_WEBHOOK_URL);
const hasEmail = () => Boolean(process.env.ALERT_EMAIL_TO);

/** Takes personal data / secrets out of text that is about to leave the server. */
const scrub = (text) => String(text ?? '')
  .replace(/\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/\S+/gi, '[database-url]')
  .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[token]')
  .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 [redacted]')
  .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
  .replace(/`[^`\s]+:\d{2,5}`/g, '`[host]`') // "Can't reach database server at `host:5432`"
  .replace(/\b\d{8,}\b/g, '[number]');

/** "/students/3f2a…/documents?x=1" → "/students/:id/documents" (also used to group repeats). */
const normalizePath = (p) => String(p || '').split('?')[0]
  .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, ':id')
  .replace(/\/\d+(?=\/|$)/g, '/:id')
  .replace(/\/[A-Za-z0-9_-]{20,}(?=\/|$)/g, '/:id');

/**
 * One short line about the error. Prisma errors embed the whole failing query — with the data
 * being saved — in the message, so for a long message only its first and last line are kept
 * (what failed, and why).
 */
const summarize = (err) => {
  const lines = String(err?.message ?? err ?? 'Unknown error').split('\n').map((l) => l.trim()).filter(Boolean);
  const text = lines.length > 3 ? `${lines[0]} … ${lines[lines.length - 1]}` : lines.join(' ');
  return scrub(text).slice(0, 300);
};

/** The first few stack frames that are our own code, with the machine's folder names removed. */
const topFrames = (err, count = 3) => {
  const root = process.cwd().replace(/\\/g, '/');
  const frames = String(err?.stack || '').split('\n').slice(1).map((l) => l.trim()).filter((l) => l.startsWith('at '));
  const own = frames.filter((l) => !l.includes('node_modules') && !l.includes('node:internal'));
  return (own.length ? own : frames).slice(0, count).map((l) => scrub(l.replace(/\\/g, '/').split(`${root}/`).join('').replace('/opt/render/project/src/', '')));
};

const fingerprintOf = (err, route, status, kind) => [serviceName(), kind, status, err?.name || 'Error', err?.code || '', route, topFrames(err, 1)[0] || ''].join('|');

const buildAlert = (err, req, { status, kind, repeats, code }) => {
  const method = req?.method || '';
  const route = req ? normalizePath(`${req.baseUrl || ''}${req.route?.path || ''}` || req.originalUrl) : '';
  const where = req ? `${method} ${normalizePath(req.originalUrl)}` : kind;
  const headline = kind === 'request' ? `${where} → ${status}` : `${kind === 'uncaughtException' ? 'Server crashed' : 'Unhandled promise rejection'} (${kind})`;
  const env = process.env.NODE_ENV || 'development';
  const lines = [
    `🔴 SCOMS server error — ${serviceName()} (${env})`,
    headline + (code || err?.code || err?.errorCode ? ` · ${code || err.code || err.errorCode}` : ''),
    summarize(err),
    ...topFrames(err).map((f) => `   ${f}`),
    [
      repeats > 0 ? `${repeats} more since the last alert` : 'first time in this period',
      req?.institutionId ? `institution ${String(req.institutionId).slice(0, 8)}` : null,
      new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC',
    ].filter(Boolean).join(' · '),
  ];
  return { text: lines.join('\n'), subject: `[SCOMS] Server error — ${serviceName()} — ${headline}`.slice(0, 200), route };
};

const sendWebhook = async (text) => {
  if (!hasWebhook()) return false;
  // `text` (Slack, Teams, Google Chat, Telegram) and `content` (Discord) — each ignores the other
  const body = text.length > 1800 ? `${text.slice(0, 1797)}...` : text;
  const res = await fetch(process.env.ALERT_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: body, content: body }),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`webhook answered HTTP ${res.status}`);
  return true;
};

const sendEmail = async (subject, text) => {
  if (!hasEmail()) return false;
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASSWORD: pass } = process.env;
  if (!host || !user || !pass || pass === 'your-app-password') return false; // SMTP not set up (placeholder values)
  const nodemailer = require('nodemailer');
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const transporter = nodemailer.createTransport({
    host, port, secure: port === 465, auth: { user, pass }, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 10000,
  });
  // SMTP_FROM when set (needed with Resend, whose SMTP login "resend" is not an address) — else the login itself
  const from = process.env.SMTP_FROM || (user.includes('@') ? `"SCOMS Alerts" <${user}>` : null);
  if (!from) return false;
  await transporter.sendMail({ from, to: process.env.ALERT_EMAIL_TO, subject, text });
  return true;
};

const persist = async (err, req, { status, kind, route, text }) => {
  const on = process.env.ALERT_PERSIST === 'on' || (process.env.ALERT_PERSIST !== 'off' && process.env.NODE_ENV === 'production');
  if (!on) return false;
  const prisma = require('../database/client');
  await prisma.auditLog.create({
    data: {
      action: 'SERVER_ERROR',
      module: 'SYSTEM',
      entity: route || kind,
      newValues: { service: serviceName(), status, kind, institutionId: req?.institutionId || null, message: text.slice(0, 1000) },
    },
  });
  return true;
};

/**
 * Decide whether this error deserves an alert and send it in the background.
 * Returns { status: 'sent' | 'off' | 'suppressed' | 'capped', delivery: Promise } and never throws.
 */
const reportServerError = (err, req = null, { status = 500, kind = 'request', code } = {}) => {
  try {
    const now = Date.now();
    const route = req ? normalizePath(`${req.baseUrl || ''}${req.route?.path || ''}` || req.originalUrl) : '';
    const fp = fingerprintOf(err, route, status, kind);

    const entry = state.seen.get(fp);
    if (entry && now - entry.at < cooldownMs()) {
      entry.repeats += 1;
      return { status: 'suppressed', delivery: Promise.resolve() };
    }
    state.sent = state.sent.filter((t) => now - t < 3600 * 1000);
    if (state.sent.length >= maxPerHour()) {
      state.capped += 1;
      return { status: 'capped', delivery: Promise.resolve() };
    }
    const repeats = entry?.repeats || 0;
    state.seen.set(fp, { at: now, repeats: 0 });
    if (state.seen.size > 500) state.seen.delete(state.seen.keys().next().value);
    state.sent.push(now);

    const alert = buildAlert(err, req, { status, kind, repeats, code });
    const jobs = [
      persist(err, req, { status, kind, route: alert.route, text: alert.text }),
      sendWebhook(alert.text),
      sendEmail(alert.subject, alert.text),
    ].map((p) => p.catch((e) => { logger.warn(`Alert delivery failed: ${scrub(e.message)}`); return false; }));
    const delivery = Promise.all(jobs);
    return { status: hasWebhook() || hasEmail() ? 'sent' : 'off', delivery };
  } catch (e) {
    logger.warn(`Alert skipped: ${e.message}`);
    return { status: 'off', delivery: Promise.resolve() };
  }
};

/**
 * Alerts for a crashing process. Today an uncaught exception / unhandled rejection already ends
 * the process (Render restarts it); that is kept — the process still exits, but only after the
 * alert has had up to 3 seconds to leave.
 */
const installProcessAlerts = (name) => {
  if (global.__scomsProcessAlerts) return;
  global.__scomsProcessAlerts = true;
  if (name && !process.env.ALERT_SERVICE_NAME && !process.env.RENDER_SERVICE_NAME) process.env.ALERT_SERVICE_NAME = name;
  const crash = (err, kind) => {
    const error = err instanceof Error ? err : new Error(String(err));
    logger.error(`${kind}: ${error.message}`, { stack: error.stack });
    const { delivery } = reportServerError(error, null, { kind });
    Promise.race([delivery, new Promise((r) => setTimeout(r, 3000))]).finally(() => process.exit(1));
  };
  process.on('uncaughtException', (err) => crash(err, 'uncaughtException'));
  process.on('unhandledRejection', (reason) => crash(reason, 'unhandledRejection'));
};

/** Sends a clearly-marked test message right now (ignores the cooldown) — `npm run alerts:test`. */
const sendTestAlert = async () => {
  const text = `🧪 SCOMS test alert — ${serviceName()} (${process.env.NODE_ENV || 'development'})\nIf you can read this, error alerts reach you. Nothing is wrong.\n${new Date().toISOString().replace('T', ' ').slice(0, 16)} UTC`;
  const result = { webhook: null, email: null };
  if (hasWebhook()) { try { result.webhook = await sendWebhook(text); } catch (e) { result.webhook = `failed: ${scrub(e.message)}`; } }
  if (hasEmail()) { try { result.email = (await sendEmail('[SCOMS] Test alert', text)) || 'skipped (SMTP not configured)'; } catch (e) { result.email = `failed: ${scrub(e.message)}`; } }
  return result;
};

const _resetForTests = () => { state.seen.clear(); state.sent = []; state.capped = 0; };

module.exports = { reportServerError, installProcessAlerts, sendTestAlert, scrub, summarize, normalizePath, _resetForTests };
