/**
 * Student leave and school off days (shared/academic/offDays.js + Student_Backend leaveController):
 *   - GET /leave/off-days lists every Sunday and every day of the school's HOLIDAY calendar entries;
 *   - a leave can't start on a Sunday or a holiday, nor be only holidays;
 *   - a leave across a Sunday / holiday counts only the school days (schoolDays in the leave list) — also in
 *     the class teacher's list (Staff) and the school's list (Institute Admin), with the skipped days named;
 *   - those lists cost one holiday query however many leaves they have.
 * Uses the demo school's student Arun; the holiday and leaves it makes are removed.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { generateAccessToken } = require('../shared');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};
const RUN = Date.now().toString(36);
const iso = (d) => d.toISOString().slice(0, 10);
const plus = (d, n) => new Date(d.getTime() + n * 86_400_000);

(async () => {
  const app = require('../server/app');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    const r = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const u = await prisma.user.findFirst({ where: { email: 'arun.kumar@student.dpis.edu.in' }, include: { student: true } });
  const STU = generateAccessToken({ id: u.id, email: u.email, role: u.role, institutionId: u.institutionId, studentId: u.student.id });
  // the demo teacher is Arun's class teacher for the test (put back after)
  const teacher = await prisma.user.findFirst({ where: { email: 'teacher@dpis-delhi.edu.in' }, include: { staff: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN', status: 'ACTIVE' } });
  const section = await prisma.section.findUnique({ where: { id: u.student.sectionId }, select: { id: true, classTeacherId: true } });
  await prisma.section.update({ where: { id: section.id }, data: { classTeacherId: teacher.staff.id } });
  const TEACH = generateAccessToken({ id: teacher.id, email: teacher.email, role: teacher.role, institutionId: inst.id, staffId: teacher.staff.id });
  const ADM = generateAccessToken({ id: admin.id, email: admin.email, role: admin.role, institutionId: inst.id });

  // a Saturday two to three weeks ahead; the Sunday after it; a made-up holiday on the Tuesday
  const today = new Date(`${iso(new Date())}T00:00:00.000Z`);
  let sat = plus(today, 14);
  while (sat.getUTCDay() !== 6) sat = plus(sat, 1);
  const sun = plus(sat, 1);
  const mon = plus(sat, 2);
  const tue = plus(sat, 3);
  // only this test's holiday in these weeks, so the counts below are exact
  const clash = await prisma.academicCalendarEvent.count({ where: { institutionId: inst.id, eventType: 'HOLIDAY', startDate: { gte: sat, lte: plus(sat, 6) } } });
  const holiday = await prisma.academicCalendarEvent.create({ data: { institutionId: inst.id, title: `Test Holiday ${RUN}`, eventType: 'HOLIDAY', startDate: tue } });
  const leaveIds = [];

  try {
    await test('off days list the Sunday and the holiday, by name', async () => {
      const r = await call('GET', `/api/v1/student/leave/off-days?from=${iso(sat)}&to=${iso(plus(sat, 6))}`, STU);
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      const byDate = Object.fromEntries(r.body.data.map((d) => [d.date, d.label]));
      assert.strictEqual(byDate[iso(sun)], 'Sunday');
      assert.strictEqual(byDate[iso(tue)], `Test Holiday ${RUN}`);
      assert.ok(!byDate[iso(sat)] && !byDate[iso(mon)], 'Saturday and Monday are school days');
      // the same calls through the mobile app gateway
      const m = await call('GET', `/api/v1/mobile/student/leave/off-days?from=${iso(sat)}&to=${iso(mon)}`, STU);
      assert.strictEqual(m.status, 200, JSON.stringify(m.body));
    });

    await test('a leave cannot start on a Sunday or a holiday, nor be only holidays', async () => {
      let r = await call('POST', '/api/v1/student/leave', STU, { type: 'CASUAL', startDate: iso(sun), endDate: iso(mon), reason: `test ${RUN}` });
      assert.strictEqual(r.status, 400);
      assert.match(r.body.message, /holiday \(Sunday\)/);
      r = await call('POST', '/api/v1/student/leave', STU, { type: 'CASUAL', startDate: iso(tue), endDate: iso(tue), reason: `test ${RUN}` });
      assert.strictEqual(r.status, 400);
      assert.match(r.body.message, new RegExp(`Test Holiday ${RUN}`));
    });

    await test('Saturday → Wednesday counts 3 school days (Sunday and the holiday are not counted)', async () => {
      if (clash) { results.push('       (skipped — the school already has a holiday in these weeks)'); return; }
      const r = await call('POST', '/api/v1/student/leave', STU, { type: 'CASUAL', startDate: iso(sat), endDate: iso(plus(sat, 4)), reason: `test ${RUN}` });
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      leaveIds.push(r.body.data.id);
      const list = await call('GET', '/api/v1/student/leave', STU);
      const mine = list.body.data.find((l) => l.id === r.body.data.id);
      assert.strictEqual(mine.schoolDays, 3); // Sat, Mon, Wed
    });

    await test('the class teacher and the office see the same 3 school days, with Sunday and the holiday named', async () => {
      if (clash || !leaveIds.length) { results.push('       (skipped — no leave from the test above)'); return; }
      const check = (row, who) => {
        assert.ok(row, `${who}: leave listed`);
        assert.strictEqual(row.schoolDays, 3, `${who}: school days`);
        assert.deepStrictEqual(row.skipped.map((x) => x.label), ['Sunday', `Test Holiday ${RUN}`], `${who}: skipped`);
      };
      const st = await call('GET', '/api/v1/staff/student-leave', TEACH);
      assert.strictEqual(st.status, 200, JSON.stringify(st.body));
      check(st.body.data.find((l) => l.id === leaveIds[0]), 'staff');
      const ad = await call('GET', '/api/v1/admin/student-leave?limit=100', ADM);
      assert.strictEqual(ad.status, 200, JSON.stringify(ad.body));
      check(ad.body.data.find((l) => l.id === leaveIds[0]), 'admin');
      // through the staff app
      const m = await call('GET', '/api/v1/mobile/staff/student-leave', TEACH);
      check(m.body.data.find((l) => l.id === leaveIds[0]), 'staff app');
    });

    await test('one holiday query for a list of 1 or 50 leaves', async () => {
      const { withSchoolDays } = require('../shared/academic/offDays');
      let queries = 0;
      const db = { academicCalendarEvent: { findMany: (args) => { queries += 1; return prisma.academicCalendarEvent.findMany(args); } } };
      await withSchoolDays(db, inst.id, [{ startDate: sat, endDate: plus(sat, 4) }]);
      assert.strictEqual(queries, 1);
      const many = Array.from({ length: 50 }, (_, i) => ({ startDate: plus(sat, i % 5), endDate: plus(sat, (i % 5) + 3) }));
      await withSchoolDays(db, inst.id, many);
      assert.strictEqual(queries, 2);
      assert.ok(many.every((l) => typeof l.schoolDays === 'number'));
    });
  } finally {
    await prisma.workflowInstance?.deleteMany?.({ where: { entityId: { in: leaveIds } } }).catch(() => {});
    await prisma.leaveRequest.deleteMany({ where: { OR: [{ id: { in: leaveIds } }, { reason: `test ${RUN}` }] } });
    await prisma.academicCalendarEvent.delete({ where: { id: holiday.id } });
    await prisma.section.update({ where: { id: section.id }, data: { classTeacherId: section.classTeacherId } });
    server.close();
    await prisma.$disconnect();
    console.log(`leaveOffDays\n${results.join('\n')}`);
    process.exit(failures ? 1 : 0);
  }
})();
