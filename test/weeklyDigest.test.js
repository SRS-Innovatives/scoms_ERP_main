/**
 * Weekly "needs attention" digest (shared/digest/weeklyDigest.js) against the real seeded database.
 * Builds a throw-away section with three students — one with poor attendance, an overdue fee and
 * failed subjects, one fine, one with too little data — and checks who is flagged, who is told,
 * that the weekly message is sent once, and that a class teacher only hears about their own section.
 * Everything it creates is removed at the end.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { admitStudentWithinTx } = require('../IntituteAdmin_Backend/src/controllers/studentController');
const digest = require('../shared/digest/weeklyDigest');
const { isDigestTime } = require('../IntituteAdmin_Backend/src/jobs/weeklyDigestJob');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};

const tag = `dg${Date.now()}`;
const DAY = 86400000;
const made = { students: [], users: [], sections: [], sessions: [], exam: null, assignments: [] };
const started = new Date();

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN' }, select: { id: true } });
  const base = await prisma.section.findFirst({ where: { semester: { course: { institutionId: inst.id } } }, select: { semesterId: true, semester: { select: { courseId: true } } } });
  const staff = await prisma.staff.findFirst({ where: { institutionId: inst.id, status: 'ACTIVE' }, select: { id: true, userId: true } });
  const year = await prisma.academicYear.findFirst({ where: { institutionId: inst.id }, select: { id: true } });
  // the demo data has no subjects, so the test makes (and removes) its own
  const subjects = [];
  for (const n of ['A', 'B']) subjects.push(await prisma.subject.create({ data: { institutionId: inst.id, code: `${n}${Date.now()}`, name: `Subj ${n} ${tag}` } }));
  const structure = await prisma.feeStructure.findFirst({ where: { institutionId: inst.id }, select: { id: true } });

  const section = await prisma.section.create({ data: { semesterId: base.semesterId, name: `DG ${tag}`, classTeacherId: staff.id } });
  const empty = await prisma.section.create({ data: { semesterId: base.semesterId, name: `DG-empty ${tag}` } });
  made.sections.push(section.id, empty.id);

  const admit = async (first) => {
    const r = await prisma.$transaction((tx) => admitStudentWithinTx(tx, inst.id, admin.id, {
      firstName: first, lastName: tag, email: `${tag}.${first}@digest.test`, dob: '2012-04-05', gender: 'FEMALE', sectionId: section.id, courseId: base.semester.courseId,
    }));
    made.students.push(r.student.id); made.users.push(r.user.id);
    return r.student;
  };

  try {
    const weak = await admit('Weak'); const fine = await admit('Fine'); const few = await admit('Few');
    // 10 class days: Weak present 3, Fine present 9, Few only 3 records
    for (let i = 0; i < 10; i += 1) {
      const s = await prisma.attendanceSession.create({ data: { institutionId: inst.id, sectionId: section.id, takenById: staff.id, date: new Date(Date.now() - (i + 1) * DAY), periodNumber: 1 } });
      made.sessions.push(s.id);
      const rows = [{ sessionId: s.id, studentId: weak.id, status: i < 3 ? 'PRESENT' : 'ABSENT' }, { sessionId: s.id, studentId: fine.id, status: i < 9 ? 'PRESENT' : 'ABSENT' }];
      if (i < 3) rows.push({ sessionId: s.id, studentId: few.id, status: 'ABSENT' });
      await prisma.attendanceRecord.createMany({ data: rows });
    }
    // fees: Weak 1000 overdue since 20 days, Fine 1000 not yet due
    const fee = async (st, dueIn) => {
      const a = await prisma.studentFeeAssignment.create({ data: { feeStructureId: structure.id, studentId: st.id, totalAmount: 1000, dueAmount: 1000 } });
      made.assignments.push(a.id);
      await prisma.feeInstallment.create({ data: { studentFeeAssignmentId: a.id, installmentNumber: 1, amount: 1000, dueDate: new Date(Date.now() + dueIn * DAY) } });
    };
    await fee(weak, -20); await fee(fine, 15);
    // marks: Weak fails every subject, Fine does well
    made.exam = await prisma.exam.create({ data: { institutionId: inst.id, academicYearId: year.id, name: `DG ${tag}`, examType: 'UNIT_TEST', startDate: new Date(Date.now() - 5 * DAY), endDate: new Date(Date.now() - 4 * DAY) } });
    for (const sub of subjects) {
      const sch = await prisma.examSchedule.create({ data: { examId: made.exam.id, subjectId: sub.id, courseId: base.semester.courseId, examDate: new Date(Date.now() - 5 * DAY), startTime: '10:00', endTime: '12:00', maxMarks: 100, passMarks: 35 } });
      await prisma.studentMark.createMany({ data: [{ examScheduleId: sch.id, studentId: weak.id, marksObtained: 10 }, { examScheduleId: sch.id, studentId: fine.id, marksObtained: 80 }] });
    }

    await test('flags the right student in each list, with the right numbers', async () => {
      const d = await digest.buildDigest(inst.id, { sectionIds: [section.id] });
      assert.deepStrictEqual(d.attendance.map((x) => x.name), [`Weak ${tag}`], 'only Weak is below 75% (Few has too few records to judge)');
      assert.strictEqual(d.attendance[0].percent, 30);
      assert.deepStrictEqual(d.fees.map((x) => x.name), [`Weak ${tag}`], 'the not-yet-due fee is not flagged');
      assert.strictEqual(d.fees[0].overdue, 1000);
      assert.ok(d.fees[0].overdueDays >= 19 && d.fees[0].overdueDays <= 21);
      assert.deepStrictEqual(d.marks.map((x) => x.name), [`Weak ${tag}`]);
      assert.strictEqual(d.marks[0].averagePercent, 10);
      assert.strictEqual(d.marks[0].failedSubjects.length, subjects.length);
      assert.strictEqual(d.totalFeeOverdue, 1000);
    });

    await test('a section where nobody is struggling produces an empty digest', async () => {
      const d = await digest.buildDigest(inst.id, { sectionIds: [empty.id] });
      assert.deepStrictEqual(d.counts, { attendance: 0, fees: 0, marks: 0 });
    });

    await test('a paid-up fee is no longer flagged', async () => {
      await prisma.studentFeeAssignment.update({ where: { id: made.assignments[0] }, data: { dueAmount: 0, status: 'PAID' } });
      const d = await digest.buildDigest(inst.id, { sectionIds: [section.id] });
      assert.strictEqual(d.counts.fees, 0);
      await prisma.studentFeeAssignment.update({ where: { id: made.assignments[0] }, data: { dueAmount: 1000, status: 'PENDING' } });
    });

    await test('admins get the digest once a week; the class teacher gets only their section', async () => {
      const adminIds = (await prisma.user.findMany({ where: { institutionId: inst.id, role: { in: ['INSTITUTE_ADMIN', 'PRINCIPAL'] }, status: 'ACTIVE' }, select: { id: true } })).map((u) => u.id);
      const first = await digest.sendInstitutionDigest(inst.id);
      assert.strictEqual(first.admins, adminIds.length);
      const adminNote = await prisma.notification.findFirst({ where: { userId: adminIds[0], type: 'WEEKLY_DIGEST', createdAt: { gte: started } } });
      assert.ok(/below 75%/.test(adminNote.message) && /overdue fees/.test(adminNote.message) && /low marks/.test(adminNote.message), adminNote.message);
      assert.strictEqual(adminNote.link, '/admin/reports/needs-attention');

      if (!adminIds.includes(staff.userId)) {
        assert.strictEqual(first.teachers, 1);
        const t = await prisma.notification.findFirst({ where: { userId: staff.userId, type: 'WEEKLY_DIGEST', createdAt: { gte: started } } });
        assert.ok(t.message.includes(`Weak ${tag}`), t.message);
        assert.ok(!/Arun/.test(t.message), 'the teacher hears only about their own section');
      }
      const second = await digest.sendInstitutionDigest(inst.id);
      assert.strictEqual(second.admins + second.teachers, 0, 'running again the same week sends nothing');
      assert.strictEqual(await prisma.notification.count({ where: { userId: adminIds[0], type: 'WEEKLY_DIGEST', createdAt: { gte: started } } }), 1);
    });

    await test('the automatic job fires on Monday from 8 am India time only', () => {
      assert.ok(isDigestTime(new Date('2026-11-30T02:30:00Z')), 'Mon 08:00 IST');
      assert.ok(!isDigestTime(new Date('2026-11-30T02:00:00Z')), 'Mon 07:30 IST is too early');
      assert.ok(!isDigestTime(new Date('2026-12-01T05:00:00Z')), 'Tuesday');
      assert.ok(!isDigestTime(new Date('2026-11-29T20:00:00Z')), '20:00Z Sunday is Mon 01:30 IST — too early');
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.message}`);
  } finally {
    await prisma.notification.deleteMany({ where: { type: 'WEEKLY_DIGEST', createdAt: { gte: started } } }).catch(() => {});
    await prisma.studentMark.deleteMany({ where: { studentId: { in: made.students } } }).catch(() => {});
    if (made.exam) { await prisma.examSchedule.deleteMany({ where: { examId: made.exam.id } }).catch(() => {}); await prisma.exam.delete({ where: { id: made.exam.id } }).catch(() => {}); }
    await prisma.attendanceSession.deleteMany({ where: { id: { in: made.sessions } } }).catch(() => {});
    await prisma.feeInstallment.deleteMany({ where: { studentFeeAssignmentId: { in: made.assignments } } }).catch(() => {});
    await prisma.studentFeeAssignment.deleteMany({ where: { id: { in: made.assignments } } }).catch(() => {});
    const links = await prisma.parentStudent.findMany({ where: { studentId: { in: made.students } }, select: { parentId: true, parent: { select: { userId: true } } } }).catch(() => []);
    await prisma.student.deleteMany({ where: { id: { in: made.students } } }).catch(() => {});
    await prisma.parent.deleteMany({ where: { id: { in: links.map((l) => l.parentId) } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [...made.users, ...links.map((l) => l.parent.userId)] } } }).catch(() => {});
    await prisma.section.deleteMany({ where: { id: { in: made.sections } } }).catch(() => {});
    await prisma.subject.deleteMany({ where: { id: { in: subjects.map((x) => x.id) } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { entityId: { in: made.students } } }).catch(() => {});
  }

  console.log('Weekly digest');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
