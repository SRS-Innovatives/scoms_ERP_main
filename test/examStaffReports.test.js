/**
 * Exam Result Report (shared/exams/examResultReport.js) and Staff Report (shared/staff/staffReport.js) —
 * Institute Admin → Reports. Before this, the two menu items opened the Rank List and the staff list.
 *
 * Exam:  pass rule = no subject below its own pass mark; absence is not a fail; absent in all = absent;
 *        class-wise with top 3; subject-wise weakest first; grade spread from the school's scale (default
 *        without one); failed students with subjects; draft note; class filter; another school's exam → 404.
 * Staff: headcount by type / department / designation; month attendance % and < 90 % flag; "not marked";
 *        approved leave days inside the month by type; pending requests; missing details; inactive / deleted /
 *        other-school staff left out; no salary in the output; a future month is refused.
 * Wiring: the menu pages are real reports and the endpoints come before the /:id routes.
 *
 * No database: in-memory stand-ins for the Prisma calls the reports make.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { buildExamResultReport, gradeFor } = require('../shared/exams/examResultReport');
const { buildStaffReport, overlapDays } = require('../shared/staff/staffReport');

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

// ------------------------------------------------------------------ exam data
const section = (id, name) => ({ id, name, semester: { name: 'Term 1', course: { name: 'Class 10' } } });
const SEC_A = section('SA', 'A');
const SEC_B = section('SB', 'B');
const pupil = (id, sec, inst = 'I1') => ({ id, firstName: 'Kid', lastName: id, rollNumber: id.slice(-1), admissionNumber: `ADM-${id}`, sectionId: sec?.id || null, section: sec, institutionId: inst });

const examDb = ({ ownScale = [] } = {}) => {
  const exams = [{ id: 'E1', institutionId: 'I1', name: 'Mid Term', examType: 'MID_TERM', startDate: new Date(), endDate: new Date() }, { id: 'EX', institutionId: 'I2', name: 'Other school' }];
  const schedules = [
    { id: 'MATH', examId: 'E1', subjectId: 'sub-m', maxMarks: 100, passMarks: 35, isPublished: true, subject: { name: 'Maths', code: 'M1' } },
    { id: 'ENG', examId: 'E1', subjectId: 'sub-e', maxMarks: 50, passMarks: 20, isPublished: false, subject: { name: 'English', code: null } },
  ];
  const P = {
    a1: pupil('a1', SEC_A), a2: pupil('a2', SEC_A), a3: pupil('a3', SEC_A), a4: pupil('a4', SEC_A),
    b1: pupil('b1', SEC_B), b2: pupil('b2', SEC_B), x9: pupil('x9', SEC_A, 'I2'),
  };
  const mark = (s, sch, marks, isAbsent = false) => ({ studentId: s.id, examScheduleId: sch, marksObtained: isAbsent ? 0 : marks, isAbsent, student: s });
  const marks = [
    mark(P.a1, 'MATH', 95), mark(P.a1, 'ENG', 45), // 140/150 = 93.33 pass
    mark(P.a2, 'MATH', 30), mark(P.a2, 'ENG', 40), // fail Maths (30 < 35); 70/150 = 46.67
    mark(P.a3, 'MATH', 60), mark(P.a3, 'ENG', 0, true), // absent in English: not a fail; 60/100 = 60
    mark(P.a4, 'MATH', 0, true), mark(P.a4, 'ENG', 0, true), // absent in every subject
    mark(P.b1, 'MATH', 80), mark(P.b1, 'ENG', 10), // fail English (10 < 20); 90/150 = 60
    mark(P.b2, 'MATH', 70), mark(P.b2, 'ENG', 35), // 105/150 = 70 pass
    mark(P.x9, 'MATH', 10), // another school's student — never counted
  ];
  return {
    exam: { findFirst: async ({ where }) => exams.find((e) => e.id === where.id && e.institutionId === where.institutionId) || null },
    examSchedule: { findMany: async ({ where }) => schedules.filter((s) => s.examId === where.examId) },
    studentMark: {
      findMany: async ({ where }) => marks.filter((m) => schedules.find((s) => s.id === m.examScheduleId)?.examId === where.examSchedule.examId
        && m.student.institutionId === where.student.institutionId
        && (!where.student.sectionId || m.student.sectionId === where.student.sectionId)),
    },
    gradeScale: { findMany: async () => ownScale },
  };
};

// ------------------------------------------------------------------ staff data
const NOW = new Date('2026-12-01T06:00:00Z');
const staffDb = () => {
  const person = (id, extra = {}) => ({
    id, institutionId: 'I1', employeeCode: `EMP-${id}`, firstName: 'Staff', lastName: id, designation: 'Teacher', staffType: 'TEACHING', status: 'ACTIVE', deletedAt: null,
    joiningDate: new Date('2020-06-01'), qualification: 'M.Sc', departmentId: 'D1', department: { name: 'Science' }, bankAccountNumber: '123', panNumber: 'ABCDE1234F', emergencyContactPhone: '9000000000',
    salary: { basic: 50000 }, ...extra,
  });
  const staff = [
    person('t1'),
    person('t2', { joiningDate: new Date('2026-07-01'), qualification: '', panNumber: null }),
    person('n1', { staffType: 'NON_TEACHING', designation: 'Accountant', departmentId: null, department: null, bankAccountNumber: null }),
    person('gone', { status: 'INACTIVE' }),
    person('del', { deletedAt: new Date() }),
    person('other', { institutionId: 'I2' }),
  ];
  const day = (n) => new Date(Date.UTC(2026, 10, n)); // November 2026
  const att = [
    ...Array.from({ length: 18 }, (_, i) => ({ staffId: 't1', date: day(i + 2), status: 'PRESENT' })),
    { staffId: 't1', date: day(20), status: 'LATE' }, { staffId: 't1', date: day(21), status: 'HALF_DAY' }, { staffId: 't1', date: day(23), status: 'LEAVE' },
    ...Array.from({ length: 8 }, (_, i) => ({ staffId: 't2', date: day(i + 2), status: 'PRESENT' })),
    { staffId: 't2', date: day(12), status: 'ABSENT' }, { staffId: 't2', date: day(13), status: 'ABSENT' },
    { staffId: 't1', date: new Date(Date.UTC(2026, 9, 30)), status: 'ABSENT' }, // October — not this month
    { staffId: 'other', date: day(5), status: 'ABSENT' },
  ];
  const leaves = [
    { institutionId: 'I1', staffId: 't1', type: 'CASUAL', status: 'APPROVED', startDate: new Date('2026-11-23'), endDate: new Date('2026-11-23') },
    { institutionId: 'I1', staffId: 't2', type: 'MEDICAL', status: 'APPROVED', startDate: new Date('2026-10-30'), endDate: new Date('2026-11-02') }, // 2 days in Nov
    { institutionId: 'I1', staffId: 't2', type: 'MATERNITY', status: 'APPROVED', startDate: new Date('2026-11-28'), endDate: new Date('2026-12-03') }, // 3 days in Nov → other
    { institutionId: 'I1', staffId: 'n1', type: 'CASUAL', status: 'REJECTED', startDate: new Date('2026-11-10'), endDate: new Date('2026-11-10') },
    { id: 'L9', institutionId: 'I1', staffId: 'n1', type: 'EARNED', status: 'PENDING', startDate: new Date('2026-12-10'), endDate: new Date('2026-12-12'), reason: 'Family function' },
  ];
  const inRange = (d, r) => (!r.gte || d >= r.gte) && (!r.lt || d < r.lt);
  return {
    staff: { findMany: async ({ where }) => staff.filter((s) => s.institutionId === where.institutionId && s.deletedAt === null && s.status === where.status) },
    staffAttendance: { findMany: async ({ where }) => att.filter((a) => where.staffId.in.includes(a.staffId) && inRange(a.date, where.date)) },
    leaveRequest: {
      findMany: async ({ where }) => leaves.filter((l) => l.institutionId === where.institutionId && where.staffId.in.includes(l.staffId) && l.status === where.status
        && (!where.startDate || l.startDate < where.startDate.lt) && (!where.endDate || l.endDate >= where.endDate.gte)),
    },
  };
};

(async () => {
  // ---------------------------------------------------------------- exam
  await test('exam: summary — pass rule per subject, absence is not a fail, absent in every subject = absent', async () => {
    const r = await buildExamResultReport(examDb(), 'I1', { examId: 'E1' });
    assert.deepStrictEqual(r.summary, { students: 6, appeared: 5, passed: 3, failed: 2, absent: 1, passPercent: 60, averagePercent: 66, highestPercent: 93.33 });
  });

  await test('exam: class-wise with the top 3; another school\'s student never counted', async () => {
    const r = await buildExamResultReport(examDb(), 'I1', { examId: 'E1' });
    assert.deepStrictEqual(r.sections.map((s) => [s.className, s.appeared, s.passed, s.failed, s.absent, s.passPercent]), [
      ['Class 10 · Term 1 · A', 3, 2, 1, 1, 66.67],
      ['Class 10 · Term 1 · B', 2, 1, 1, 0, 50],
    ]);
    assert.deepStrictEqual(r.sections[0].top.map((t) => `${t.name} ${t.percentage}`), ['Kid a1 93.33', 'Kid a3 60', 'Kid a2 46.67']);
    assert.deepStrictEqual(r.classes.map((c) => c.sectionId), ['SA', 'SB'], 'the class picker');
  });

  await test('exam: subject-wise, weakest pass % first; absentees counted apart', async () => {
    const r = await buildExamResultReport(examDb(), 'I1', { examId: 'E1' });
    assert.deepStrictEqual(r.subjects.map((s) => [s.subject, s.appeared, s.passed, s.absent, s.passPercent, s.highestPercent, s.lowestPercent]), [
      ['English', 4, 3, 2, 75, 90, 20],
      ['Maths', 5, 4, 1, 80, 95, 30],
    ]);
  });

  await test('exam: grade spread from the default curve, or the school\'s own Grade Setup', async () => {
    const r = await buildExamResultReport(examDb(), 'I1', { examId: 'E1' });
    assert.deepStrictEqual(r.grades.map((g) => `${g.grade}:${g.students}`), ['A+:1', 'A:0', 'B:3', 'C:1', 'D:0', 'F:0']);
    const own = await buildExamResultReport(examDb({ ownScale: [{ grade: 'PASS', minPercentage: 50, maxPercentage: 100 }, { grade: 'LOW', minPercentage: 0, maxPercentage: 49.99 }] }), 'I1', { examId: 'E1' });
    assert.deepStrictEqual(own.grades.map((g) => `${g.grade}:${g.students}`), ['PASS:4', 'LOW:1']);
    assert.strictEqual(gradeFor([{ grade: 'A', minPercentage: 75, maxPercentage: 89.99 }, { grade: 'A+', minPercentage: 90, maxPercentage: 100 }], 89.996), 'A+', 'no gap between 89.99 and 90');
  });

  await test('exam: failed students with the subjects to re-test; draft note; class filter; other school → 404', async () => {
    const r = await buildExamResultReport(examDb(), 'I1', { examId: 'E1' });
    assert.deepStrictEqual(r.failed.map((f) => `${f.name}|${f.subjects.map((s) => `${s.subject} ${s.marks}/${s.maxMarks}`).join(',')}`), ['Kid a2|Maths 30/100', 'Kid b1|English 10/50']);
    assert.deepStrictEqual(r.published, { subjects: 2, published: 1 });
    const b = await buildExamResultReport(examDb(), 'I1', { examId: 'E1', sectionId: 'SB' });
    assert.strictEqual(b.summary.students, 2);
    assert.strictEqual(b.classes, undefined, 'the picker keeps the full list from before');
    await assert.rejects(buildExamResultReport(examDb(), 'I1', { examId: 'EX' }), /Exam not found/);
    await assert.rejects(buildExamResultReport(examDb(), 'I1', {}), /Exam not found/);
  });

  // ---------------------------------------------------------------- staff
  await test('staff: headcount — active only, own school, by type / department / designation, joined this year', async () => {
    const r = await buildStaffReport(staffDb(), 'I1', { month: '2026-11', now: NOW });
    const h = r.headcount;
    assert.deepStrictEqual([h.total, h.teaching, h.nonTeaching, h.joinedThisYear], [3, 2, 1, 1]);
    assert.deepStrictEqual(h.byDepartment.map((d) => `${d.name}:${d.teaching}/${d.nonTeaching}`), ['Science:2/0', 'No department:0/1']);
    assert.deepStrictEqual(h.byDesignation.map((d) => `${d.name}:${d.total}`), ['Teacher:2', 'Accountant:1']);
  });

  await test('staff: attendance % for the month, below 90 % flagged, "not marked", other months left out', async () => {
    const r = await buildStaffReport(staffDb(), 'I1', { month: '2026-11', now: NOW });
    const row = (id) => r.attendance.rows.find((x) => x.staffId === id);
    assert.deepStrictEqual([row('t1').present, row('t1').late, row('t1').halfDay, row('t1').leave, row('t1').absent, row('t1').percent, row('t1').low], [18, 1, 1, 1, 0, 97.5, false]);
    assert.deepStrictEqual([row('t2').present, row('t2').absent, row('t2').percent, row('t2').low], [8, 2, 80, true]);
    assert.strictEqual(row('n1').percent, null);
    assert.deepStrictEqual(r.attendance.summary, { month: '2026-11', staffMarked: 2, notMarked: 1, averagePercent: 88.8, below90: 1 });
  });

  await test('staff: approved leave days inside the month by type; pending requests; rejected left out', async () => {
    const r = await buildStaffReport(staffDb(), 'I1', { month: '2026-11', now: NOW });
    assert.deepStrictEqual(r.leave.rows.map((l) => `${l.staffId}:c${l.casual} m${l.medical} o${l.other} = ${l.total}`), ['t2:c0 m2 o3 = 5', 't1:c1 m0 o0 = 1']);
    assert.deepStrictEqual(r.leave.totals, { casual: 1, medical: 2, earned: 0, duty: 0, other: 3, total: 6 });
    assert.deepStrictEqual(r.leave.pending.map((p) => `${p.employeeCode} ${p.type} ${p.from}..${p.to} ${p.days}d`), ['EMP-n1 EARNED 2026-12-10..2026-12-12 3d']);
    assert.strictEqual(overlapDays(new Date('2026-11-28'), new Date('2026-12-03'), new Date(Date.UTC(2026, 10, 1)), new Date(Date.UTC(2026, 11, 1))), 3);
  });

  await test('staff: details still to collect; no salary anywhere; a future month is refused; default month', async () => {
    const r = await buildStaffReport(staffDb(), 'I1', { month: '2026-11', now: NOW });
    assert.deepStrictEqual(r.missing.rows.map((m) => `${m.employeeCode}:${m.missing.join('+')}`), ['EMP-n1:Department+Bank account', 'EMP-t2:Qualification+PAN']);
    assert.deepStrictEqual(r.missing.counts.map((c) => c.staff), [1, 1, 1, 1, 0]);
    assert.ok(!/salary|basic/i.test(JSON.stringify(r)), 'no salary in the report');
    await assert.rejects(buildStaffReport(staffDb(), 'I1', { month: '2027-01', now: NOW }), /not started yet/);
    assert.strictEqual((await buildStaffReport(staffDb(), 'I1', { month: 'junk', now: NOW })).month, '2026-12');
  });

  await test('staff: a school with no staff', async () => {
    const empty = { staff: { findMany: async () => [] }, staffAttendance: { findMany: async () => [] }, leaveRequest: { findMany: async () => [] } };
    const r = await buildStaffReport(empty, 'I1', { now: NOW });
    assert.deepStrictEqual([r.headcount.total, r.attendance.summary.averagePercent, r.leave.totals.total, r.missing.rows.length], [0, null, 0, 0]);
  });

  // ---------------------------------------------------------------- wiring
  await test('wiring: the menu pages are real reports; endpoints come before the /:id routes', () => {
    const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');
    const exam = read('../IntituteAdmin_module_frontend/src/pages/reports/ExamResultReportPage.jsx');
    const staff = read('../IntituteAdmin_module_frontend/src/pages/reports/StaffReportPage.jsx');
    assert.ok(!/RankListPage/.test(exam) && /getResultReport\(/.test(exam));
    assert.ok(!/TeachingStaffPage/.test(staff) && /staffService\.getReport\(/.test(staff));
    const routes = read('../IntituteAdmin_Backend/src/routes/apiRoutes.js');
    assert.ok(routes.indexOf("'/staff/report'") > 0 && routes.indexOf("'/staff/report'") < routes.indexOf("'/staff/:id'"));
    assert.ok(/'\/exams\/:examId\/result-report', shadowPermission\(PERMISSIONS\.RESULTS_VIEW\)/.test(routes));
    assert.ok(/'\/staff\/report', shadowPermission\(PERMISSIONS\.STAFF_VIEW\)/.test(routes));
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
