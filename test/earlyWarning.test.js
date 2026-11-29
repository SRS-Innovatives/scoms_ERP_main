/**
 * Student early warning (shared/students/earlyWarning.js) against the real seeded database: three throw-away
 * students in one section with planted attendance, two exams, homework, an overdue fee and discipline
 * records. Checks the score and the reasons, fees counting for the Institute Admin only, the class teacher's
 * in-app alert (once), staff scope, settings, follow-up notes, messages to parents and the history.
 * Everything it creates — and every early-warning row / setting it changes — is put back.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { Prisma } = require('@prisma/client');
const ew = require('../shared/students/earlyWarning');
const { runDue } = require('../shared/students/earlyWarningJob');
const notifications = require('../shared/utils/notifications');
const { formatClassLabel } = require('../shared/utils/classLabel');
const { admitStudentWithinTx } = require('../IntituteAdmin_Backend/src/controllers/studentController');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const DAY = 86400000;
const tag = `ew${Date.now()}`;
const started = new Date();
const ago = (days) => new Date(Date.now() - days * DAY);
const made = { students: [], users: [], sessions: [], exams: [], assignments: [], fees: [], structures: [], discipline: [] };

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const I = inst.id;
  const adminUser = await prisma.user.findFirst({ where: { institutionId: I, role: 'INSTITUTE_ADMIN' }, select: { id: true } });
  const teacher = await prisma.staff.findFirst({ where: { institutionId: I, user: { email: 'teacher@dpis-delhi.edu.in' } }, select: { id: true, userId: true } });
  const sec = await prisma.section.findFirst({ where: { semester: { course: { institutionId: I } } }, select: { id: true, name: true, classTeacherId: true, semester: { select: { courseId: true, course: { select: { name: true } } } } } });
  const otherSec = await prisma.section.findFirst({ where: { semester: { course: { institutionId: I } }, NOT: { id: sec.id } }, select: { id: true } });
  const year = await prisma.academicYear.findFirst({ where: { institutionId: I }, orderBy: { isCurrent: 'desc' }, select: { id: true } });
  const subjects = [];
  for (const name of ['Maths', 'Science']) subjects.push(await prisma.subject.create({ data: { institutionId: I, code: `${name.slice(0, 3).toUpperCase()}-${tag}`, name: `${name} ${tag}` }, select: { id: true } }));
  const settingsBefore = await prisma.institutionSettings.findUnique({ where: { institutionId: I }, select: { earlyWarning: true } });
  const risksBefore = await prisma.studentRisk.findMany({ where: { institutionId: I } });
  const realSms = notifications.sendSMSNotification;
  const smsSent = [];
  notifications.sendSMSNotification = async (o) => { smsSent.push(o); return true; };

  const admit = async (first) => {
    const r = await prisma.$transaction((tx) => admitStudentWithinTx(tx, I, adminUser.id, { firstName: first, lastName: tag, email: `${first}.${tag}@ew.test`, dob: '2012-01-01', gender: 'MALE', sectionId: sec.id, courseId: sec.semester.courseId, fatherName: `Dad ${first}`, parentPhone: `9${String(Date.now()).slice(-8)}${made.students.length}` }));
    made.students.push(r.student.id); made.users.push(r.user.id);
    const link = await prisma.parentStudent.findFirst({ where: { studentId: r.student.id }, select: { parent: { select: { userId: true } } } });
    return { id: r.student.id, parentUserId: link.parent.userId };
  };
  // attendance: n sessions (period 70+) in a window, `present` of them PRESENT for each given student
  const attendance = async (firstDayAgo, n, marks) => {
    for (let i = 0; i < n; i += 1) {
      const date = ago(firstDayAgo - i); date.setUTCHours(0, 0, 0, 0);
      // eslint-disable-next-line no-await-in-loop
      const s = await prisma.attendanceSession.create({ data: { institutionId: I, sectionId: sec.id, takenById: teacher.id, date, periodNumber: 70 + (firstDayAgo % 20) } });
      made.sessions.push(s.id);
      // eslint-disable-next-line no-await-in-loop
      await prisma.attendanceRecord.createMany({ data: marks.map(([studentId, present]) => ({ sessionId: s.id, studentId, status: i < present ? 'PRESENT' : 'ABSENT' })) });
    }
  };
  const exam = async (name, daysAgo, rows) => {
    const e = await prisma.exam.create({ data: { institutionId: I, academicYearId: year.id, name: `${name} ${tag}`, examType: 'UNIT_TEST', startDate: ago(daysAgo), endDate: ago(daysAgo) } });
    made.exams.push(e.id);
    for (const [k, sub] of subjects.entries()) {
      // eslint-disable-next-line no-await-in-loop
      const s = await prisma.examSchedule.create({ data: { examId: e.id, subjectId: sub.id, courseId: sec.semester.courseId, examDate: ago(daysAgo), startTime: '09:00', endTime: '10:00', maxMarks: 100, passMarks: 35 } });
      // eslint-disable-next-line no-await-in-loop
      await prisma.studentMark.createMany({ data: rows.map(([studentId, marks]) => ({ examScheduleId: s.id, studentId, marksObtained: marks[k] })) });
    }
  };
  const run = () => ew.computeInstitution(prisma, I, { notify: true });
  const risk = (id) => prisma.studentRisk.findUnique({ where: { studentId: id } });

  try {
    assert.ok(subjects.length === 2 && year, 'seed has subjects and an academic year');
    await prisma.section.update({ where: { id: sec.id }, data: { classTeacherId: teacher.id } });
    await prisma.institutionSettings.upsert({ where: { institutionId: I }, update: { earlyWarning: Prisma.DbNull }, create: { institutionId: I } });
    const ravi = await admit('Ravi'); const sita = await admit('Sita'); const tara = await admit('Tara');

    // Ravi: 100% → 50% attendance, failing 2 subjects after a good exam, no homework
    // Sita: 80% → 70% attendance (a small fall: no extra points), no homework, a fee 90 days overdue (admin only)
    // Tara: fine
    await attendance(48, 10, [[ravi.id, 10], [sita.id, 8], [tara.id, 10]]);
    await attendance(20, 10, [[ravi.id, 5], [sita.id, 7], [tara.id, 10]]);
    await exam('Unit 1', 50, [[ravi.id, [70, 72]], [sita.id, [60, 62]], [tara.id, [80, 82]]]);
    await exam('Unit 2', 10, [[ravi.id, [20, 30]], [sita.id, [60, 58]], [tara.id, [81, 85]]]);
    const className = formatClassLabel(sec.semester.course.name, sec.name);
    for (let i = 0; i < 3; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const a = await prisma.assignment.create({ data: { institutionId: I, staffId: teacher.id, title: `HW ${i} ${tag}`, description: 'x', subjectName: 'Maths', className, dueDate: ago(3 + i), status: 'PUBLISHED' } });
      made.assignments.push(a.id);
      // eslint-disable-next-line no-await-in-loop
      await prisma.assignmentSubmission.create({ data: { assignmentId: a.id, studentId: tara.id } });
    }
    const fs = await prisma.feeStructure.create({ data: { institutionId: I, academicYearId: year.id, name: `Fee ${tag}`, totalAmount: 5000, dueDate: ago(90) } });
    made.structures.push(fs.id);
    const fee = await prisma.studentFeeAssignment.create({ data: { feeStructureId: fs.id, studentId: sita.id, totalAmount: 5000, dueAmount: 5000 } });
    made.fees.push(fee.id);

    await test('the score: points add up, 40+ = at risk, 20+ = watch; fees never count for staff', async () => {
      const s = ew.DEFAULTS;
      const a = ew.assess([{ signal: 'ATTENDANCE', points: 20, text: 'a' }, { signal: 'HOMEWORK', points: 15, text: 'h' }, { signal: 'FEES', points: 10, text: 'f' }], s);
      assert.deepStrictEqual([a.score, a.level, a.staffScore, a.staffLevel], [45, 'AT_RISK', 35, 'WATCH']);
      assert.strictEqual(ew.assess([{ signal: 'MARKS', points: 90, text: 'm' }, { signal: 'ATTENDANCE', points: 50, text: 'a' }], s).score, 100);
      assert.strictEqual(ew.assess([], s).level, 'OK');
    });

    let first;
    await test('nightly run: Ravi at risk with the reasons in plain words; Tara (doing fine) gets no row', async () => {
      first = await run();
      const r = await risk(ravi.id);
      assert.strictEqual(r.level, 'AT_RISK');
      assert.strictEqual(r.score, 100);
      const texts = r.reasons.map((x) => x.text).join(' | ');
      assert.match(texts, /Attendance 50% in the last 30 days \(was 100%\)/);
      assert.match(texts, /Failed 2 subjects in Unit 2/);
      assert.match(texts, /Average fell from 71% \(Unit 1 \S+\) to 25% \(Unit 2/);
      assert.match(texts, /3 of 3 homework not submitted/);
      assert.strictEqual(await risk(tara.id), null);
      assert.ok(first.AT_RISK >= 1 && first.WATCH >= 1);
    });

    await test('overdue fees: Sita is "at risk" for the Institute Admin but only "watch" for teachers', async () => {
      const r = await risk(sita.id);
      assert.deepStrictEqual([r.level, r.score, r.staffLevel, r.staffScore], ['AT_RISK', 45, 'WATCH', 35]);
      assert.ok(r.reasons.some((x) => x.signal === 'FEES' && /₹5,000 overdue for 90 days/.test(x.text)));
      const adminList = await ew.listRisks(prisma, I, { admin: true }, { sectionId: sec.id });
      const staffList = await ew.listRisks(prisma, I, { admin: false, sectionIds: [sec.id] }, {});
      const a = adminList.items.find((x) => x.studentId === sita.id);
      const t = staffList.items.find((x) => x.studentId === sita.id);
      assert.strictEqual(a.level, 'AT_RISK');
      assert.strictEqual(t.level, 'WATCH');
      assert.ok(!t.reasons.some((x) => x.signal === 'FEES'), 'teachers never see fee reasons');
      assert.ok(!JSON.stringify(staffList).includes('overdue for'), 'no fee text anywhere in the staff list');
      const d = await ew.studentDetail(prisma, I, { admin: false, sectionIds: [sec.id] }, sita.id);
      assert.ok(d.risk.history.every((h) => h.s === undefined && h.l === undefined), 'staff history has no (fee-including) scores');
    });

    await test('the class teacher is told once that Ravi turned "at risk" (Sita: not — watch for staff)', async () => {
      const n = await prisma.notification.findMany({ where: { userId: teacher.userId, type: 'EARLY_WARNING', createdAt: { gte: started } } });
      assert.strictEqual(n.length, 1);
      assert.match(`${n[0].title} ${n[0].message}`, /Ravi/);
      assert.doesNotMatch(n[0].message, /Sita/);
      const again = await run();
      assert.strictEqual(again.changed, 0, 'nothing changed → nothing rewritten');
      assert.strictEqual(await prisma.notification.count({ where: { userId: teacher.userId, type: 'EARLY_WARNING', createdAt: { gte: started } } }), 1);
    });

    await test('staff scope: other sections see none of them; a student outside the class is refused', async () => {
      if (otherSec) {
        const l = await ew.listRisks(prisma, I, { admin: false, sectionIds: [otherSec.id] }, {});
        assert.ok(!l.items.some((x) => made.students.includes(x.studentId)));
        await assert.rejects(ew.studentDetail(prisma, I, { admin: false, sectionIds: [otherSec.id] }, ravi.id), /not in your class/);
      }
      const whole = await ew.listRisks(prisma, I, { admin: false, sectionIds: null }, { level: 'AT_RISK' });
      assert.ok(whole.items.some((x) => x.studentId === ravi.id) && !whole.items.some((x) => x.studentId === sita.id));
      const other = await prisma.institution.findFirst({ where: { NOT: { id: I } }, select: { id: true } });
      if (other) await assert.rejects(ew.studentDetail(prisma, other.id, { admin: true }, ravi.id), /not found/);
    });

    await test('settings: fees off → Sita back to "watch" for the admin too; limits are checked', async () => {
      await assert.rejects(ew.saveSettings(prisma, I, { watchScore: 50, riskScore: 40 }), /more points/);
      await assert.rejects(ew.saveSettings(prisma, I, { attendance: { watchPct: 60, riskPct: 70 } }), /attendance limit/);
      await ew.saveSettings(prisma, I, { fees: { on: false } });
      await run();
      assert.strictEqual((await risk(sita.id)).level, 'WATCH');
      await ew.saveSettings(prisma, I, { fees: { on: true } });
      await run();
      assert.strictEqual((await risk(sita.id)).level, 'AT_RISK');
      assert.ok((await ew.settingsOf(prisma, I)).lastRunAt);
    });

    await test('follow-up: notes with a date, "follow-up due" filter, the last action on the list', async () => {
      const who = { id: teacher.userId, name: 'Class Teacher' };
      await assert.rejects(ew.addNote(prisma, I, { admin: false, sectionIds: [sec.id] }, ravi.id, who, { action: 'NOTE' }), /Write the note/);
      await assert.rejects(ew.addNote(prisma, I, { admin: false, sectionIds: [sec.id] }, ravi.id, who, { action: 'HACK' }), /Choose what was done/);
      await ew.addNote(prisma, I, { admin: false, sectionIds: [sec.id] }, ravi.id, who, { action: 'CALLED_PARENT', note: 'Father says he was unwell', followUpAt: ago(1).toISOString() });
      const due = await ew.listRisks(prisma, I, { admin: true }, { followUpDue: true });
      const row = due.items.find((x) => x.studentId === ravi.id);
      assert.ok(row && row.lastAction.label === 'Called the parent' && row.lastAction.by === 'Class Teacher');
      assert.ok(!due.items.some((x) => x.studentId === sita.id));
      const d = await ew.studentDetail(prisma, I, { admin: true }, ravi.id);
      assert.strictEqual(d.notes[0].note, 'Father says he was unwell');
      assert.ok(d.parents.length >= 1 && d.parents[0].hasApp);
    });

    await test('messages to parents: staff in the app only; the Institute Admin can add SMS; both are logged', async () => {
      const who = { id: teacher.userId, name: 'Class Teacher' };
      await assert.rejects(ew.messageParents(prisma, I, { admin: false, sectionIds: [sec.id] }, ravi.id, who, { message: 'hi' }), /Write the message/);
      const s = await ew.messageParents(prisma, I, { admin: false, sectionIds: [sec.id] }, ravi.id, who, { message: 'Please meet the class teacher on Monday.', sms: true });
      assert.deepStrictEqual([s.inApp >= 1, s.sms], [true, 0], 'staff: no SMS even if asked');
      const got = await prisma.notification.findFirst({ where: { userId: ravi.parentUserId, type: 'SCHOOL_MESSAGE', createdAt: { gte: started } } });
      assert.ok(got && /Ravi/.test(got.title) && /Monday/.test(got.message));
      const a = await ew.messageParents(prisma, I, { admin: true }, ravi.id, { id: 'admin', name: 'Office' }, { message: 'Ravi missed many classes. Please call us.', sms: true });
      assert.strictEqual(a.sms, 1);
      assert.strictEqual(smsSent.length, 1);
      assert.strictEqual(smsSent[0].purpose, 'EARLY_WARNING');
      const logged = await prisma.studentRiskNote.count({ where: { studentId: ravi.id, action: 'MESSAGE_SENT' } });
      assert.strictEqual(logged, 2);
    });

    await test('history: Tara gets a serious incident → watch; it is removed → back to OK, both kept in history', async () => {
      const dr = await prisma.disciplineRecord.create({ data: { institutionId: I, studentId: tara.id, category: 'SEVERE', description: `test ${tag}`, incidentDate: ago(2) } });
      made.discipline.push(dr.id);
      await run();
      let r = await risk(tara.id);
      assert.deepStrictEqual([r.level, r.score], ['WATCH', 20]);
      await prisma.disciplineRecord.delete({ where: { id: dr.id } });
      await run();
      r = await risk(tara.id);
      assert.strictEqual(r.level, 'OK');
      assert.deepStrictEqual(r.history.map((h) => h.l), ['OK']); // same day → the day's entry is replaced
      const h = ew._internals.pushHistory([{ d: '2026-01-01', s: 20, l: 'WATCH' }], new Date('2026-01-05T10:00:00Z'), 0, 'OK');
      assert.deepStrictEqual(h.map((x) => x.l), ['WATCH', 'OK']);
    });

    await test('the nightly job waits until after 1 AM (IST)', async () => {
      assert.strictEqual(await runDue(new Date('2026-11-27T19:00:00Z')), 0); // 00:30 IST
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    notifications.sendSMSNotification = realSms;
    await prisma.notification.deleteMany({ where: { createdAt: { gte: started }, type: { in: ['EARLY_WARNING', 'SCHOOL_MESSAGE'] } } }).catch(() => {});
    await prisma.studentRiskNote.deleteMany({ where: { createdAt: { gte: started } } }).catch(() => {});
    await prisma.disciplineRecord.deleteMany({ where: { id: { in: made.discipline } } }).catch(() => {});
    await prisma.studentFeeAssignment.deleteMany({ where: { id: { in: made.fees } } }).catch(() => {});
    await prisma.feeStructure.deleteMany({ where: { id: { in: made.structures } } }).catch(() => {});
    await prisma.assignment.deleteMany({ where: { id: { in: made.assignments } } }).catch(() => {});
    await prisma.exam.deleteMany({ where: { id: { in: made.exams } } }).catch(() => {});
    await prisma.subject.deleteMany({ where: { id: { in: subjects.map((x) => x.id) } } }).catch((e) => console.error('subjects', e.message));
    await prisma.attendanceSession.deleteMany({ where: { id: { in: made.sessions } } }).catch(() => {});
    // early-warning rows: back exactly as they were (the runs also scored the seeded students)
    await prisma.studentRisk.deleteMany({ where: { institutionId: I } }).catch(() => {});
    if (risksBefore.length) await prisma.studentRisk.createMany({ data: risksBefore.map((r) => ({ ...r, reasons: r.reasons ?? [], history: r.history ?? undefined })) }).catch((e) => console.error('restore risks', e.message));
    await prisma.institutionSettings.update({ where: { institutionId: I }, data: { earlyWarning: settingsBefore?.earlyWarning ?? Prisma.DbNull } }).catch(() => {});
    await prisma.section.update({ where: { id: sec.id }, data: { classTeacherId: sec.classTeacherId } }).catch(() => {});
    const links = await prisma.parentStudent.findMany({ where: { studentId: { in: made.students } }, select: { parentId: true, parent: { select: { userId: true } } } }).catch(() => []);
    await prisma.student.deleteMany({ where: { id: { in: made.students } } }).catch(() => {});
    await prisma.parent.deleteMany({ where: { id: { in: links.map((l) => l.parentId) } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [...made.users, ...links.map((l) => l.parent.userId)] } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { entityId: { in: made.students } } }).catch(() => {});
  }
  console.log('Student early warning');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
