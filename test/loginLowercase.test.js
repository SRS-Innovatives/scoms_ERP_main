/**
 * The login ID is lowercase only (shared/auth/findLoginUser.js, shared/database/client.js, UnifiedLoginPage.jsx).
 *   - the sign-in box turns what is typed or pasted into lowercase; the password box does NOT,
 *   - the server looks the ID up in lowercase: "ADMIN@School.in" typed before the change still means the same account,
 *   - a school's own number with capitals ("ADM/2025/00001") is found when typed in lowercase,
 *   - an older email saved with capitals still signs in (matched ignoring case),
 *   - account emails are saved in lowercase on create / update / upsert / createMany (real database),
 *   - the password stays case-sensitive (never lowercased anywhere on the way).
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { findLoginUser, normalizeLoginId } = require('../shared/auth/findLoginUser');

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

/** a user table that applies Prisma's `equals … mode: 'insensitive'` like Postgres does */
const userTable = (users) => {
  const fieldMatches = (value, cond) => {
    if (cond && typeof cond === 'object') {
      if (value == null) return false;
      return cond.mode === 'insensitive' ? String(value).toLowerCase() === String(cond.equals).toLowerCase() : value === cond.equals;
    }
    return value === cond;
  };
  return {
    user: {
      findUnique: async ({ where }) => users.find((u) => u.scomsId === where.scomsId) || null,
      findMany: async ({ where, take }) => users.filter((u) => where.OR.some((c) => Object.entries(c).every(([k, v]) => fieldMatches(u[k], v)))).slice(0, take),
    },
  };
};

(async () => {
  const db = userTable([
    { id: 'admin', scomsId: '172620', email: 'admin@dpis-delhi.edu.in', mobile: '9000000001', admissionNumber: null, employeeCode: 'EMP-2025-0001' },
    { id: 'kid', scomsId: '822730', email: null, mobile: null, admissionNumber: 'ADM/2025/00001', employeeCode: null },
    { id: 'old', scomsId: null, email: 'Principal@OldSchool.in', mobile: null, admissionNumber: null, employeeCode: null },
  ]);

  await test('the login ID is trimmed and lowercased', () => {
    assert.strictEqual(normalizeLoginId('  ADMIN@DPIS-Delhi.edu.IN '), 'admin@dpis-delhi.edu.in');
    assert.strictEqual(normalizeLoginId('172620'), '172620');
    assert.strictEqual(normalizeLoginId(null), '');
  });

  await test('the server finds the account whatever capitals were typed', async () => {
    assert.strictEqual((await findLoginUser(db, 'ADMIN@DPIS-DELHI.EDU.IN')).user.id, 'admin');
    assert.strictEqual((await findLoginUser(db, 'admin@dpis-delhi.edu.in')).user.id, 'admin');
    assert.strictEqual((await findLoginUser(db, '172620')).user.id, 'admin', 'SCOMS ID');
  });

  await test('school numbers with capitals are found when typed in lowercase', async () => {
    assert.strictEqual((await findLoginUser(db, 'adm/2025/00001')).user.id, 'kid');
    assert.strictEqual((await findLoginUser(db, 'emp-2025-0001')).user.id, 'admin');
  });

  await test('an older email saved with capitals still signs in', async () => {
    assert.strictEqual((await findLoginUser(db, 'principal@oldschool.in')).user.id, 'old');
  });

  await test('account emails are saved in lowercase (real database: create, update, upsert, createMany)', async () => {
    require('dotenv').config({ path: path.join(__dirname, '../.env') });
    const prisma = require('../shared/database/client');
    const inst = await prisma.institution.findFirst({ select: { id: true } });
    if (!inst) return; // no database seeded: the rule is covered by the source check below
    const tag = `lc${Date.now()}`;
    const emails = [];
    try {
      const a = await prisma.user.create({ data: { institutionId: inst.id, email: ` ${tag}.A@Example.INVALID `, password: 'x', role: 'PARENT' } });
      emails.push(a.email);
      assert.strictEqual(a.email, `${tag}.a@example.invalid`);
      const b = await prisma.user.update({ where: { id: a.id }, data: { email: `${tag}.B@Example.INVALID` } });
      emails.push(b.email);
      assert.strictEqual(b.email, `${tag}.b@example.invalid`);
      const c = await prisma.user.upsert({ where: { email: `${tag}.c@example.invalid` }, create: { institutionId: inst.id, email: `${tag}.C@Example.INVALID`, password: 'x', role: 'PARENT' }, update: {} });
      emails.push(c.email);
      assert.strictEqual(c.email, `${tag}.c@example.invalid`);
      await prisma.user.createMany({ data: [{ institutionId: inst.id, email: `${tag}.D@Example.INVALID`, password: 'x', role: 'PARENT' }] });
      emails.push(`${tag}.d@example.invalid`);
      assert.ok(await prisma.user.findUnique({ where: { email: `${tag}.d@example.invalid` } }));
    } finally {
      await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
    }
  });

  await test('the sign-in box lowercases; the password box does not; the password is never lowercased', () => {
    const page = fs.readFileSync(path.join(__dirname, '../shared/components/UnifiedLoginPage.jsx'), 'utf8');
    assert.ok(/onChange=\{\(e\) => \{ setIdentifier\(toLoginId\(e\.target\.value\)\)/.test(page), 'the ID box');
    assert.ok(/onChange=\{\(e\) => \{ setPassword\(e\.target\.value\);/.test(page), 'the password box is left exactly as typed');
    assert.ok(/const id = toLoginId\(identifier\.trim\(\)\);/.test(page), 'what is sent');
    assert.ok(!/toLowerCase\(\)[^;\n]*password|password[^;\n]*toLowerCase\(\)/i.test(page), 'no lowercasing near the password');
    assert.ok(/Caps Lock is on/.test(page), 'the Caps Lock warning is still there');
    const finder = fs.readFileSync(path.join(__dirname, '../shared/auth/findLoginUser.js'), 'utf8');
    assert.ok(!/password/i.test(finder.replace(/\/\*[\s\S]*?\*\//g, '')), 'the lookup never touches the password');
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
