/**
 * Which gateway sends every SMS, and how — chosen by the Super Admin (SMS Administration → SMS Gateway,
 * table PlatformSmsSettings, keys encrypted). Used by shared/utils/notifications.js sendSMSNotification().
 *
 *   FAST2SMS  Fast2SMS "Quick SMS" route (Indian, paid; needs one ₹100+ recharge before its API works)
 *   GUPSHUP   Gupshup Enterprise SMS (Indian; delivers once DLT — Sender ID + templates — is done)
 *   TEXTBEE   textbee.dev — sends from the owner's own Android phone and SIM (free; for testing)
 *   OFF       nothing is sent — every SMS is written to the SMS log as simulated
 *
 * No saved settings → the server's SMS_API_KEY (Fast2SMS), exactly as before this page existed.
 * Adding a gateway = one entry in GATEWAYS (its fields and its send()).
 */
const prisma = require('../database/client');

const placeholder = (v) => !v || /^your-|example/i.test(String(v));

/** each gateway: the fields the Super Admin fills in, and how one SMS goes out */
const GATEWAYS = {
  FAST2SMS: {
    label: 'Fast2SMS',
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true }],
    /** → { ok, error? } */
    send: async ({ apiKey }, { to, message, unicode }) => {
      const url = `https://www.fast2sms.com/dev/bulkV2?route=q&message=${encodeURIComponent(message)}${unicode ? '&language=unicode' : ''}&flash=0&numbers=${encodeURIComponent(to)}`;
      const res = await fetch(url, { method: 'GET', headers: { authorization: apiKey, 'cache-control': 'no-cache' } });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.return === true) return { ok: true };
      return { ok: false, error: (Array.isArray(body.message) ? body.message.join(' ') : body.message) || `Fast2SMS answered ${res.status}` };
    },
  },
  // Gupshup Enterprise SMS (enterprise.smsgupshup.com, API v1.1). POST over HTTPS, so the password never
  // sits in a web address. Answer: "success | 919812345678 | <id>" or "error | <code> | <reason>".
  // In India it delivers business SMS only once DLT is done (approved Sender ID + templates).
  GUPSHUP: {
    label: 'Gupshup',
    fields: [
      { key: 'userId', label: 'User ID', secret: false, required: true },
      { key: 'password', label: 'Password', secret: true, required: true },
      // up to 8 letters, approved in the Gupshup account; empty = the account's default
      { key: 'mask', label: 'Sender ID (mask)', secret: false, required: false },
      // DLT Principal Entity ID — sent when filled in (DLT registration)
      { key: 'entityId', label: 'DLT Entity ID (optional)', secret: false, required: false },
    ],
    send: async ({ userId, password, mask, entityId }, { to, message, unicode }) => {
      const digits = String(to).replace(/\D/g, '');
      const params = new URLSearchParams({
        method: 'sendMessage',
        send_to: digits.length === 10 ? `91${digits}` : digits, // pure numbers, with the country code
        msg: message,
        msg_type: unicode ? 'Unicode_Text' : 'TEXT',
        userid: userId,
        auth_scheme: 'plain',
        password,
        v: '1.1',
        format: 'text',
        ...(mask ? { mask } : {}),
        ...(entityId ? { principalEntityId: entityId } : {}),
      });
      const res = await fetch('https://enterprise.smsgupshup.com/GatewayAPI/rest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });
      const text = String(await res.text().catch(() => '')).trim();
      const [status, code, ...rest] = text.split('|').map((x) => x.trim());
      if (res.ok && /^success$/i.test(status)) return { ok: true };
      return { ok: false, error: rest.length ? `${rest.join(' | ')} (code ${code})` : text || `Gupshup answered ${res.status}` };
    },
  },
  TEXTBEE: {
    label: 'textbee (own Android phone)',
    fields: [
      { key: 'apiKey', label: 'API key', secret: true, required: true },
      // optional: without it textbee uses the account's default (or most recently active) phone
      { key: 'deviceId', label: 'Device ID (optional)', secret: false, required: false },
    ],
    send: async ({ apiKey, deviceId }, { to, message }) => {
      const digits = String(to).replace(/\D/g, '');
      const recipient = String(to).trim().startsWith('+') ? `+${digits}` : digits.length === 10 ? `+91${digits}` : `+${digits}`;
      const res = await fetch('https://api.textbee.dev/api/v1/gateway/send-sms', {
        method: 'POST',
        headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipients: [recipient], message, ...(deviceId ? { deviceId } : {}) }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.success !== false && !body.error) return { ok: true };
      return { ok: false, error: body.message || body.error || `textbee answered ${res.status}` };
    },
  },
};
const PROVIDERS = [...Object.keys(GATEWAYS), 'OFF'];

// ---------------------------------------------------------------- saved settings
let cached = null; // { at, value }
const CACHE_MS = 60 * 1000;

const readRow = async () => {
  const row = await prisma.platformSmsSettings.findUnique({ where: { id: 'singleton' } }).catch(() => null);
  if (!row) return null;
  let credentials = {};
  try { credentials = row.credentials ? JSON.parse(row.credentials) : {}; } catch { credentials = {}; }
  return { provider: row.provider, credentials, updatedBy: row.updatedBy, updatedAt: row.updatedAt };
};

/** forget the cached settings (after a save) */
const forgetSmsSettings = () => { cached = null; };

/**
 * What sends SMS now → { provider: 'FAST2SMS' | 'TEXTBEE' | 'OFF' | null, keys, source: 'PAGE' | 'SERVER' | 'NONE' }
 * provider null = nothing usable (no keys anywhere) → simulated.
 */
const activeSmsGateway = async () => {
  if (!cached || Date.now() - cached.at > CACHE_MS) cached = { at: Date.now(), value: await readRow() };
  const saved = cached.value;
  if (saved) {
    if (saved.provider === 'OFF') return { provider: 'OFF', keys: {}, source: 'PAGE' };
    const keys = saved.credentials?.[saved.provider] || {};
    const gw = GATEWAYS[saved.provider];
    if (gw && gw.fields.every((f) => !f.required || !placeholder(keys[f.key]))) return { provider: saved.provider, keys, source: 'PAGE' };
    return { provider: null, keys: {}, source: 'PAGE' }; // chosen, but its keys are missing
  }
  const apiKey = process.env.SMS_API_KEY;
  if (!placeholder(apiKey)) return { provider: 'FAST2SMS', keys: { apiKey }, source: 'SERVER' };
  return { provider: null, keys: {}, source: 'NONE' };
};

/** Sends one SMS through `gateway` (from activeSmsGateway, or a test) → { ok, provider, error? } */
const sendThrough = async (gateway, { to, message, unicode = false }) => {
  const gw = GATEWAYS[gateway.provider];
  if (!gw) return { ok: false, provider: gateway.provider, error: 'No SMS gateway is set up' };
  try {
    const r = await gw.send(gateway.keys, { to, message, unicode });
    return { ...r, provider: gw.label };
  } catch (err) {
    return { ok: false, provider: gw.label, error: err.message || 'Could not reach the SMS gateway' };
  }
};

/** last 4 characters only — what the page shows for a saved key */
const mask = (v) => (v ? `••••${String(v).slice(-4)}` : null);

/** the settings as the Super Admin page sees them — keys masked, never in full */
const smsSettingsForPage = async () => {
  forgetSmsSettings();
  const saved = await readRow();
  const active = await activeSmsGateway();
  const gateways = Object.entries(GATEWAYS).map(([key, gw]) => ({
    key,
    label: gw.label,
    fields: gw.fields.map((f) => {
      const value = saved?.credentials?.[key]?.[f.key];
      return { key: f.key, label: f.label, secret: f.secret, required: f.required, saved: Boolean(value), shown: value ? (f.secret ? mask(value) : value) : null };
    }),
  }));
  return {
    provider: saved?.provider || null, // null = never saved here (the server's SMS_API_KEY decides)
    active: { provider: active.provider, source: active.source, label: active.provider ? (GATEWAYS[active.provider]?.label || 'Off') : null },
    serverKeySet: !placeholder(process.env.SMS_API_KEY),
    gateways,
    updatedBy: saved?.updatedBy || null,
    updatedAt: saved?.updatedAt || null,
  };
};

/**
 * Saves the Super Admin's choice. `keys` = { FAST2SMS: { apiKey }, TEXTBEE: { apiKey, deviceId } } — a field
 * left empty keeps what was saved; `clear: ['TEXTBEE.deviceId']` empties one on purpose.
 */
const saveSmsSettings = async ({ provider, keys = {}, clear = [], updatedBy }) => {
  if (!PROVIDERS.includes(provider)) throw Object.assign(new Error(`Choose one of: ${PROVIDERS.join(', ')}`), { status: 400 });
  const saved = (await readRow())?.credentials || {};
  const next = { ...saved };
  for (const [gwKey, gw] of Object.entries(GATEWAYS)) {
    const incoming = keys[gwKey] || {};
    const merged = { ...(saved[gwKey] || {}) };
    for (const f of gw.fields) {
      const v = typeof incoming[f.key] === 'string' ? incoming[f.key].trim() : '';
      if (v) merged[f.key] = v;
      if (clear.includes(`${gwKey}.${f.key}`)) delete merged[f.key];
    }
    if (Object.keys(merged).length) next[gwKey] = merged; else delete next[gwKey];
  }
  if (provider !== 'OFF') {
    const missing = GATEWAYS[provider].fields.filter((f) => f.required && !next[provider]?.[f.key]).map((f) => f.label);
    if (missing.length) throw Object.assign(new Error(`${GATEWAYS[provider].label}: enter the ${missing.join(', ')}`), { status: 400 });
  }
  await prisma.platformSmsSettings.upsert({
    where: { id: 'singleton' },
    update: { provider, credentials: JSON.stringify(next), updatedBy: updatedBy || null },
    create: { id: 'singleton', provider, credentials: JSON.stringify(next), updatedBy: updatedBy || null },
  });
  forgetSmsSettings();
  return smsSettingsForPage();
};

module.exports = { GATEWAYS, PROVIDERS, activeSmsGateway, sendThrough, smsSettingsForPage, saveSmsSettings, forgetSmsSettings };
