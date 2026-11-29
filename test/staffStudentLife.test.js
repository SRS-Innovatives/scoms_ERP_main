/**
 * Staff app, Batch B — Counselling Appointments, Student Achievements, Scholarship Approvals.
 *   1. a Teacher can reach Appointments (students book with their class teachers, so the teacher
 *      needs the permission and the module) — and sees only requests booked WITH them,
 *   2. an appointment moves only along real steps (pending -> approved/declined, approved -> done/cancelled),
 *      a double tap is harmless, and the student AND their parents are told,
 *   3. achievements: only for a student of a class I teach, a real non-future date, bounded text,
 *      the student is notified,
 *   4. "find one of my students": only my classes, at most 30, one query,
 *   5. scholarships: only the class teacher can decide, and the remarks are bounded.
 *
 * No database: Prisma calls are stubbed.
 */
const assert = require('assert');

delete process.env.MODULE_REGISTRY_ENABLED;

const prisma = require('../shared/database/client');
require('../shared/utils/notificationCenter').setLocalPushDispatcher(() => {}); // no real push from a test
const shared = require('../shared');
const { ROLES, PERMISSIONS } = require('../shared/constants/roles');
const { ROLE_PERMISSIONS } = require('../shared/permissions/permissionMatrix');
const { getApp } = require('../shared/appModules/catalog');
const appointments = require('../Staff_backend/src/controllers/appointmentController');
const achievements = require('../Staff_backend/src/controllers/achievementController');
const lookup = require('../Staff_backend/src/controllers/studentLookupController');
const scholarships = require('../Staff_backend/src/controllers/scholarshipApprovalController');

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
const base = { query: {}, params: {}, body: {}, institutionId: 'inst-1', user: { id: 'user-t', staffId: 'staff-1', role: 'TEACHER' } };
const call = (fn, req) => new Promise((resolve, reject) => {
  fn({ ...base, ...req }, { status() { return this; }, json: (b) => resolve(b) }, reject);
});
const callErr = (fn, req) => new Promise((resolve) => {
  fn({ ...base, ...req }, { status() { return this; }, json: () => resolve(null) }, (err) => resolve(err));
});
const tick = () => new Promise((r) => setImmediate(r));
const day = (offset) => new Date(Date.now() + 5.5 * 3600 * 1000 + offset * 86_400_000).toISOString().slice(0, 10);

(async () => {
  const notified = [];
  prisma.notification.createMany = async (a) => { notified.push(...a.data); return { count: a.data.length }; };
  prisma.notification.create = async (a) => { notified.push(a.data); return { id: 'n', ...a.data }; };
  prisma.staff.findUnique = async () => ({ firstName: 'Meena', lastName: 'R' });

  await test('a Teacher holds appointments.manage and the module is theirs', () => {
    assert.ok(ROLE_PERMISSIONS[ROLES.TEACHER].includes(PERMISSIONS.APPOINTMENTS_MANAGE), 'permission');
    const mod = getApp('STAFF_APP').modules.find((m) => m.key === 'appointments');
    assert.ok(mod.roles.includes(ROLES.TEACHER), 'module roles');
    assert.ok(mod.roles.includes(ROLES.HOD) && mod.roles.includes(ROLES.PRINCIPAL), 'still HOD and leaders too');
  });

  await test('the appointment list is only requests booked with me, with display fields', async () => {
    let asked;
    prisma.appointment.findMany = async (a) => { asked = a; return []; };
    await call(appointments.getMyAppointments, {});
    assert.strictEqual(asked.where.staffId, 'staff-1');
    assert.ok(asked.select && !asked.include && asked.take <= 500);
    assert.ok(!('institutionId' in asked.select) && !('staffId' in asked.select));
    assert.ok(await callErr(appointments.getMyAppointments, { query: { status: 'DELETE' } }), 'an unknown status filter is refused');
  });

  const request = (status) => ({
    id: 'ap1', status, slotDate: new Date('2026-12-04T00:00:00Z'), slotTime: '10:30',
    student: { firstName: 'Asha', userId: 'user-stu', parents: [{ parent: { userId: 'user-par1' } }, { parent: { userId: 'user-par2' } }] },
  });
  const answer = async (from, to) => {
    let wrote = null;
    prisma.appointment.findFirst = async (a) => { answer.where = a.where; return request(from); };
    prisma.appointment.update = async (a) => { wrote = a.data; return { id: 'ap1', status: a.data.status }; };
    notified.length = 0;
    const err = await callErr(appointments.updateAppointmentStatus, { params: { id: 'ap1' }, body: { status: to } });
    return { err, wrote };
  };

  await test('pending can be approved or declined; approved can be completed or cancelled', async () => {
    for (const [from, to] of [['PENDING', 'APPROVED'], ['PENDING', 'REJECTED'], ['APPROVED', 'COMPLETED'], ['APPROVED', 'REJECTED']]) {
      const { err, wrote } = await answer(from, to);
      assert.strictEqual(err, null, `${from} -> ${to} must be allowed`);
      assert.strictEqual(wrote.status, to);
    }
    assert.strictEqual(answer.where.staffId, 'staff-1', 'only my own requests can be answered');
  });

  await test('a request that is already finished, or skips a step, cannot be changed', async () => {
    for (const [from, to] of [['PENDING', 'COMPLETED'], ['COMPLETED', 'APPROVED'], ['REJECTED', 'APPROVED'], ['REJECTED', 'COMPLETED'], ['COMPLETED', 'REJECTED']]) {
      const { err, wrote } = await answer(from, to);
      assert.ok(err, `${from} -> ${to} must be refused`);
      assert.strictEqual(wrote, null, 'nothing is written');
    }
    assert.ok(await callErr(appointments.updateAppointmentStatus, { params: { id: 'ap1' }, body: { status: 'PENDING' } }), 'cannot be set back to pending');
  });

  await test('answering the same way twice (a double tap) writes and notifies nothing', async () => {
    const { err, wrote } = await answer('APPROVED', 'APPROVED');
    assert.strictEqual(err, null);
    assert.strictEqual(wrote, null);
    await tick(); await tick();
    assert.strictEqual(notified.length, 0);
  });

  await test('the student and both linked parents are told of the decision', async () => {
    await answer('PENDING', 'REJECTED');
    await tick(); await tick(); await tick();
    const ids = notified.map((n) => n.userId).sort();
    assert.deepStrictEqual(ids, ['user-par1', 'user-par2', 'user-stu']);
    assert.match(notified[0].message, /declined/);
    assert.match(notified.find((n) => n.userId === 'user-stu').message, /Meena R/);
    assert.match(notified[0].message, /4 Dec 2026/, 'the day is read in UTC, so no time zone moves it');
  });

  await test('someone else\'s request is not found', async () => {
    prisma.appointment.findFirst = async () => null;
    assert.ok(await callErr(appointments.updateAppointmentStatus, { params: { id: 'not-mine' }, body: { status: 'APPROVED' } }));
  });

  const teaches = (...ids) => { prisma.subjectTeacherMapping.findMany = async () => ids.map((sectionId) => ({ sectionId })); };

  await test('achievement: only for a student in a class I teach', async () => {
    teaches('sec-1');
    let where;
    prisma.student.findFirst = async (a) => { where = a.where; return null; };
    let wrote = false;
    prisma.studentAchievement.create = async () => { wrote = true; return {}; };
    const err = await callErr(achievements.createAchievement, { user: { ...base.user, staffId: 'staff-ach-1' }, body: { studentId: 'someone-elses', title: 'Medal', awardedDate: '2025-02-01' } });
    assert.ok(err && /assigned classes/i.test(err.message));
    assert.deepStrictEqual(where.sectionId.in, ['sec-1']);
    assert.strictEqual(where.institutionId, 'inst-1');
    assert.strictEqual(wrote, false);
  });

  await test('achievement: saved cleanly and the student is notified', async () => {
    teaches('sec-2');
    prisma.student.findFirst = async () => ({ id: 'stu-9', userId: 'user-stu9' });
    let saved;
    prisma.studentAchievement.create = async (a) => { saved = a.data; return { id: 'a1', ...a.data }; };
    notified.length = 0;
    await call(achievements.createAchievement, { user: { ...base.user, staffId: 'staff-ach-2' }, body: { studentId: 'stu-9', title: '  Science fair winner  ', description: '  District level ', category: 'ACADEMIC', awardedDate: '2025-03-14' } });
    assert.strictEqual(saved.title, 'Science fair winner');
    assert.strictEqual(saved.description, 'District level');
    assert.strictEqual(saved.awardedDate.toISOString().slice(0, 10), '2025-03-14');
    await tick(); await tick();
    assert.strictEqual(notified[0].userId, 'user-stu9');
  });

  await test('achievement: impossible, future, empty, oversize or unknown-category input is refused', async () => {
    teaches('sec-3');
    prisma.student.findFirst = async () => ({ id: 'stu-9', userId: null });
    let wrote = false;
    prisma.studentAchievement.create = async () => { wrote = true; return {}; };
    const ok = { studentId: 'stu-9', title: 'T', awardedDate: '2025-01-01' };
    const bad = [
      { ...ok, awardedDate: '2026-02-30' }, { ...ok, awardedDate: 'yesterday' }, { ...ok, awardedDate: day(3) },
      { ...ok, title: '   ' }, { ...ok, studentId: '' }, { ...ok, title: 'x'.repeat(151) },
      { ...ok, description: 'd'.repeat(501) }, { ...ok, category: 'HACKING' },
    ];
    for (const body of bad) assert.ok(await callErr(achievements.createAchievement, { user: { ...base.user, staffId: 'staff-ach-3' }, body }), `must refuse ${JSON.stringify(body).slice(0, 55)}`);
    assert.strictEqual(wrote, false);
  });

  await test('achievement list: only my classes, display fields', async () => {
    teaches('sec-4');
    let asked;
    prisma.studentAchievement.findMany = async (a) => { asked = a; return []; };
    await call(achievements.getAchievements, { user: { ...base.user, staffId: 'staff-ach-4' } });
    assert.deepStrictEqual(asked.where.student.sectionId.in, ['sec-4']);
    assert.ok(asked.select && !asked.include);
  });

  await test('student search: only my classes, at most 30, matches name / roll, one query', async () => {
    teaches('sec-5', 'sec-6');
    let asked;
    let queries = 0;
    prisma.student.findMany = async (a) => { queries += 1; asked = a; return []; };
    await call(lookup.searchMyStudents, { user: { ...base.user, staffId: 'staff-look-1' }, query: { search: '  asha ' } });
    assert.strictEqual(queries, 1);
    assert.deepStrictEqual(asked.where.sectionId.in, ['sec-5', 'sec-6']);
    assert.strictEqual(asked.where.institutionId, 'inst-1');
    assert.ok(asked.take <= 30);
    assert.ok(asked.where.OR.length >= 3, 'name, roll number and admission number');
    assert.strictEqual(asked.where.OR[0].firstName.contains, 'asha', 'the search text is trimmed');
    assert.ok(!asked.select.passwordHash && !('aadhaarNumber' in asked.select), 'picker fields only');
    await call(lookup.searchMyStudents, { user: { ...base.user, staffId: 'staff-look-1' }, query: {} });
    assert.ok(!('OR' in asked.where), 'no text = the first page of my students');
  });

  await test('student search: a staff member with no classes gets an empty list without a query', async () => {
    teaches();
    let queried = false;
    prisma.student.findMany = async () => { queried = true; return []; };
    const r = await call(lookup.searchMyStudents, { user: { ...base.user, staffId: 'staff-look-2' } });
    assert.deepStrictEqual(r.data, []);
    assert.strictEqual(queried, false);
  });

  await test('scholarships: someone who is not a class teacher sees nothing and says why', async () => {
    shared.teachingScope.getStaffScope = async () => ({ classTeacherSectionIds: [] });
    let queried = false;
    prisma.concessionApplication.findMany = async () => { queried = true; return []; };
    const r = await call(scholarships.getApprovals, {});
    assert.deepStrictEqual(r.data, []);
    assert.match(r.message, /not the class teacher/i);
    assert.strictEqual(queried, false);
  });

  await test('scholarships: the list is bounded and scoped to my class', async () => {
    shared.teachingScope.getStaffScope = async () => ({ classTeacherSectionIds: ['sec-9'] });
    let asked;
    prisma.concessionApplication.findMany = async (a) => { asked = a; return []; };
    prisma.user.findMany = async () => [];
    await call(scholarships.getApprovals, { query: { status: 'PENDING' } });
    assert.deepStrictEqual(asked.where.student.sectionId.in, ['sec-9']);
    assert.strictEqual(asked.where.status, 'PENDING');
    assert.ok(asked.take <= 200);
    assert.ok(await callErr(scholarships.getApprovals, { query: { status: 'EVERYTHING' } }));
  });

  await test('scholarships: only the class teacher decides, and over-long remarks are refused first', async () => {
    shared.teachingScope.getStaffScope = async () => ({ classTeacherSectionIds: ['sec-9'] });
    prisma.concessionApplication.findFirst = async () => ({ id: 'c1', requestedById: 'u', student: { sectionId: 'sec-OTHER' } });
    const err = await callErr(scholarships.reviewApplication, { params: { id: 'c1' }, body: { decision: 'APPROVE' } });
    assert.ok(err && /class teacher/i.test(err.message), 'a teacher of another class is refused');
    let looked = false;
    prisma.concessionApplication.findFirst = async () => { looked = true; return null; };
    const long = await callErr(scholarships.reviewApplication, { params: { id: 'c1' }, body: { decision: 'REJECT', remarks: 'r'.repeat(501) } });
    assert.ok(long && /500/.test(long.message));
    assert.strictEqual(looked, false, 'refused before touching the database');
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
