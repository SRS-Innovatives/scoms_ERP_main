/**
 * Server-error alerts (shared/monitoring/alerts.js) and the strict /health check.
 * Covers: what is sent and what is NOT (no query string, email, token, database URL), the
 * once-per-problem cooldown with a repeat count, the hourly cap, "alerts never break a
 * request", which errors alert (500 / 503 yes, 4xx no), and /health?strict=1.
 * No database, no network: the web request is faked.
 */
const assert = require('assert');

process.env.NODE_ENV = 'test';
['ALERT_WEBHOOK_URL', 'ALERT_EMAIL_TO', 'ALERT_COOLDOWN_MINUTES', 'ALERT_MAX_PER_HOUR', 'ALERT_PERSIST', 'RENDER_SERVICE_NAME', 'ALERT_SERVICE_NAME', 'HEALTH_SLOW_MS']
  .forEach((k) => delete process.env[k]);

const alerts = require('../shared/monitoring/alerts');
const errorHandler = require('../shared/middleware/errorHandler');
const { sendHealth } = require('../shared/utils/health');
const prisma = require('../shared/database/client');
const { ValidationError } = require('../shared/errors/customErrors');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  alerts._resetForTests();
  calls = [];
  fetchBehaviour = 'ok';
  delete process.env.ALERT_WEBHOOK_URL;
  delete process.env.ALERT_EMAIL_TO;
  delete process.env.ALERT_COOLDOWN_MINUTES;
  delete process.env.ALERT_MAX_PER_HOUR;
  process.env.ALERT_SERVICE_NAME = 'scoms-erp-main-2';
  try {
    await fn();
    results.push(`  ok   ${name}`);
  } catch (err) {
    failures += 1;
    results.push(`  FAIL ${name}\n       ${err.message}`);
  }
};

// --- fakes ----------------------------------------------------------------------------
let calls = [];
let fetchBehaviour = 'ok';
global.fetch = async (url, opts) => {
  calls.push({ url, body: JSON.parse(opts.body) });
  if (fetchBehaviour === 'reject') throw new Error('network down');
  return { ok: fetchBehaviour === 'ok', status: fetchBehaviour === 'ok' ? 200 : 500 };
};
const req = (over = {}) => ({
  method: 'POST',
  baseUrl: '/api/v1/admin',
  route: { path: '/students/:id/documents' },
  originalUrl: '/api/v1/admin/students/3f2a6c1e-9b1d-4c7e-8a55-0123456789ab/documents?token=SECRET123&email=a@b.com',
  institutionId: '89e3ce5b-a378-4e1c-9c84-a73156d4f402',
  ip: '10.0.0.1',
  ...over,
});
const boom = (msg = 'Something broke') => { const e = new Error(msg); e.name = 'TypeError'; return e; };
const res = () => {
  const r = { statusCode: null, body: null };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
};

(async () => {
  await test('scrub removes emails, tokens, database URLs and long numbers', () => {
    const out = alerts.scrub('user a.b@school.edu used eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abc123def on postgresql://u:pw@host:5432/db phone 9841001507 Bearer abc.def.ghi');
    assert.ok(!/@school|eyJ|postgresql:|9841001507|abc\.def/.test(out), out);
    assert.ok(out.includes('[email]') && out.includes('[token]') && out.includes('[database-url]') && out.includes('[number]'), out);
  });

  await test('the database host name never leaves the server, and the 503 alert names its problem code', async () => {
    assert.ok(!/supabase\.com/.test(alerts.scrub("Can't reach database server at `aws-0-ap.pooler.supabase.com:6543`")));
    calls = [];
    process.env.ALERT_WEBHOOK_URL = 'https://hooks.example.test/abc';
    const dbErr = new Error("Can't reach database server at `aws-0-ap.pooler.supabase.com:6543`"); dbErr.name = 'PrismaClientInitializationError';
    errorHandler(dbErr, req(), res(), () => {});
    await new Promise((r) => setImmediate(r));
    assert.ok(calls[0].body.text.includes('→ 503 · DATABASE_UNAVAILABLE'), calls[0].body.text);
    assert.ok(!/supabase/.test(calls[0].body.text), calls[0].body.text);
  });

  await test('a Prisma-style message keeps only what failed and why — not the data being saved', () => {
    const msg = '\nInvalid `prisma.user.create()` invocation:\n\n  {\n    data: {\n      email: "kid@school.edu",\n      password: "$2a$10$hashhashhash"\n    }\n  }\n\nUnique constraint failed on the fields: (`email`)';
    const out = alerts.summarize(new Error(msg));
    assert.ok(out.includes('prisma.user.create()') && out.includes('Unique constraint failed'), out);
    assert.ok(!/kid@|2a\$10|hashhash/.test(out), out);
  });

  await test('normalizePath groups repeats: ids and the query string disappear', () => {
    assert.strictEqual(alerts.normalizePath('/api/v1/admin/students/3f2a6c1e-9b1d-4c7e-8a55-0123456789ab/documents?x=1'), '/api/v1/admin/students/:id/documents');
    assert.strictEqual(alerts.normalizePath('/fees/receipts/1234/print'), '/fees/receipts/:id/print');
  });

  await test('with no channel configured nothing is sent', async () => {
    const r = alerts.reportServerError(boom(), req());
    await r.delivery;
    assert.strictEqual(r.status, 'off');
    assert.strictEqual(calls.length, 0);
  });

  await test('a webhook gets one alert naming service, route and error — and no private data', async () => {
    calls = [];
    process.env.ALERT_WEBHOOK_URL = 'https://hooks.example.test/abc';
    const r = alerts.reportServerError(boom('Transaction already closed: the timeout was 5000 ms'), req(), { status: 500 });
    await r.delivery;
    assert.strictEqual(r.status, 'sent');
    assert.strictEqual(calls.length, 1);
    const { text, content } = calls[0].body;
    assert.strictEqual(text, content, 'same text for Slack-style and Discord-style webhooks');
    assert.ok(text.includes('scoms-erp-main-2'), text);
    assert.ok(text.includes('POST /api/v1/admin/students/:id/documents → 500'), text);
    assert.ok(text.includes('Transaction already closed'), text);
    assert.ok(text.includes('institution 89e3ce5b'), text);
    assert.ok(!/SECRET123|a@b\.com|3f2a6c1e|token=/.test(text), `private data leaked:\n${text}`);
  });

  await test('the same problem alerts once per cooldown; repeats are counted for the next alert', async () => {
    calls = [];
    process.env.ALERT_WEBHOOK_URL = 'https://hooks.example.test/abc';
    const realNow = Date.now;
    let t = realNow();
    Date.now = () => t;
    try {
      const err = boom('same failure');
      assert.strictEqual(alerts.reportServerError(err, req()).status, 'sent');
      assert.strictEqual(alerts.reportServerError(err, req()).status, 'suppressed');
      assert.strictEqual(alerts.reportServerError(err, req({ originalUrl: '/api/v1/admin/students/999/documents' })).status, 'suppressed', 'a different id is still the same problem');
      assert.strictEqual(calls.length, 1);
      t += 16 * 60 * 1000; // past the 15-minute cooldown
      const again = alerts.reportServerError(err, req());
      await again.delivery;
      assert.strictEqual(again.status, 'sent');
      assert.strictEqual(calls.length, 2);
      assert.ok(calls[1].body.text.includes('2 more since the last alert'), calls[1].body.text);
    } finally {
      Date.now = realNow;
    }
  });

  await test('a different problem is not held back by another one\'s cooldown', async () => {
    calls = [];
    process.env.ALERT_WEBHOOK_URL = 'https://hooks.example.test/abc';
    assert.strictEqual(alerts.reportServerError(boom('first'), req()).status, 'sent');
    assert.strictEqual(alerts.reportServerError(boom('other'), req({ route: { path: '/fees' }, originalUrl: '/api/v1/admin/fees' })).status, 'sent');
    assert.strictEqual(calls.length, 2);
  });

  await test('at most ALERT_MAX_PER_HOUR alerts, however many different errors', async () => {
    calls = [];
    process.env.ALERT_WEBHOOK_URL = 'https://hooks.example.test/abc';
    process.env.ALERT_MAX_PER_HOUR = '2';
    const statuses = [1, 2, 3, 4].map((i) => alerts.reportServerError(boom(`e${i}`), req({ route: { path: `/r${i}` }, originalUrl: `/r${i}` })).status);
    assert.deepStrictEqual(statuses, ['sent', 'sent', 'capped', 'capped']);
    assert.strictEqual(calls.length, 2);
  });

  await test('a dead webhook never breaks anything', async () => {
    process.env.ALERT_WEBHOOK_URL = 'https://hooks.example.test/abc';
    fetchBehaviour = 'reject';
    try {
      const r = alerts.reportServerError(boom('x'), req());
      await r.delivery; // resolves, does not throw
      assert.strictEqual(r.status, 'sent');
      fetchBehaviour = 'http500';
      const r2 = alerts.reportServerError(boom('y'), req({ route: { path: '/other' }, originalUrl: '/other' }));
      await r2.delivery;
    } finally {
      fetchBehaviour = 'ok';
    }
  });

  await test('email alerts are skipped quietly while SMTP is not set up', async () => {
    process.env.ALERT_EMAIL_TO = 'owner@school.test';
    const r = alerts.reportServerError(boom('mail'), req());
    await r.delivery;
    assert.strictEqual(calls.filter((c) => /mail/.test(JSON.stringify(c))).length, 0);
  });

  await test('the error handler alerts for 500 and 503 but never for bad input (4xx)', async () => {
    calls = [];
    process.env.ALERT_WEBHOOK_URL = 'https://hooks.example.test/abc';
    const r500 = res();
    errorHandler(boom('unexpected bug'), req(), r500, () => {});
    assert.strictEqual(r500.statusCode, 500);
    assert.strictEqual(r500.body.message, 'unexpected bug', 'outside production the real message is returned (production says "Internal server error")');
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].body.text.includes('→ 500'));

    const dbErr = new Error("Can't reach database server"); dbErr.name = 'PrismaClientInitializationError';
    const r503 = res();
    errorHandler(dbErr, req({ route: { path: '/fees' }, originalUrl: '/api/v1/admin/fees' }), r503, () => {});
    assert.strictEqual(r503.statusCode, 503);
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(calls.length, 2);
    assert.ok(calls[1].body.text.includes('→ 503'));

    const r400 = res();
    errorHandler(new ValidationError('name is required'), req(), r400, () => {});
    assert.strictEqual(r400.statusCode, 400);
    const p2002 = Object.assign(new Error('dup'), { code: 'P2002', meta: { target: ['email'] } });
    const r409 = res();
    errorHandler(p2002, req(), r409, () => {});
    assert.strictEqual(r409.statusCode, 409);
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(calls.length, 2, 'bad input must not alert');
  });

  await test('a transaction time-out (P2028) — the production incident — now alerts', async () => {
    calls = [];
    process.env.ALERT_WEBHOOK_URL = 'https://hooks.example.test/abc';
    const e = Object.assign(new Error('Invalid `prisma.auditLog.create()` invocation:\n\n\nTransaction API error: Transaction already closed: ... 5175 ms passed'), { code: 'P2028', name: 'PrismaClientKnownRequestError' });
    const r = res();
    errorHandler(e, req(), r, () => {});
    assert.strictEqual(r.statusCode, 500);
    await new Promise((x) => setImmediate(x));
    assert.strictEqual(calls.length, 1);
    assert.ok(calls[0].body.text.includes('P2028') && calls[0].body.text.includes('Transaction already closed'), calls[0].body.text);
  });

  await test('/health always answers 200; /health?strict=1 answers 503 when the database is down', async () => {
    const original = prisma.$queryRaw;
    try {
      prisma.$queryRaw = async () => { throw new Error('db down'); };
      const lenient = res();
      await sendHealth({ query: {} }, lenient, 'Test API');
      assert.strictEqual(lenient.statusCode, 200);
      assert.strictEqual(lenient.body.status, 'DEGRADED');
      const strict = res();
      await sendHealth({ query: { strict: '1' } }, strict, 'Test API');
      assert.strictEqual(strict.statusCode, 503);
      assert.strictEqual(strict.body.database.status, 'DOWN');

      prisma.$queryRaw = async () => [{ '?column?': 1 }];
      const ok = res();
      await sendHealth({ query: { strict: '1' } }, ok, 'Test API');
      assert.strictEqual(ok.statusCode, 200);
      assert.strictEqual(ok.body.status, 'OK');
      assert.strictEqual(ok.body.slow, false);
    } finally {
      prisma.$queryRaw = original;
    }
  });

  console.log('Error alerts & strict health check');
  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failing`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
