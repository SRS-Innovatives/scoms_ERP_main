/**
 * One sign-in page for everyone (shared/components/UnifiedLoginPage.jsx): POST /api/v1/auth/portal checks the ID and
 * password like a login and answers which portal the account belongs to — on every backend.
 *   - each kind of account → its own portal;
 *   - an unknown ID and a wrong password get the same answer (nobody learns which IDs exist);
 *   - a wrong password counts towards the account lock, and a locked account is refused even with the right one;
 *   - no session is created by this step.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { hashPassword } = require('../shared/auth/password');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const TAG = `sl${Date.now()}`;

(async () => {
  const servers = [];
  const listen = (app) => new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => { servers.push(s); resolve(`http://127.0.0.1:${s.address().port}`); }); });
  const combined = await listen(require('../server/app'));
  const ask = async (base, identifier, password) => {
    const r = await fetch(`${base}/api/v1/auth/portal`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier, password }) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const pw = 'Single@Login2026';
  const mk = (role, extra = {}) => prisma.user.create({ data: { email: `${TAG}.${role.toLowerCase()}@login.test.invalid`, password: null, role, status: 'ACTIVE', ...extra } });
  const hash = await hashPassword(pw);
  const made = [];
  try {
    const accounts = {
      SUPER_ADMIN: await mk('SUPER_ADMIN', { password: hash }),
      INSTITUTE_ADMIN: await mk('INSTITUTE_ADMIN', { password: hash, institutionId: inst.id }),
      TEACHER: await mk('TEACHER', { password: hash, institutionId: inst.id }),
      ACCOUNTANT: await mk('ACCOUNTANT', { password: hash, institutionId: inst.id }),
      PARENT: await mk('PARENT', { password: hash, institutionId: inst.id }),
      STUDENT: await mk('STUDENT', { password: hash, institutionId: inst.id }),
    };
    made.push(...Object.values(accounts).map((u) => u.id));
    const sessionsBefore = await prisma.refreshToken.count({ where: { userId: { in: made } } });

    await test('each kind of account is sent to its own portal', async () => {
      const want = { SUPER_ADMIN: 'SUPER_ADMIN', INSTITUTE_ADMIN: 'INSTITUTE_ADMIN', TEACHER: 'STAFF', ACCOUNTANT: 'STAFF', PARENT: 'STUDENT', STUDENT: 'STUDENT' };
      for (const [role, portal] of Object.entries(want)) {
        // eslint-disable-next-line no-await-in-loop
        const r = await ask(combined, accounts[role].email, pw);
        assert.strictEqual(r.status, 200, `${role}: ${JSON.stringify(r.body)}`);
        assert.strictEqual(r.body.data.portal, portal, role);
        assert.deepStrictEqual(Object.keys(r.body.data), ['portal'], 'nothing but the portal is told');
      }
    });

    await test('this step creates no session', async () => {
      assert.strictEqual(await prisma.refreshToken.count({ where: { userId: { in: made } } }), sessionsBefore);
    });

    await test('an unknown ID and a wrong password get the same answer', async () => {
      const a = await ask(combined, `nobody.${TAG}@login.test.invalid`, pw);
      const b = await ask(combined, accounts.TEACHER.email, 'Wrong@Pass1');
      assert.strictEqual(a.status, 401);
      assert.strictEqual(b.status, 401);
      assert.strictEqual(a.body.message, 'Invalid login ID or password.');
      assert.ok(b.body.message.startsWith('Invalid login ID or password.'), b.body.message);
      assert.ok(!/STAFF|TEACHER|portal/i.test(`${a.body.message}${b.body.message}`), 'no hint of the role');
    });

    await test('a wrong password counts towards the lock; a locked account is refused even with the right password', async () => {
      const u = await prisma.user.findUnique({ where: { id: accounts.TEACHER.id }, select: { failedLogins: true } });
      assert.strictEqual(u.failedLogins, 1, 'the wrong password above was counted');
      await prisma.user.update({ where: { id: accounts.TEACHER.id }, data: { lockedUntil: new Date(Date.now() + 10 * 60 * 1000) } });
      const r = await ask(combined, accounts.TEACHER.email, pw);
      assert.strictEqual(r.status, 401);
      assert.match(r.body.message, /locked/);
    });

    await test('the step has its own limit of 10 tries per 15 minutes per address', async () => {
      const { portalLookupLimiter } = require('../shared/middleware/rateLimiter');
      let r;
      for (let i = 0; i < 12; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        r = await ask(combined, `nobody.${TAG}@login.test.invalid`, 'x');
        if (r.status === 429) break;
      }
      assert.strictEqual(r.status, 429, 'blocked after 10');
      ['127.0.0.1', '::ffff:127.0.0.1', '::1'].forEach((k) => portalLookupLimiter.resetKey(k));
    });

    await test('every backend answers it (the single page can be opened on any portal\'s site)', async () => {
      for (const dir of ['SuperAdmin_Backend', 'IntituteAdmin_Backend', 'Staff_backend', 'Student_Backend']) {
        // eslint-disable-next-line no-await-in-loop
        const base = await listen(require(`../${dir}/src/app`));
        // eslint-disable-next-line no-await-in-loop
        const r = await ask(base, accounts.SUPER_ADMIN.email, pw);
        assert.strictEqual(r.status, 200, `${dir}: ${r.status}`);
        assert.strictEqual(r.body.data.portal, 'SUPER_ADMIN', dir);
      }
    });
  } finally {
    await prisma.auditLog.deleteMany({ where: { userId: { in: made } } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: made } } });
    await prisma.user.deleteMany({ where: { id: { in: made } } });
    servers.forEach((s) => s.close());
  }

  console.log('One sign-in page for everyone (/api/v1/auth/portal)');
  console.log(results.join('\n'));
  console.log(failures ? `${failures} failed` : 'all passed');
  await prisma.$disconnect();
  process.exit(failures ? 1 : 0);
})().catch(async (err) => { console.error(err); await prisma.$disconnect(); process.exit(1); });
