/**
 * The Super Admin's Integrations page (IntegrationProvider rows): one honest row per channel.
 *   LIVE             the app really uses it now (real credentials set, or a feature that needs none)
 *   SIMULATED        the code exists but falls back to a pretend send (credentials missing)
 *   NOT_IMPLEMENTED  nothing is built for it yet
 *
 * syncIntegrationProviders() keeps the rows true. It runs at server start-up and each time the page is opened:
 *   - adds rows that are missing,
 *   - works LIVE / SIMULATED out again from the real keys (add an OpenAI key → AI shows LIVE),
 *     except a row whose status a Super Admin set by hand (statusSetManually),
 *   - replaces our own out-of-date notes (never a note someone wrote),
 *   - removes the old "Not yet selected" placeholders for bus GPS and biometric (both are built now), unless
 *     someone edited them.
 * It never changes what the app does — these rows only describe it.
 */
const prisma = require('../database/client');

const isConfigured = (...envVars) =>
  envVars.every((v) => v && !v.includes('your-') && !v.includes('example.com') && !v.includes('scoms.in') && v !== 'rzp_test_key' && v !== 'rzp_test_secret');

const aiKeyConfigured = async (db) => {
  const s = await db.platformAiSettings.findFirst({ select: { apiKey: true } }).catch(() => null);
  return Boolean((s?.apiKey && s.apiKey.trim().length >= 10) || isConfigured(process.env.OPENAI_API_KEY));
};

const PROVIDERS = [
  {
    channel: 'SMS', providerName: 'Fast2SMS', isActive: true,
    liveCheck: () => isConfigured(process.env.SMS_API_KEY),
    notes: 'shared/utils/notifications.js — sendSMSNotification()',
  },
  {
    channel: 'EMAIL', providerName: 'SMTP (Nodemailer)', isActive: true,
    liveCheck: () => isConfigured(process.env.SMTP_HOST, process.env.SMTP_USER, process.env.SMTP_PASSWORD),
    notes: 'shared/utils/notifications.js — sendEmailNotification(). Resend: SMTP_HOST smtp.resend.com, SMTP_USER resend, SMTP_FROM on a verified domain.',
  },
  {
    channel: 'WHATSAPP', providerName: 'Meta WhatsApp Business Cloud API', isActive: true,
    liveCheck: () => isConfigured(process.env.WHATSAPP_ACCESS_TOKEN, process.env.WHATSAPP_PHONE_NUMBER_ID),
    notes: 'shared/utils/notifications.js — sendWhatsAppNotification()',
  },
  // Each institution uses its OWN gateway account (Super Admin → Institution → Payment Gateway).
  // LIVE = at least one institution takes real (Live-mode) payments through it.
  ...['RAZORPAY', 'PHONEPE', 'PAYTM'].map((provider) => ({
    channel: 'PAYMENT_GATEWAY', providerName: { RAZORPAY: 'Razorpay', PHONEPE: 'PhonePe', PAYTM: 'Paytm' }[provider], isActive: true,
    liveCheck: async (db) => {
      try { return (await db.institutionPaymentGateway.count({ where: { provider, isActive: true, environment: 'LIVE' } })) > 0; } catch { return false; }
    },
    notes: 'shared/payments — each institution\'s own merchant account, set up by the Super Admin (Institution → Payment Gateway). A payment counts only after the gateway\'s own status API confirms it.',
  })),
  {
    channel: 'AI_ASSISTANT', providerName: 'OpenAI', isActive: true,
    liveCheck: aiKeyConfigured,
    notes: 'shared/utils/aiProvider.js — AI study help. Key: Super Admin → AI Configuration (or OPENAI_API_KEY). Without one, answers are labelled "simulated".',
  },
  {
    channel: 'PUSH_NOTIFICATIONS', providerName: 'Firebase Cloud Messaging', isActive: true,
    liveCheck: () => isConfigured(process.env.FIREBASE_SERVICE_ACCOUNT_JSON),
    notes: 'scoms-app-backend/src/modules/pushNotifications/sender.js — phone notifications to the mobile apps. Needs FIREBASE_SERVICE_ACCOUNT_JSON; without it pushes are only logged (in-app notifications still work).',
  },
  {
    channel: 'GPS_TRACKING', providerName: "Driver's phone (SCOMS Staff app)", isActive: true, status: 'LIVE',
    notes: 'Live bus tracking: the driver starts the trip in the staff app (Driver area) and the phone sends its location; parents see the bus and get "bus is near" alerts. shared/transport. No GPS hardware needed.',
  },
  {
    channel: 'BIOMETRIC', providerName: "Attendance file import (any machine's export)", isActive: true, status: 'LIVE',
    notes: "Admin → Attendance → biometric import: upload the attendance file exported from any biometric machine (controllers/biometricController.js). There is no live connection to a device.",
  },
  {
    channel: 'CLOUD_STORAGE', providerName: 'Amazon S3', isActive: false, status: 'NOT_IMPLEMENTED',
    notes: 'No cloud storage yet. Uploaded files (photos, logos, gallery, study material, submissions) are saved in the database and served by shared/media — this works, but the database grows with every file.',
  },
  {
    channel: 'VIDEO_MEETING', providerName: 'Not yet selected', isActive: false, status: 'NOT_IMPLEMENTED',
    notes: 'No video-meeting code path exists in this codebase yet (e.g. for virtual PTM / online classes).',
  },
  {
    channel: 'RFID', providerName: 'Not yet selected', isActive: false, status: 'NOT_IMPLEMENTED',
    notes: 'RFID (smart gate / library card tap) was explicitly deferred earlier this session pending a hardware vendor decision.',
  },
];

/** Our own earlier notes that were wrong / out of date — replaced; a note anyone else wrote is kept. */
const OLD_NOTES = new Set([
  'STORAGE_* env vars are placeholders — no code reads them yet. File uploads are currently parsed in-memory only, never persisted.',
  'shared/utils/notifications.js — sendEmailNotification()',
  'shared/utils/paymentGateway.js — real HMAC-SHA256 signature verification when live',
  'shared/utils/paymentGateway.js — real HMAC-SHA256 signature verification when live. rzp_test_ keys take test payments only.',
]);

/** Placeholders for channels that are built now — removed if nobody edited them. */
const RETIRED = [
  { channel: 'GPS_TRACKING', providerName: 'Not yet selected', notes: 'Live bus GPS tracking was explicitly deferred earlier this session pending a hardware vendor decision. TransportRoute/Vehicle records exist; no live location feed does.' },
  { channel: 'BIOMETRIC', providerName: 'Not yet selected', notes: 'Biometric attendance was explicitly deferred earlier this session pending a hardware vendor decision.' },
];

/** → { created, updated, removed } */
const syncIntegrationProviders = async (db = prisma) => {
  const out = { created: 0, updated: 0, removed: 0 };
  for (const p of PROVIDERS) {
    const status = p.status || ((await p.liveCheck(db)) ? 'LIVE' : 'SIMULATED');
    const row = await db.integrationProvider.findUnique({ where: { channel_providerName: { channel: p.channel, providerName: p.providerName } } });
    if (!row) {
      await db.integrationProvider.create({ data: { channel: p.channel, providerName: p.providerName, status, isActive: p.isActive, notes: p.notes } });
      out.created += 1;
      continue;
    }
    const data = {};
    if (!row.statusSetManually && row.status !== status) data.status = status;
    if ((row.notes == null || OLD_NOTES.has(row.notes)) && row.notes !== p.notes) data.notes = p.notes;
    if (Object.keys(data).length) {
      await db.integrationProvider.update({ where: { id: row.id }, data });
      out.updated += 1;
    }
  }
  for (const r of RETIRED) {
    const gone = await db.integrationProvider.deleteMany({
      where: { channel: r.channel, providerName: r.providerName, status: 'NOT_IMPLEMENTED', statusSetManually: false, OR: [{ notes: r.notes }, { notes: null }] },
    });
    out.removed += gone.count;
  }
  return out;
};

// kept for anything that still calls the old name
const seedIntegrationProviders = () => syncIntegrationProviders(prisma);

module.exports = { syncIntegrationProviders, seedIntegrationProviders, PROVIDERS, isConfigured };
