/**
 * One account is locked after repeated wrong passwords (shared/auth/accountLock.js), and an unknown login ID
 * and a wrong password get the same answer (no telling which IDs exist). Uses a throw-away staff login.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { hashPassword } = require('../shared/auth/password');
const { handleUnifiedLogin } = require('../shared/auth/unifiedAuth');
const { issueTempPassword } = require('../shared/auth/tempPassword');
const lock = require('../shared/auth/accountLock');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const ROLES = ['TEACHER'];
const login = (identifier, password) => new Promise((resolve) => {
  const req = { body: { identifier, password }, ip: '127.0.0.1', originalUrl: '/api/v1/staff/auth/login', get: () => 'test', headers: {} };
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
  handleUnifiedLogin(req, res, (err) => resolve({ status: err.statusCode || 500, body: { message: err.message } }), ROLES);
});
const tag = `al${Date.now()}`;
const started = new Date();

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const email = `${tag}@lock.test`;
  const user = await prisma.user.create({ data: { institutionId: inst.id, email, password: await hashPassword('Right@12345'), role: 'TEACHER' } });
  try {
    await test('an unknown login ID and a wrong password get the same answer', async () => {
      const a = await login(`nobody.${tag}@lock.test`, 'whatever1');
      const b = await login(email, 'Wrong@0000');
      assert.strictEqual(a.status, 401);
      assert.strictEqual(a.body.message, 'Invalid login ID or password.');
      assert.strictEqual(b.body.message, 'Invalid login ID or password.');
    });

    await test('a correct password resets the count', async () => {
      const ok = await login(email, 'Right@12345');
      assert.strictEqual(ok.status, 200, ok.body.message);
      assert.strictEqual((await prisma.user.findUnique({ where: { id: user.id } })).failedLogins, 0);
    });

    await test(`${lock.MAX_FAILED} wrong passwords in a row lock the account for ${lock.LOCK_MINUTES} minutes — a warning comes first; even the right password then waits`, async () => {
      let last;
      for (let i = 1; i <= lock.MAX_FAILED; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        last = await login(email, `Wrong@${i}`);
        if (i === lock.MAX_FAILED - 1) assert.match(last.body.message, /1 more wrong attempt will lock/);
      }
      assert.match(last.body.message, /locked for 15 minutes/);
      const right = await login(email, 'Right@12345');
      assert.strictEqual(right.status, 401);
      assert.match(right.body.message, /locked for 1[45] more minutes/);
      const audit = await prisma.auditLog.findFirst({ where: { action: 'ACCOUNT_LOCKED', userId: user.id, createdAt: { gte: started } } });
      assert.ok(audit, 'the lock is in the audit log');
    });

    await test('the lock ends by itself', async () => {
      await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
      assert.strictEqual((await login(email, 'Right@12345')).status, 200);
      const u = await prisma.user.findUnique({ where: { id: user.id } });
      assert.deepStrictEqual([u.failedLogins, u.lockedUntil], [0, null]);
    });

    await test('new passwords: common ones (also with symbols / look-alikes), all-digits, own email or mobile are refused', async () => {
      const { assertStrongPassword } = require('../shared/auth/passwordPolicy');
      for (const p of ['Password@123', 'P@ssw0rd!', 'Admin@1234', 'Welcome123', '12345678', 'abcdefgh', 'short1']) assert.throws(() => assertStrongPassword(p), /password/i, p);
      assert.throws(() => assertStrongPassword('Ravi.Kumar99', { email: 'ravi.kumar@x.in' }), /email/);
      assert.throws(() => assertStrongPassword('Me9876543210', { mobile: '+91 98765 43210' }), /mobile/);
      for (const p of ['Kavin2026!', 'Meena@Madurai7', 'Tq9#mLp4x']) assert.doesNotThrow(() => assertStrongPassword(p), p);
    });

    await test('an older (weaker) password hash is upgraded at the next successful login', async () => {
      const bcrypt = require('bcryptjs');
      await prisma.user.update({ where: { id: user.id }, data: { password: await bcrypt.hash('Right@12345', 10) } });
      assert.strictEqual((await login(email, 'Right@12345')).status, 200);
      await new Promise((r) => { setTimeout(r, 1500); });
      assert.strictEqual(bcrypt.getRounds((await prisma.user.findUnique({ where: { id: user.id } })).password), 12);
    });

    await test("the school's \"Send new password\" unlocks at once", async () => {
      await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: new Date(Date.now() + 10 * 60000), failedLogins: 0 } });
      await issueTempPassword(prisma, { userId: user.id, institutionId: inst.id });
      assert.strictEqual((await prisma.user.findUnique({ where: { id: user.id } })).lockedUntil, null);
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    await prisma.refreshToken.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.userSession?.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { userId: user.id } }).catch(() => {});
    await prisma.loginAttempt?.deleteMany({ where: { createdAt: { gte: started } } }).catch(() => {});
    await prisma.smsLog.deleteMany({ where: { createdAt: { gte: started } } }).catch(() => {});
    await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
  }
  console.log('Account lock after wrong passwords');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
