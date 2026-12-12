/**
 * Super Admin → SMS Administration → SMS Gateway (shared/sms/smsGateway.js + SuperAdmin smsController):
 *   - nothing saved → the server's SMS_API_KEY (Fast2SMS), as before;
 *   - saving: the chosen gateway needs its keys; an empty field keeps the saved key; keys come back masked only,
 *     are encrypted in the database (when encryption is on) and never written to the audit log;
 *   - every SMS goes through the chosen gateway (textbee: its API, the number as +91…; Fast2SMS: key in the
 *     header) and the SMS log names it; OFF → nothing sent, logged as simulated;
 *   - "Send test SMS" returns the gateway's own answer.
 * The gateways are never really called — fetch is replaced, so no SMS is sent and no credit is used.
 * Whatever SMS gateway settings existed before are put back.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { generateAccessToken } = require('../shared');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};
const PHONE = `9${String(Date.now()).slice(-9)}`;

(async () => {
  const realFetch = global.fetch;
  const app = require('../server/app');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    const r = await realFetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const sa = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' } });
  const SA = generateAccessToken({ id: sa.id, email: sa.email, role: sa.role, institutionId: null });
  const before = await prisma.platformSmsSettings.findUnique({ where: { id: 'singleton' } });
  const beforeRaw = before ? (await prisma.$queryRawUnsafe('SELECT credentials FROM "PlatformSmsSettings" WHERE id = $1', 'singleton'))[0]?.credentials : null;
  const envKey = process.env.SMS_API_KEY;
  const gw = require('../shared/sms/smsGateway');
  const { sendSMSNotification } = require('../shared/utils/notifications');

  // the gateways, faked: every outside call is recorded and answered
  const outside = [];
  let answer = { status: 200, body: { success: true } };
  global.fetch = async (url, opts = {}) => {
    if (String(url).startsWith(base)) return realFetch(url, opts);
    outside.push({ url: String(url), opts });
    return { ok: answer.status < 300, status: answer.status, json: async () => answer.body, text: async () => (typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body)) };
  };
  // this test checks what WOULD be sent to each gateway, so the "no real messages" switch (scripts/run-tests.mjs) is
  // lifted here only — safe, because fetch above is already the fake: nothing leaves this computer
  const noOutbound = process.env.SCOMS_NO_OUTBOUND;
  delete process.env.SCOMS_NO_OUTBOUND;

  try {
    await prisma.platformSmsSettings.deleteMany({});
    gw.forgetSmsSettings();

    await test('nothing saved → the server\'s SMS_API_KEY (Fast2SMS), as before', async () => {
      process.env.SMS_API_KEY = 'server-key-1234567890';
      const r = await call('GET', '/api/v1/super-admin/sms/gateway', SA);
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(r.body.data.provider, null);
      assert.deepStrictEqual([r.body.data.active.provider, r.body.data.active.source], ['FAST2SMS', 'SERVER']);
      assert.deepStrictEqual(r.body.data.gateways.map((g) => g.key), ['FAST2SMS', 'GUPSHUP', 'TEXTBEE']);
    });

    await test('saving: the chosen gateway needs its key; keys come back masked; empty keeps the saved one', async () => {
      let r = await call('PUT', '/api/v1/super-admin/sms/gateway', SA, { provider: 'TEXTBEE', keys: {} });
      assert.strictEqual(r.status, 400);
      assert.match(r.body.message, /textbee.*API key/);
      r = await call('PUT', '/api/v1/super-admin/sms/gateway', SA, { provider: 'TEXTBEE', keys: { TEXTBEE: { apiKey: 'tb-secret-key-ABCD', deviceId: 'dev-42' } } });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      const tb = r.body.data.gateways.find((g) => g.key === 'TEXTBEE');
      assert.strictEqual(tb.fields[0].shown, '••••ABCD');
      assert.strictEqual(tb.fields[1].shown, 'dev-42'); // the device id is not secret
      assert.ok(!JSON.stringify(r.body).includes('tb-secret-key'), 'the key never goes back to the browser');
      assert.deepStrictEqual([r.body.data.active.provider, r.body.data.active.source], ['TEXTBEE', 'PAGE']);
      // switching to Fast2SMS and back keeps textbee's key
      r = await call('PUT', '/api/v1/super-admin/sms/gateway', SA, { provider: 'FAST2SMS', keys: { FAST2SMS: { apiKey: 'f2s-key-WXYZ' }, TEXTBEE: { apiKey: '' } } });
      assert.strictEqual(r.status, 200);
      r = await call('PUT', '/api/v1/super-admin/sms/gateway', SA, { provider: 'TEXTBEE', keys: {} });
      assert.strictEqual(r.status, 200, 'textbee\'s saved key is still there');
      // stored encrypted when encryption is on; never in the audit log
      const raw = (await prisma.$queryRawUnsafe('SELECT credentials FROM "PlatformSmsSettings" WHERE id = $1', 'singleton'))[0].credentials;
      if (require('../shared/security/fieldEncryption').isEnabled()) assert.match(raw, /^enc:v1:/);
      const audit = await prisma.auditLog.findMany({ where: { action: 'SMS_GATEWAY_SETTINGS' }, orderBy: { createdAt: 'desc' }, take: 3 });
      assert.ok(audit.length >= 3 && audit.every((a) => !/tb-secret|f2s-key/.test(`${a.newValues}${a.oldValues}`)));
      assert.match(audit.find((a) => /FAST2SMS\.apiKey/.test(a.newValues)).newValues, /keysChanged/);
    });

    await test('every SMS goes through textbee when it is chosen — its API, +91 number, the log names it', async () => {
      outside.length = 0;
      answer = { status: 200, body: { data: { success: true } } };
      const ok = await sendSMSNotification({ to: PHONE, message: 'hello from the gateway test', purpose: 'TEST', critical: true });
      assert.strictEqual(ok, true);
      assert.strictEqual(outside.length, 1);
      assert.strictEqual(outside[0].url, 'https://api.textbee.dev/api/v1/gateway/send-sms');
      assert.strictEqual(outside[0].opts.headers['x-api-key'], 'tb-secret-key-ABCD');
      assert.deepStrictEqual(JSON.parse(outside[0].opts.body), { recipients: [`+91${PHONE}`], message: 'hello from the gateway test', deviceId: 'dev-42' });
      const log = await prisma.smsLog.findFirst({ where: { recipientPhone: PHONE }, orderBy: { createdAt: 'desc' } });
      assert.deepStrictEqual([log.provider, log.status], ['textbee (own Android phone)', 'SENT']);
    });

    await test('Fast2SMS: the key goes in the header, never in the address; its error is logged as FAILED', async () => {
      await call('PUT', '/api/v1/super-admin/sms/gateway', SA, { provider: 'FAST2SMS', keys: {} });
      outside.length = 0;
      answer = { status: 400, body: { return: false, status_code: 999, message: 'You need to complete one transaction of 100 INR or more before using API route.' } };
      const ok = await sendSMSNotification({ to: PHONE, message: 'hello', purpose: 'TEST', critical: true });
      assert.strictEqual(ok, false);
      assert.ok(outside[0].url.startsWith('https://www.fast2sms.com/dev/bulkV2') && !outside[0].url.includes('f2s-key'));
      assert.strictEqual(outside[0].opts.headers.authorization, 'f2s-key-WXYZ');
      const log = await prisma.smsLog.findFirst({ where: { recipientPhone: PHONE }, orderBy: { createdAt: 'desc' } });
      assert.deepStrictEqual([log.provider, log.status], ['Fast2SMS', 'FAILED']);
    });

    await test('"Send test SMS" returns the gateway\'s own answer', async () => {
      const r = await call('POST', '/api/v1/super-admin/sms/gateway/test', SA, { phone: PHONE });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.body.data.sent, false);
      assert.match(r.body.message, /Fast2SMS did not send it: You need to complete one transaction of 100 INR/);
      answer = { status: 200, body: { return: true } };
      const ok = await call('POST', '/api/v1/super-admin/sms/gateway/test', SA, { phone: PHONE });
      assert.deepStrictEqual([ok.body.data.sent, ok.body.message], [true, 'Test SMS sent through Fast2SMS']);
    });

    await test('Gupshup: POST over HTTPS, password in the body (never the address), 91 + number, Unicode for Tamil', async () => {
      let r = await call('PUT', '/api/v1/super-admin/sms/gateway', SA, { provider: 'GUPSHUP', keys: { GUPSHUP: { userId: '2000123456' } } });
      assert.strictEqual(r.status, 400);
      assert.match(r.body.message, /Gupshup: enter the Password/);
      r = await call('PUT', '/api/v1/super-admin/sms/gateway', SA, { provider: 'GUPSHUP', keys: { GUPSHUP: { userId: '2000123456', password: 'gs-pass-9876', mask: 'SCOMSE', entityId: '1101000000000012345' } } });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      const g = r.body.data.gateways.find((x) => x.key === 'GUPSHUP');
      assert.deepStrictEqual(g.fields.map((f) => f.shown), ['2000123456', '••••9876', 'SCOMSE', '1101000000000012345']);
      assert.ok(!JSON.stringify(r.body).includes('gs-pass'));

      outside.length = 0;
      answer = { status: 200, body: `success | 91${PHONE} | 728014710863298817` };
      assert.strictEqual(await sendSMSNotification({ to: PHONE, message: 'வணக்கம்', purpose: 'TEST', critical: true }), true);
      const call0 = outside[0];
      assert.strictEqual(call0.url, 'https://enterprise.smsgupshup.com/GatewayAPI/rest');
      assert.strictEqual(call0.opts.method, 'POST');
      const body = Object.fromEntries(new URLSearchParams(call0.opts.body));
      assert.deepStrictEqual(
        [body.method, body.send_to, body.msg, body.msg_type, body.userid, body.password, body.auth_scheme, body.v, body.format, body.mask, body.principalEntityId],
        ['sendMessage', `91${PHONE}`, 'வணக்கம்', 'Unicode_Text', '2000123456', 'gs-pass-9876', 'plain', '1.1', 'text', 'SCOMSE', '1101000000000012345'],
      );
      let log = await prisma.smsLog.findFirst({ where: { recipientPhone: PHONE }, orderBy: { createdAt: 'desc' } });
      assert.deepStrictEqual([log.provider, log.status], ['Gupshup', 'SENT']);

      // English → TEXT; Gupshup's own error comes back on the test button
      answer = { status: 200, body: 'error | 105 | Authentication failed' };
      const t = await call('POST', '/api/v1/super-admin/sms/gateway/test', SA, { phone: PHONE });
      assert.strictEqual(t.body.data.sent, false);
      assert.strictEqual(t.body.message, 'Gupshup did not send it: Authentication failed (code 105)');
      assert.strictEqual(Object.fromEntries(new URLSearchParams(outside[outside.length - 1].opts.body)).msg_type, 'TEXT');
    });

    await test('OFF → nothing is sent; logged as simulated; the test button says it is off', async () => {
      const r = await call('PUT', '/api/v1/super-admin/sms/gateway', SA, { provider: 'OFF' });
      assert.strictEqual(r.status, 200);
      outside.length = 0;
      assert.strictEqual(await sendSMSNotification({ to: PHONE, message: 'hello', purpose: 'TEST', critical: true }), true);
      assert.strictEqual(outside.length, 0);
      const log = await prisma.smsLog.findFirst({ where: { recipientPhone: PHONE }, orderBy: { createdAt: 'desc' } });
      assert.deepStrictEqual([log.provider, log.status], ['Gateway off (Super Admin)', 'SIMULATED']);
      const t = await call('POST', '/api/v1/super-admin/sms/gateway/test', SA, { phone: PHONE });
      assert.strictEqual(t.status, 400);
      assert.match(t.body.message, /off/);
    });
  } finally {
    global.fetch = realFetch;
    if (noOutbound !== undefined) process.env.SCOMS_NO_OUTBOUND = noOutbound;
    if (envKey === undefined) delete process.env.SMS_API_KEY; else process.env.SMS_API_KEY = envKey;
    // put back whatever was there before (its stored value as it was, encrypted or not)
    await prisma.platformSmsSettings.deleteMany({});
    if (before) {
      await prisma.$executeRawUnsafe('INSERT INTO "PlatformSmsSettings" (id, provider, credentials, "updatedBy", "updatedAt") VALUES ($1, $2, $3, $4, $5)', 'singleton', before.provider, beforeRaw, before.updatedBy, before.updatedAt);
    }
    gw.forgetSmsSettings();
    await prisma.smsLog.deleteMany({ where: { recipientPhone: PHONE } });
    await prisma.auditLog.deleteMany({ where: { action: 'SMS_GATEWAY_SETTINGS', userId: sa.id, createdAt: { gte: new Date(Date.now() - 10 * 60_000) } } });
    server.close();
    await prisma.$disconnect();
    console.log(`smsGateway\n${results.join('\n')}`);
    process.exit(failures ? 1 : 0);
  }
})();
