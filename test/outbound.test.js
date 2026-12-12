/**
 * The test suite never sends a real message (shared/utils/outbound.js, scripts/run-tests.mjs).
 * Before: tests read the real .env and called Fast2SMS for real, to made-up phone numbers.
 *   - with SCOMS_NO_OUTBOUND=1, an SMS is simulated even when a gateway IS configured (env key or one saved by a Super
 *     Admin in the database): the gateway's send is never called,
 *   - email (real-looking SMTP settings), WhatsApp (real-looking token), phone push and AI: never sent either,
 *   - `npm test` runs the suite through scripts/run-tests.mjs, which turns the switch on and blanks the keys.
 * Every outside call is replaced by a trap that fails the test if it is reached.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

process.env.SCOMS_NO_OUTBOUND = '1';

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

// traps: reaching any of these means a real message would have gone out
const reached = [];
global.fetch = async (url) => { reached.push(`fetch ${url}`); throw new Error('network call during tests'); };
const smsGateway = require('../shared/sms/smsGateway');
smsGateway.activeSmsGateway = async () => ({ provider: 'FAST2SMS', apiKey: 'a-real-looking-key-1234567890' });
smsGateway.sendThrough = async () => { reached.push('sms gateway'); return { ok: true }; };
// the same nodemailer copy shared/utils/notifications.js loads
const nodemailer = require(require.resolve('nodemailer', { paths: [path.join(__dirname, '../shared/utils')] }));
nodemailer.createTransport = () => { reached.push('smtp'); return { sendMail: async () => ({}) }; };

(async () => {
  const notifications = require('../shared/utils/notifications');

  await test('SMS: simulated even with a gateway configured — the gateway is never called', async () => {
    await notifications.sendSMSNotification({ to: '9000000009', message: 'Test only', institutionId: null, purpose: 'TEST', critical: true });
    assert.ok(!reached.includes('sms gateway'), reached.join(', '));
  });

  await test('email: simulated even with real-looking SMTP settings', async () => {
    Object.assign(process.env, { SMTP_HOST: 'smtp.resend.com', SMTP_USER: 'resend', SMTP_PASSWORD: 're_realLookingKey123', SMTP_FROM: 'SCOMS <noreply@real-domain.in>' });
    await notifications.sendEmailNotification({ to: 'someone@real-domain.in', subject: 'Test', text: 'Test only', institutionId: null, purpose: 'TEST' });
    assert.ok(!reached.includes('smtp'), reached.join(', '));
  });

  await test('WhatsApp: simulated even with a real-looking token', async () => {
    Object.assign(process.env, { WHATSAPP_ACCESS_TOKEN: 'EAAreal-looking-token', WHATSAPP_PHONE_NUMBER_ID: '123456789012345' });
    await notifications.sendWhatsAppNotification({ to: '919000000009', message: 'Test only', institutionId: null, purpose: 'TEST' });
    assert.ok(!reached.some((r) => r.includes('graph.facebook.com')), reached.join(', '));
  });

  await test('phone push: treated as not configured', () => {
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '{"project_id":"real"}';
    assert.strictEqual(require('../scoms-app-backend/src/modules/pushNotifications/sender').isConfigured(), false);
  });

  await test('AI: a simulated answer, never a paid call', async () => {
    process.env.OPENAI_API_KEY = 'sk-real-looking-key-1234567890';
    const r = await require('../shared/utils/aiProvider').askAi({ systemPrompt: 'x', userPrompt: 'y' });
    assert.strictEqual(r.simulated, true);
    assert.ok(!reached.some((x) => x.includes('openai')), reached.join(', '));
  });

  await test('`npm test` runs the suite with the switch on and the message keys blanked', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
    assert.strictEqual(pkg.scripts.test, 'node scripts/run-tests.mjs');
    assert.ok(/node test\/outbound\.test\.js/.test(pkg.scripts['test:all']));
    const runner = fs.readFileSync(path.join(__dirname, '../scripts/run-tests.mjs'), 'utf8');
    assert.ok(/SCOMS_NO_OUTBOUND: '1'/.test(runner) && /SMS_API_KEY: ''/.test(runner) && /run', 'test:all'/.test(runner));
  });

  assert.deepStrictEqual(reached, [], 'no outside call was made');
  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
