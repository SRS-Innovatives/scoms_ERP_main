/**
 * SCOMS ID (shared/identity/scomsId.js, shared/auth/findLoginUser.js) — the 6-digit platform ID for students and
 * staff, unique across every school, never changed, for SCOMS sign-in and screens (not printed ID cards).
 *   - format: 100000–999999 (never a leading 0); parents and platform admins get none,
 *   - every new student / staff account gets one as it is saved (create, createMany, upsert); one given is kept,
 *   - numbers already used are never handed out; a batch never repeats a number,
 *   - existing accounts are filled in; an ID is never replaced,
 *   - sign-in: by SCOMS ID; by email / mobile; a school number used in two schools signs nobody in (asks for the
 *     SCOMS ID) instead of picking the first account,
 *   - login details carry the SCOMS ID; the 80 % warning,
 *   - wiring: database client rule, start-up job, login labels, screens — and NOT on printed ID cards.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const sid = require('../shared/identity/scomsId');
const { findLoginUser } = require('../shared/auth/findLoginUser');
const { loginIdOf } = require('../shared/auth/tempPassword');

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
const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');

/** a tiny user table: findMany (scomsId in / null+role filter / OR identifiers), findUnique, updateMany, count */
const userTable = (users = []) => {
  const match = (u, where = {}) => {
    if (where.scomsId?.in && !where.scomsId.in.includes(u.scomsId)) return false;
    if (where.scomsId === null && u.scomsId) return false;
    if (where.scomsId?.not === null && !u.scomsId) return false;
    if (where.role?.notIn && where.role.notIn.includes(u.role)) return false;
    if (where.id && u.id !== where.id) return false;
    // { equals, mode: 'insensitive' } compares ignoring case, as Postgres does
    const eq = (val, cond) => (cond && typeof cond === 'object'
      ? val != null && (cond.mode === 'insensitive' ? String(val).toLowerCase() === String(cond.equals).toLowerCase() : val === cond.equals)
      : val === cond);
    if (where.OR && !where.OR.some((c) => Object.entries(c).every(([k, v]) => eq(u[k], v)))) return false;
    return true;
  };
  return {
    _users: users,
    user: {
      findMany: async ({ where, take } = {}) => users.filter((u) => match(u, where)).slice(0, take ?? Infinity),
      findUnique: async ({ where }) => users.find((u) => u.scomsId === where.scomsId) || null,
      updateMany: async ({ where, data }) => {
        const hit = users.filter((u) => match(u, where));
        hit.forEach((u) => Object.assign(u, data));
        return { count: hit.length };
      },
      count: async ({ where } = {}) => users.filter((u) => match(u, where)).length,
    },
  };
};

(async () => {
  await test('format: 6 digits, never a leading 0; who gets one', () => {
    for (let i = 0; i < 2000; i += 1) assert.ok(sid.isScomsId(sid.randomScomsId()));
    assert.ok(sid.isScomsId('482917') && sid.isScomsId(' 100000 '));
    for (const bad of ['012345', '99999', '1000000', '48291a', '', null, 'ADM/1']) assert.ok(!sid.isScomsId(bad), String(bad));
    for (const r of ['STUDENT', 'TEACHER', 'INSTITUTE_ADMIN', 'ACCOUNTANT', 'LIBRARIAN', undefined]) assert.ok(sid.needsScomsId(r), String(r));
    for (const r of ['PARENT', 'SUPER_ADMIN', 'PLATFORM_ADMIN']) assert.ok(!sid.needsScomsId(r), r);
    assert.strictEqual(sid.CAPACITY, 900000);
  });

  await test('a new student / staff account gets one as it is saved; parents do not; one given is kept', async () => {
    const db = userTable();
    const mw = sid.middleware(() => db);
    const pass = async (p) => { await mw(p, async () => p); return p.args; };
    const student = await pass({ model: 'User', action: 'create', args: { data: { role: 'STUDENT', email: 'a@x.in' } } });
    assert.ok(sid.isScomsId(student.data.scomsId));
    const noRole = await pass({ model: 'User', action: 'create', args: { data: { email: 'b@x.in' } } });
    assert.ok(sid.isScomsId(noRole.data.scomsId), 'the role default is STUDENT');
    const parent = await pass({ model: 'User', action: 'create', args: { data: { role: 'PARENT' } } });
    assert.strictEqual(parent.data.scomsId, undefined);
    const kept = await pass({ model: 'User', action: 'create', args: { data: { role: 'TEACHER', scomsId: '555555' } } });
    assert.strictEqual(kept.data.scomsId, '555555');
    const many = await pass({ model: 'User', action: 'createMany', args: { data: Array.from({ length: 50 }, () => ({ role: 'TEACHER' })) } });
    assert.strictEqual(new Set(many.data.map((d) => d.scomsId)).size, 50, 'a batch never repeats a number');
    const up = await pass({ model: 'User', action: 'upsert', args: { create: { role: 'INSTITUTE_ADMIN' }, update: {} } });
    assert.ok(sid.isScomsId(up.create.scomsId));
    const other = await pass({ model: 'Student', action: 'create', args: { data: { firstName: 'x' } } });
    assert.strictEqual(other.data.scomsId, undefined, 'only User rows');
    const upd = await pass({ model: 'User', action: 'update', args: { data: { role: 'TEACHER' } } });
    assert.strictEqual(upd.data.scomsId, undefined, 'an update (promotion, new year …) never touches it');
  });

  await test('numbers already used are never handed out', async () => {
    // all but 20 numbers in a small slice are "taken": the picker must still only return free ones
    const taken = new Set();
    const db = { user: { findMany: async ({ where }) => where.scomsId.in.filter((c) => taken.has(c)).map((scomsId) => ({ scomsId })) } };
    for (let i = 0; i < 3000; i += 1) taken.add(sid.randomScomsId());
    const ids = await sid.freeScomsIds(db, 200);
    assert.strictEqual(ids.length, 200);
    assert.strictEqual(new Set(ids).size, 200);
    assert.ok(ids.every((x) => !taken.has(x) && sid.isScomsId(x)));
  });

  await test('existing accounts are filled in (students and staff only); an ID is never replaced', async () => {
    const db = userTable([
      { id: 'u1', role: 'STUDENT', scomsId: null },
      { id: 'u2', role: 'TEACHER', scomsId: '777777' },
      { id: 'u3', role: 'PARENT', scomsId: null },
      { id: 'u4', role: 'SUPER_ADMIN', scomsId: null },
      { id: 'u5', role: 'INSTITUTE_ADMIN', scomsId: null },
    ]);
    assert.strictEqual(await sid.ensureScomsIds(db, { batch: 1 }), 2);
    const by = Object.fromEntries(db._users.map((u) => [u.id, u.scomsId]));
    assert.ok(sid.isScomsId(by.u1) && sid.isScomsId(by.u5) && by.u1 !== by.u5);
    assert.strictEqual(by.u2, '777777');
    assert.strictEqual(by.u3, null);
    assert.strictEqual(by.u4, null);
    assert.strictEqual(await sid.ensureScomsIds(db), 0, 'nothing left to do');
    const u = await sid.usage(db);
    assert.deepStrictEqual([u.used, u.nearlyFull], [3, false]);
  });

  await test('the 80 % warning', async () => {
    const db = { user: { count: async () => 720000 } };
    assert.strictEqual((await sid.usage(db)).nearlyFull, true);
  });

  await test('sign-in: by SCOMS ID, email or mobile; a school number in two schools signs nobody in', async () => {
    const db = userTable([
      { id: 's1', role: 'STUDENT', scomsId: '482917', email: 'kavin@x.in', mobile: '9000000001', admissionNumber: '1001', employeeCode: null },
      { id: 's2', role: 'STUDENT', scomsId: '613404', email: null, mobile: null, admissionNumber: '1001', employeeCode: null }, // same admission no., another school
      { id: 't1', role: 'TEACHER', scomsId: '250001', email: 't@x.in', mobile: null, admissionNumber: null, employeeCode: 'EMP/9' },
    ]);
    assert.strictEqual((await findLoginUser(db, '482917')).user.id, 's1');
    assert.strictEqual((await findLoginUser(db, ' 613404 ')).user.id, 's2', 'spaces trimmed');
    assert.strictEqual((await findLoginUser(db, 'kavin@x.in')).user.id, 's1');
    assert.strictEqual((await findLoginUser(db, '9000000001')).user.id, 's1');
    assert.strictEqual((await findLoginUser(db, 'EMP/9')).user.id, 't1', 'a school number only one account has still works');
    assert.deepStrictEqual(await findLoginUser(db, '1001'), { user: null, ambiguous: true });
    assert.deepStrictEqual(await findLoginUser(db, '999999'), { user: null }, 'unknown SCOMS ID');
    assert.deepStrictEqual(await findLoginUser(db, ''), { user: null });
  });

  await test('login details carry the SCOMS ID first', () => {
    assert.strictEqual(loginIdOf({ scomsId: '482917', admissionNumber: 'DPIS/STU/2026/000001', email: 'a@x.in' }), '482917');
    assert.strictEqual(loginIdOf({ scomsId: null, admissionNumber: 'DPIS/STU/2026/000001' }), 'DPIS/STU/2026/000001');
    assert.strictEqual(loginIdOf({ mobile: '9000000001' }), '9000000001', 'a parent: their mobile');
  });

  await test('wiring: database rule, login, start-up job, screens — and not on printed ID cards', () => {
    assert.ok(/identity\/scomsId'\)\.middleware/.test(read('../shared/database/client.js')));
    assert.ok(/findLoginUser\(prisma, searchInput/.test(read('../shared/auth/unifiedAuth.js')) && !/findFirst\(\{\s*where:\s*\{\s*OR/.test(read('../shared/auth/unifiedAuth.js')));
    assert.ok(/findLoginUser/.test(read('../shared/auth/passwordReset.js')));
    for (const f of ['../server/server.js', '../IntituteAdmin_Backend/src/server.js', '../SuperAdmin_Backend/src/server.js']) assert.ok(/startScomsIdJob\(\)/.test(read(f)), f);
    assert.ok(/scomsId\s+String\?\s+@unique @db\.VarChar\(6\)/.test(read('../prisma/schema.prisma')));
    assert.ok((read('../shared/components/UnifiedLoginPage.jsx').match(/inputLabel: 'SCOMS ID/g) || []).length === 3, 'admin, staff, student login labels');
    assert.ok(/scomsId/.test(read('../IntituteAdmin_module_frontend/src/pages/student/StudentListPage.jsx')));
    assert.ok(/scomsId/.test(read('../Student_module_frontend/src/pages/profile/MyProfilePage.jsx')));
    assert.ok(/scomsId/.test(read('../Staff_module_frontend/src/pages/profile/ProfilePage.jsx')));
    assert.ok(/scomsId/.test(read('../scoms-app-staff/src/modules/profile/screens/ProfileScreen.tsx')));
    for (const card of [
      '../IntituteAdmin_module_frontend/src/pages/student/IDCardPreviewPage.jsx',
      '../IntituteAdmin_module_frontend/src/pages/staff/StaffIDCardPage.jsx',
      '../scoms-app-student/src/modules/profile/screens/IdCardScreen.tsx',
    ]) assert.ok(!/scomsId|SCOMS ID/.test(read(card)), `${card}: printed / digital ID cards do not show the SCOMS ID`);
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
