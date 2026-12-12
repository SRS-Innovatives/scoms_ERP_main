/**
 * Super Admin → Integrations (shared/integrations/seedIntegrationProviders.js + systemController).
 *   - every channel has its row; running again changes nothing,
 *   - bus GPS and biometric are LIVE (both are built), with the old "Not yet selected" placeholders removed —
 *     unless someone edited one; cloud storage says files are saved in the database,
 *   - LIVE / SIMULATED follow the real keys (an OpenAI key in AI Configuration → AI LIVE), at every refresh,
 *   - a status a Super Admin set by hand is kept; "Automatic" hands it back; their own notes are never replaced,
 *   - the page shows the two new channels, the Automatic choice and a fresh edit box per provider.
 *
 * No database: an in-memory stand-in for the Prisma calls used.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { syncIntegrationProviders } = require('../shared/integrations/seedIntegrationProviders');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push(`  ok   ${name}`);
  } catch (err) {
    failures += 1;
    results.push(`  FAIL ${name}\n       ${err.message}`);
  }
};

const fakeDb = (rows = [], aiKey = null) => {
  let seq = 0;
  const match = (r, w) => Object.entries(w).every(([k, v]) => {
    if (k === 'OR') return v.some((c) => match(r, c));
    return r[k] === v;
  });
  return {
    _rows: rows,
    platformAiSettings: { findFirst: async () => (aiKey ? { apiKey: aiKey } : null) },
    integrationProvider: {
      findUnique: async ({ where }) => rows.find((r) => r.channel === where.channel_providerName.channel && r.providerName === where.channel_providerName.providerName) || null,
      create: async ({ data }) => { const r = { id: `p${(seq += 1)}`, statusSetManually: false, ...data }; rows.push(r); return r; },
      update: async ({ where, data }) => Object.assign(rows.find((r) => r.id === where.id), data),
      deleteMany: async ({ where }) => {
        const gone = rows.filter((r) => match(r, where));
        gone.forEach((g) => rows.splice(rows.indexOf(g), 1));
        return { count: gone.length };
      },
    },
  };
};
const row = (db, channel) => db._rows.find((r) => r.channel === channel && r.isActive) || db._rows.find((r) => r.channel === channel);
const withEnv = async (vars, fn) => {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.entries(vars).forEach(([k, v]) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  try { return await fn(); } finally { Object.entries(saved).forEach(([k, v]) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; }); }
};
const NO_KEYS = { SMS_API_KEY: undefined, SMTP_HOST: undefined, SMTP_USER: undefined, SMTP_PASSWORD: undefined, WHATSAPP_ACCESS_TOKEN: undefined, WHATSAPP_PHONE_NUMBER_ID: undefined, RAZORPAY_KEY_ID: undefined, RAZORPAY_KEY_SECRET: undefined, OPENAI_API_KEY: undefined, FIREBASE_SERVICE_ACCOUNT_JSON: undefined };

(async () => {
  await test('every channel gets its row; a second run changes nothing', async () => withEnv(NO_KEYS, async () => {
    const db = fakeDb();
    // 11 channels; payments has three rows (each institution uses its own Razorpay / PhonePe / Paytm account),
    // SMS three (Fast2SMS, Gupshup, textbee — the Super Admin picks one in SMS Administration → SMS Gateway),
    // video meetings two (free meet.jit.si, own Jitsi server)
    assert.deepStrictEqual(await syncIntegrationProviders(db), { created: 16, updated: 0, removed: 0 });
    assert.deepStrictEqual(db._rows.filter((r) => r.channel === 'SMS').map((r) => r.providerName).sort(), ['Fast2SMS', 'Gupshup', 'textbee (own Android phone)']);
    assert.deepStrictEqual(db._rows.filter((r) => r.channel === 'PAYMENT_GATEWAY').map((r) => r.providerName).sort(), ['Paytm', 'PhonePe', 'Razorpay']);
    assert.deepStrictEqual(await syncIntegrationProviders(db), { created: 0, updated: 0, removed: 0 });
    const channels = new Set(db._rows.map((r) => r.channel));
    for (const c of ['SMS', 'EMAIL', 'WHATSAPP', 'PAYMENT_GATEWAY', 'AI_ASSISTANT', 'PUSH_NOTIFICATIONS', 'CLOUD_STORAGE', 'VIDEO_MEETING', 'BIOMETRIC', 'RFID', 'GPS_TRACKING']) assert.ok(channels.has(c), c);
  }));

  await test('bus GPS and biometric are LIVE; cloud storage says files are saved in the database', async () => withEnv(NO_KEYS, async () => {
    const db = fakeDb();
    await syncIntegrationProviders(db);
    assert.deepStrictEqual([row(db, 'GPS_TRACKING').status, row(db, 'GPS_TRACKING').providerName], ['LIVE', "Driver's phone (SCOMS Staff app)"]);
    assert.strictEqual(row(db, 'BIOMETRIC').status, 'LIVE');
    assert.match(row(db, 'BIOMETRIC').notes, /no live connection/i);
    assert.strictEqual(row(db, 'CLOUD_STORAGE').status, 'NOT_IMPLEMENTED');
    assert.match(row(db, 'CLOUD_STORAGE').notes, /saved in the database/);
    assert.doesNotMatch(row(db, 'CLOUD_STORAGE').notes, /never persisted/);
  }));

  await test('an existing database: the wrong notes and old placeholders are fixed; edited ones are kept', async () => withEnv(NO_KEYS, async () => {
    const db = fakeDb([
      { id: 'g', channel: 'GPS_TRACKING', providerName: 'Not yet selected', status: 'NOT_IMPLEMENTED', isActive: false, statusSetManually: false, notes: 'Live bus GPS tracking was explicitly deferred earlier this session pending a hardware vendor decision. TransportRoute/Vehicle records exist; no live location feed does.' },
      { id: 'b', channel: 'BIOMETRIC', providerName: 'Not yet selected', status: 'NOT_IMPLEMENTED', isActive: false, statusSetManually: false, notes: 'Our own vendor shortlist: ZKTeco, eSSL' },
      { id: 'c', channel: 'CLOUD_STORAGE', providerName: 'Amazon S3', status: 'NOT_IMPLEMENTED', isActive: false, statusSetManually: false, notes: 'STORAGE_* env vars are placeholders — no code reads them yet. File uploads are currently parsed in-memory only, never persisted.' },
      { id: 'w', channel: 'WHATSAPP', providerName: 'Meta WhatsApp Business Cloud API', status: 'SIMULATED', isActive: true, statusSetManually: false, notes: 'Waiting for Meta business verification' },
    ]);
    const r = await syncIntegrationProviders(db);
    assert.strictEqual(r.removed, 1, 'the untouched GPS placeholder is removed');
    assert.ok(!db._rows.find((x) => x.id === 'g'));
    assert.ok(db._rows.find((x) => x.id === 'b'), 'a placeholder someone wrote a note on is kept (shown as an alternative)');
    assert.match(db._rows.find((x) => x.id === 'c').notes, /saved in the database/, 'our own wrong note is replaced');
    assert.strictEqual(db._rows.find((x) => x.id === 'w').notes, 'Waiting for Meta business verification', 'a note someone wrote is kept');
  }));

  await test('LIVE / SIMULATED follow the real keys at every refresh — including the AI key saved in AI Configuration', async () => {
    const db = fakeDb();
    await withEnv(NO_KEYS, () => syncIntegrationProviders(db));
    assert.strictEqual(row(db, 'AI_ASSISTANT').status, 'SIMULATED');
    assert.strictEqual(row(db, 'SMS').status, 'SIMULATED');
    await withEnv({ ...NO_KEYS, SMS_API_KEY: 'k'.repeat(40), FIREBASE_SERVICE_ACCOUNT_JSON: '{"project_id":"x"}' }, () => syncIntegrationProviders(db));
    assert.strictEqual(row(db, 'SMS').status, 'LIVE');
    assert.strictEqual(row(db, 'PUSH_NOTIFICATIONS').status, 'LIVE');
    const withAi = fakeDb(db._rows, 'sk-real-key-1234567890');
    await withEnv(NO_KEYS, () => syncIntegrationProviders(withAi));
    assert.strictEqual(row(withAi, 'AI_ASSISTANT').status, 'LIVE', 'key saved in Super Admin → AI Configuration');
    await withEnv({ ...NO_KEYS, SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'notifications@scoms.in', SMTP_PASSWORD: 'x' }, () => syncIntegrationProviders(withAi));
    assert.strictEqual(row(withAi, 'EMAIL').status, 'SIMULATED', 'the sample address from .env.example does not count');
  });

  await test('a status set by hand is kept by the refresh', async () => withEnv(NO_KEYS, async () => {
    const db = fakeDb();
    await syncIntegrationProviders(db);
    Object.assign(row(db, 'PAYMENT_GATEWAY'), { status: 'LIVE', statusSetManually: true });
    await syncIntegrationProviders(db);
    assert.strictEqual(row(db, 'PAYMENT_GATEWAY').status, 'LIVE');
  }));

  await test('the edit endpoint: a status set by hand is marked; "Automatic" hands it back', async () => {
    const rows = [];
    const db = fakeDb(rows);
    await withEnv(NO_KEYS, () => syncIntegrationProviders(db));
    const target = row(db, 'PAYMENT_GATEWAY');
    // the controller, with this in-memory table as its database
    const client = require('../shared/database/client');
    const saved = client.integrationProvider;
    const savedAi = client.platformAiSettings;
    client.integrationProvider = {
      ...db.integrationProvider,
      findUnique: async ({ where }) => (where.id ? rows.find((r) => r.id === where.id) || null : db.integrationProvider.findUnique({ where })),
    };
    client.platformAiSettings = db.platformAiSettings;
    try {
      const { updateProvider } = require('../SuperAdmin_Backend/src/controllers/systemController');
      const call = (body) => new Promise((resolve) => updateProvider({ params: { id: target.id }, body }, { status() { return this; }, json: (b) => resolve(b) }, (e) => resolve({ error: e.message })));
      await call({ status: 'LIVE' });
      assert.deepStrictEqual([target.status, target.statusSetManually], ['LIVE', true]);
      await withEnv(NO_KEYS, () => call({ status: 'AUTO' }));
      assert.deepStrictEqual([target.status, target.statusSetManually], ['SIMULATED', false], 'back to what the keys say');
      assert.match((await call({ status: 'BROKEN' })).error, /AUTO or one of/);
    } finally {
      client.integrationProvider = saved;
      client.platformAiSettings = savedAi;
    }
  });

  await test('the page: new channels, the Automatic choice, a fresh edit box per provider', () => {
    const page = fs.readFileSync(path.join(__dirname, '../SuperAdmin_module_forntend/src/pages/system/IntegrationsPage.jsx'), 'utf8');
    assert.ok(/AI_ASSISTANT: \{/.test(page) && /PUSH_NOTIFICATIONS: \{/.test(page));
    assert.ok(/value="AUTO"/.test(page) && /Status set by hand/.test(page));
    assert.ok(/<EditProviderModal key=\{editingProvider\?\.id/.test(page), 'the edit box starts fresh for each provider');
    const schema = fs.readFileSync(path.join(__dirname, '../prisma/schema.prisma'), 'utf8');
    assert.ok(/AI_ASSISTANT/.test(schema) && /statusSetManually Boolean\s+@default\(false\)/.test(schema));
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
