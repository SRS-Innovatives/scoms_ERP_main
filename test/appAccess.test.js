/**
 * Mobile App Access — two layers (shared/appModules/resolveAppModules.js):
 *   the Super Admin can LOCK a module off for a school; inside that, the Institute Admin chooses per role and
 *   picks the 3 bottom tabs (IntituteAdmin_Backend appAccessController). The apps get both from /app-modules,
 *   and the gateway blocks a module the role may not see.
 * Uses the demo school; its own settings are saved first and put back at the end.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { generateAccessToken } = require('../shared');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};

(async () => {
  const app = require('../server/app');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    const r = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const savedPrefs = await prisma.institutionAppPreference.findMany({ where: { institutionId: inst.id } });
  const savedLocks = await prisma.institutionAppModuleSetting.findMany({ where: { institutionId: inst.id } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN', status: 'ACTIVE' } });
  const teacherUser = await prisma.user.findFirst({ where: { email: 'teacher@dpis-delhi.edu.in' }, include: { staff: true } });
  const parentUser = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'PARENT', status: 'ACTIVE' }, include: { parent: true } });
  const tok = (u, extra = {}) => generateAccessToken({ id: u.id, email: u.email, role: u.role, institutionId: u.institutionId, ...extra });
  const ADM = tok(admin);
  const TCH = tok(teacherUser, { staffId: teacherUser.staff?.id });
  await prisma.institutionAppPreference.deleteMany({ where: { institutionId: inst.id } });
  await prisma.institutionAppModuleSetting.deleteMany({ where: { institutionId: inst.id } });
  const teacherApp = async () => (await call('GET', '/api/v1/mobile/staff/app-modules', TCH)).body.data;
  const shows = (d, key) => d.modules.find((m) => m.key === key)?.visible;

  try {
    await test('the admin sees every staff role, with the defaults (messages starts off, nothing locked)', async () => {
      const r = await call('GET', '/api/v1/admin/app-access?app=STAFF_APP', ADM);
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.deepStrictEqual(r.body.data.roles.map((x) => x.role).slice(0, 2), ['TEACHER', 'HOD']);
      assert.strictEqual(r.body.data.roles.length, 11);
      const msg = r.body.data.modules.find((m) => m.key === 'messages').perRole.TEACHER;
      assert.deepStrictEqual([msg.applicable, msg.locked, msg.visible], [true, false, false]);
      assert.deepStrictEqual(r.body.data.tabs.TEACHER, ['attendance', 'timetable', 'homework']);
    });

    await test('saving the page exactly as loaded works for every role (a suggested tab that is off is no problem)', async () => {
      for (const appKey of ['STAFF_APP', 'STUDENT_APP']) {
        // eslint-disable-next-line no-await-in-loop
        const d = (await call('GET', `/api/v1/admin/app-access?app=${appKey}`, ADM)).body.data;
        assert.ok(!d.tabs.PRINCIPAL || !d.tabs.PRINCIPAL.includes('messages'), 'Messages (off) is not offered as a Principal tab');
        const visible = Object.fromEntries(d.roles.map(({ role }) => [role, d.modules.filter((m) => m.perRole[role].visible).map((m) => m.key)]));
        // eslint-disable-next-line no-await-in-loop
        const r = await call('PUT', '/api/v1/admin/app-access', ADM, { app: appKey, visible, tabs: d.tabs });
        assert.strictEqual(r.status, 200, `${appKey}: ${JSON.stringify(r.body.message)}`);
      }
      // nothing changed → nothing stored (the suggestions stay suggestions)
      assert.strictEqual(await prisma.institutionAppPreference.count({ where: { institutionId: inst.id } }), 0);
    });

    await test('the default bottom tabs reach the app', async () => {
      const d = await teacherApp();
      assert.deepStrictEqual(d.tabs, ['attendance', 'timetable', 'homework']);
    });

    await test('the school hides Homework and turns Messages on for teachers, and picks the bottom tabs', async () => {
      const cur = (await call('GET', '/api/v1/admin/app-access?app=STAFF_APP', ADM)).body.data;
      const visible = cur.modules.filter((m) => m.perRole.TEACHER.visible && m.key !== 'homework').map((m) => m.key).concat('messages');
      const r = await call('PUT', '/api/v1/admin/app-access', ADM, { app: 'STAFF_APP', visible: { TEACHER: visible }, tabs: { TEACHER: ['messages', 'attendance', 'timetable'] } });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      const d = await teacherApp();
      assert.strictEqual(shows(d, 'homework'), false);
      assert.strictEqual(shows(d, 'messages'), true);
      assert.deepStrictEqual(d.tabs, ['messages', 'attendance', 'timetable']);
      // only teachers changed: an HOD still has homework
      const hod = (await call('GET', '/api/v1/admin/app-access?app=STAFF_APP', ADM)).body.data.modules.find((m) => m.key === 'homework').perRole.HOD;
      assert.strictEqual(hod.visible, true);
    });

    await test('a module the school hid is blocked at the gateway for that role', async () => {
      const r = await call('GET', '/api/v1/mobile/staff/assignments', TCH);
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.body.code, 'APP_MODULE_HIDDEN');
    });

    await test('a bottom tab must be a module the role sees; at most 3', async () => {
      const a = await call('PUT', '/api/v1/admin/app-access', ADM, { app: 'STAFF_APP', tabs: { TEACHER: ['homework'] } });
      assert.strictEqual(a.status, 400);
      const b = await call('PUT', '/api/v1/admin/app-access', ADM, { app: 'STAFF_APP', tabs: { TEACHER: ['attendance', 'timetable', 'messages', 'leave'] } });
      assert.strictEqual(b.status, 400);
    });

    await test('the Super Admin\'s lock wins: the school cannot turn it on, and it disappears', async () => {
      await prisma.institutionAppModuleSetting.create({ data: { institutionId: inst.id, app: 'STAFF_APP', role: 'ALL_STAFF', moduleKey: 'messages', visible: false } });
      const d = await teacherApp();
      assert.strictEqual(shows(d, 'messages'), false);
      assert.ok(!d.tabs.includes('messages'), 'a locked module leaves the bottom bar');
      const page = (await call('GET', '/api/v1/admin/app-access?app=STAFF_APP', ADM)).body.data.modules.find((m) => m.key === 'messages').perRole.TEACHER;
      assert.deepStrictEqual([page.locked, page.visible], [true, false]);
      const cur = (await call('GET', '/api/v1/admin/app-access?app=STAFF_APP', ADM)).body.data;
      const r = await call('PUT', '/api/v1/admin/app-access', ADM, { app: 'STAFF_APP', visible: { TEACHER: cur.modules.filter((m) => m.perRole.TEACHER.visible).map((m) => m.key).concat('messages') }, tabs: { TEACHER: [] } });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(shows(await teacherApp(), 'messages'), false, 'still off');
    });

    await test('parents: default tabs Attendance, Fees, Notices', async () => {
      if (!parentUser) return;
      const r = await call('GET', '/api/v1/mobile/student/app-modules', tok(parentUser, { parentId: parentUser.parent?.id }));
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.deepStrictEqual(r.body.data.tabs, ['attendance', 'fees', 'announcements'].filter((k) => r.body.data.modules.find((m) => m.key === k)?.visible));
    });

    await test('a teacher cannot change the settings', async () => {
      const r = await call('PUT', '/api/v1/admin/app-access', TCH, { app: 'STAFF_APP', tabs: { TEACHER: [] } });
      assert.ok([401, 403].includes(r.status), String(r.status));
    });
  } finally {
    await prisma.institutionAppPreference.deleteMany({ where: { institutionId: inst.id } });
    await prisma.institutionAppModuleSetting.deleteMany({ where: { institutionId: inst.id } });
    for (const p of savedPrefs) {
      // eslint-disable-next-line no-await-in-loop
      await prisma.institutionAppPreference.create({ data: p });
    }
    if (savedLocks.length) await prisma.institutionAppModuleSetting.createMany({ data: savedLocks });
    server.close();
  }

  console.log('Mobile App Access (Super Admin locks + school choices + bottom tabs)');
  console.log(results.join('\n'));
  console.log(failures ? `${failures} failed` : 'all passed');
  await prisma.$disconnect();
  process.exit(failures ? 1 : 0);
})().catch(async (err) => { console.error(err); await prisma.$disconnect(); process.exit(1); });
