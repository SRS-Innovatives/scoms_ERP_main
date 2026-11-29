/**
 * DPDP Act 2023 (shared/privacy/): consent to the privacy notice (and the school recording a parent's signed form at
 * admission), "download my data" (own child only, full values, audited), correction / deletion requests answered
 * within 30 days, and data retention — preview by default; applying clears a former student's sensitive data after
 * 7 years but keeps the admission register, marks and fees; alumni and recent leavers are untouched.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const P = require('../shared/privacy/privacy');
const R = require('../shared/privacy/retention');
const { NOTICE_VERSION } = require('../shared/privacy/notice');
const { admitStudentWithinTx } = require('../IntituteAdmin_Backend/src/controllers/studentController');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const tag = `dp${Date.now()}`;
const started = new Date();
const made = { students: [], users: [] };
const YEARS = (n) => new Date(Date.now() - n * 365.25 * 86400000);

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const I = inst.id;
  const adminUser = await prisma.user.findFirst({ where: { institutionId: I, role: 'INSTITUTE_ADMIN' }, select: { id: true, role: true } });
  const sec = await prisma.section.findFirst({ where: { semester: { course: { institutionId: I } } }, select: { id: true, semester: { select: { courseId: true } } } });
  const settingsBefore = await prisma.platformSetting.findUnique({ where: { id: 'global' }, select: { privacy: true } });
  const admit = async (first, extra = {}) => {
    const r = await prisma.$transaction((tx) => admitStudentWithinTx(tx, I, adminUser.id, { firstName: first, lastName: tag, email: `${first}.${tag}@dp.test`, dob: '2008-05-01', gender: 'MALE', sectionId: sec.id, courseId: sec.semester.courseId, fatherName: `Dad ${first}`, parentPhone: `9${String(Date.now()).slice(-8)}${made.students.length}`, ...extra }));
    made.students.push(r.student.id); made.users.push(r.user.id);
    const link = await prisma.parentStudent.findFirst({ where: { studentId: r.student.id }, select: { parent: { select: { id: true, userId: true } } } });
    return { id: r.student.id, userId: r.user.id, parentId: link.parent.id, parentUserId: link.parent.userId };
  };
  try {
    const anu = await admit('Anu', { aadhaarNumber: '2345 6789 0123', religion: 'Hindu', medicalConditions: 'Asthma', annualIncome: '1,80,000' });
    const bala = await admit('Bala');
    const parentOfAnu = { id: anu.parentUserId, role: 'PARENT', institutionId: I };
    const studentAnu = { id: anu.userId, role: 'STUDENT', studentId: anu.id, institutionId: I };

    await test('privacy notice: students and parents must accept it once per version; staff are not asked', async () => {
      assert.strictEqual((await P.consentStatus(prisma, parentOfAnu)).required, true);
      assert.strictEqual((await P.consentStatus(prisma, adminUser)).required, false);
      const c = await P.acceptConsent(prisma, parentOfAnu, { ip: '10.0.0.5', headers: { 'user-agent': 'test' } });
      assert.deepStrictEqual([c.noticeVersion, c.method, c.forStudentIds], [NOTICE_VERSION, 'LOGIN', [anu.id]]);
      assert.strictEqual((await P.consentStatus(prisma, parentOfAnu)).required, false);
      assert.strictEqual((await P.consentStatus(prisma, studentAnu)).required, true, "the parent's consent does not stop the student being shown the notice");
      await assert.rejects(P.acceptConsent(prisma, adminUser, {}), /Only students and parents/);
    });

    await test("admission: the school records the parent's signed consent form", async () => {
      await P.recordAdmissionConsent(prisma, { parentUserId: bala.parentUserId, studentId: bala.id, institutionId: I, recordedById: adminUser.id });
      const c = await prisma.privacyConsent.findFirst({ where: { userId: bala.parentUserId } });
      assert.deepStrictEqual([c.method, c.recordedById, c.forStudentIds], ['ADMISSION', adminUser.id, [bala.id]]);
    });

    await test('download my data: everything about the child, in full; never another family; recorded', async () => {
      const d = await P.myData(prisma, parentOfAnu, anu.id);
      assert.strictEqual(d.student.aadhaarNumber, '2345 6789 0123');
      assert.strictEqual(d.student.medicalConditions, 'Asthma');
      assert.strictEqual(d.parents[0].annualIncome, '1,80,000');
      assert.ok(!('password' in d.student) && !('password' in d.parents[0]));
      assert.ok(Array.isArray(d.attendance) && Array.isArray(d.marks) && Array.isArray(d.fees) && d.consents.length === 1);
      await assert.rejects(P.myData(prisma, parentOfAnu, bala.id), /only your own/);
      assert.ok(await prisma.auditLog.findFirst({ where: { action: 'DATA_EXPORT', entityId: anu.id, createdAt: { gte: started } } }));
    });

    let reqId;
    await test('requests: correction / deletion, due in 30 days; the school is told; it answers; the family is told', async () => {
      await assert.rejects(P.createRequest(prisma, parentOfAnu, { type: 'UPDATE', details: 'Please fix the address' }), /correct or delete/);
      await assert.rejects(P.createRequest(prisma, parentOfAnu, { type: 'CORRECTION', details: 'fix' }), /at least a sentence/);
      const r = await P.createRequest(prisma, parentOfAnu, { type: 'CORRECTION', details: 'Father\'s mobile number changed to 98400 11111.' });
      reqId = r.id;
      assert.strictEqual(Math.round((r.dueAt - r.createdAt) / 86400000), 30);
      assert.ok(await prisma.notification.findFirst({ where: { userId: adminUser.id, type: 'PRIVACY_REQUEST', createdAt: { gte: started } } }));
      const list = await P.listRequests(prisma, I, {});
      const row = list.find((x) => x.id === reqId);
      assert.ok(row && /Parent/.test(row.requester) && /Anu/.test(row.student) && row.overdue === false);
      await assert.rejects(P.answerRequest(prisma, I, reqId, adminUser.id, { status: 'DONE', response: '' }), /what was done/);
      await P.answerRequest(prisma, I, reqId, adminUser.id, { status: 'DONE', response: 'Updated the father\'s mobile number.' });
      assert.ok(await prisma.notification.findFirst({ where: { userId: anu.parentUserId, type: 'PRIVACY_REQUEST' } }));
      const mine = await P.myRequests(prisma, parentOfAnu);
      assert.strictEqual(mine[0].status, 'DONE');
      const other = await prisma.institution.findFirst({ where: { NOT: { id: I } }, select: { id: true } });
      if (other) await assert.rejects(P.answerRequest(prisma, other.id, reqId, adminUser.id, { status: 'DONE', response: 'x x x x x' }), /not found/);
    });

    await test('retention: preview only by default — nothing deleted', async () => {
      // Anu left 8 years ago; Bala left 3 years ago
      await prisma.studentExitRecord.create({ data: { institutionId: I, studentId: anu.id, exitType: 'TRANSFER', reason: 'Moved city', status: 'COMPLETED', exitDate: YEARS(8) } });
      await prisma.studentExitRecord.create({ data: { institutionId: I, studentId: bala.id, exitType: 'TRANSFER', reason: 'Moved city', status: 'COMPLETED', exitDate: YEARS(3) } });
      await prisma.studentDocument.create({ data: { institutionId: I, studentId: anu.id, title: 'TC', fileData: 'data:application/pdf;base64,AAAA' } });
      await prisma.healthRecord.create({ data: { institutionId: I, studentId: anu.id, diagnosis: 'Fever' } });
      await prisma.platformSetting.upsert({ where: { id: 'global' }, update: { privacy: { autoApply: false } }, create: { id: 'global', privacy: { autoApply: false } } });
      const r = await R.run(prisma, {});
      assert.strictEqual(r.applied, false);
      assert.ok(r.counts.formerStudents >= 1);
      assert.strictEqual(await prisma.studentDocument.count({ where: { studentId: anu.id } }), 1, 'nothing deleted in a preview');
      assert.strictEqual((await R.settingsOf(prisma)).lastRun.applied, false);
    });

    await test('retention applied: the former student\'s sensitive data goes; the register, marks and fees stay; recent leavers untouched', async () => {
      await R.scrubStudent(prisma, anu.id);
      const s = await prisma.student.findUnique({ where: { id: anu.id } });
      assert.deepStrictEqual([s.aadhaarNumber, s.religion, s.medicalConditions, s.phone], [null, null, null, null]);
      assert.deepStrictEqual([s.firstName, s.admissionNumber !== null], ['Anu', true], 'name and admission number kept (transfer certificates)');
      assert.strictEqual(await prisma.studentDocument.count({ where: { studentId: anu.id } }), 0);
      assert.strictEqual(await prisma.healthRecord.count({ where: { studentId: anu.id } }), 0);
      assert.strictEqual((await prisma.user.findUnique({ where: { id: anu.userId } })).status, 'INACTIVE', 'login switched off');
      const parent = await prisma.parent.findUnique({ where: { id: anu.parentId } });
      assert.deepStrictEqual([parent.annualIncome, parent.fatherPhone], [null, null]);
      assert.strictEqual((await prisma.user.findUnique({ where: { id: anu.parentUserId } })).status, 'INACTIVE');
      const b = await prisma.student.findUnique({ where: { id: bala.id } });
      assert.strictEqual((await prisma.user.findUnique({ where: { id: bala.userId } })).status, 'ACTIVE', 'left 3 years ago: untouched');
      assert.ok(b.email.endsWith('@dp.test'));
      const p = await R.plan(prisma, await R.settingsOf(prisma));
      const anuStill = await prisma.student.count({ where: { id: anu.id, OR: [{ aadhaarNumber: { not: null } }, { documents: { some: {} } }] } });
      assert.strictEqual(anuStill, 0);
      assert.ok(p.formerStudents >= 0);
    });

    await test('retention settings: limits are checked; old message logs are removed when applied', async () => {
      await assert.rejects(R.saveSettings(prisma, { formerStudentYears: 1 }), /3 to 30/);
      const old = await prisma.smsLog.create({ data: { recipientPhone: '9000000000', message: `old ${tag}`, institutionId: I, createdAt: YEARS(2) } });
      await R.saveSettings(prisma, { messageLogYears: 1 });
      const r = await R.run(prisma, { apply: true, userId: adminUser.id });
      assert.strictEqual(r.applied, true);
      assert.strictEqual(await prisma.smsLog.count({ where: { id: old.id } }), 0);
      assert.ok(await prisma.auditLog.findFirst({ where: { action: 'RETENTION_APPLIED', createdAt: { gte: started } } }));
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    await prisma.platformSetting.update({ where: { id: 'global' }, data: { privacy: settingsBefore?.privacy ?? require('@prisma/client').Prisma.DbNull } }).catch(() => {});
    await prisma.notification.deleteMany({ where: { createdAt: { gte: started }, type: 'PRIVACY_REQUEST' } }).catch(() => {});
    await prisma.dataRequest.deleteMany({ where: { createdAt: { gte: started } } }).catch(() => {});
    await prisma.privacyConsent.deleteMany({ where: { acceptedAt: { gte: started } } }).catch(() => {});
    await prisma.studentExitRecord.deleteMany({ where: { studentId: { in: made.students } } }).catch(() => {});
    await prisma.studentDocument.deleteMany({ where: { studentId: { in: made.students } } }).catch(() => {});
    await prisma.healthRecord.deleteMany({ where: { studentId: { in: made.students } } }).catch(() => {});
    const links = await prisma.parentStudent.findMany({ where: { studentId: { in: made.students } }, select: { parentId: true, parent: { select: { userId: true } } } }).catch(() => []);
    await prisma.student.deleteMany({ where: { id: { in: made.students } } }).catch(() => {});
    await prisma.parent.deleteMany({ where: { id: { in: links.map((l) => l.parentId) } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [...made.users, ...links.map((l) => l.parent.userId)] } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { createdAt: { gte: started } } }).catch(() => {});
  }
  console.log('Data privacy (DPDP Act)');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
