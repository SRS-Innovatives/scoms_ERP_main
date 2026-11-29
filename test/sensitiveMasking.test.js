/**
 * Sensitive fields are masked in every API response (shared/security/sensitiveFields.js): Aadhaar / bank / PAN
 * show only the last 4, religion / caste / income are hidden, other models' `category` is untouched; a masked
 * value sent back by a form never overwrites the real one; "Show" gives the full values, only within the
 * institution, and writes SENSITIVE_VIEW to the audit log. Everything it creates is removed.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { sendSuccess } = require('../shared/utils/responseFormatter');
const S = require('../shared/security/sensitiveFields');
const reveal = require('../shared/security/revealController');
const { admitStudentWithinTx } = require('../IntituteAdmin_Backend/src/controllers/studentController');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const tag = `sm${Date.now()}`;
const started = new Date();
const made = { students: [], users: [] };
const fakeRes = () => {
  const res = { locals: {}, req: { headers: {}, protocol: 'http', get: () => 'localhost' }, statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  return res;
};
const call = (handler, req) => new Promise((resolve) => {
  const res = fakeRes();
  res.json = (b) => { resolve({ status: res.statusCode, body: b }); return res; };
  handler(req, res, (error) => resolve({ error, status: error?.statusCode }));
});

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const I = inst.id;
  const adminUser = await prisma.user.findFirst({ where: { institutionId: I, role: 'INSTITUTE_ADMIN' }, select: { id: true } });
  const sec = await prisma.section.findFirst({ where: { semester: { course: { institutionId: I } } }, select: { id: true, semester: { select: { courseId: true } } } });
  const teacher = await prisma.staff.findFirst({ where: { institutionId: I, user: { email: 'teacher@dpis-delhi.edu.in' } }, select: { id: true, userId: true, bankAccountNumber: true, panNumber: true } });
  let student;
  try {
    const r = await prisma.$transaction((tx) => admitStudentWithinTx(tx, I, adminUser.id, {
      firstName: 'Lata', lastName: tag, email: `lata.${tag}@sm.test`, dob: '2012-01-01', gender: 'FEMALE', sectionId: sec.id, courseId: sec.semester.courseId,
      fatherName: 'Mohan', parentPhone: `9${String(Date.now()).slice(-9)}`, annualIncome: '2,40,000',
      aadhaarNumber: '2345 6789 0123', religion: 'Hindu', category: 'BC', subCaste: 'Nadar', bankAccountNumber: '50100234567890',
    }));
    student = r.student; made.students.push(r.student.id); made.users.push(r.user.id);

    await test('responses: Aadhaar / bank show the last 4, religion / caste / income hidden; other "category" fields untouched', async () => {
      const s = await prisma.student.findUnique({ where: { id: student.id }, include: { parents: { include: { parent: true } } } });
      const res = fakeRes();
      sendSuccess(res, { student: s, fee: { category: 'TUITION_FEE', amount: 100 } });
      const out = res.body.data;
      assert.strictEqual(out.student.aadhaarNumber, '•••• •••• 0123');
      assert.strictEqual(out.student.bankAccountNumber, '••••••7890');
      assert.deepStrictEqual([out.student.religion, out.student.category, out.student.subCaste], ['••••', '••••', '••••']);
      assert.strictEqual(out.student.parents[0].parent.annualIncome, '••••');
      assert.strictEqual(out.fee.category, 'TUITION_FEE', 'a fee category is not a caste');
      assert.ok(!JSON.stringify(res.body).includes('2345 6789'));
    });

    await test('a masked value sent back by a form never overwrites the real one; a real new value is saved', async () => {
      await prisma.student.update({ where: { id: student.id }, data: { aadhaarNumber: '•••• •••• 0123', religion: '••••', city: 'Madurai' } });
      let s = await prisma.student.findUnique({ where: { id: student.id }, select: { aadhaarNumber: true, religion: true, city: true } });
      assert.deepStrictEqual([s.aadhaarNumber, s.religion, s.city], ['2345 6789 0123', 'Hindu', 'Madurai']);
      await prisma.student.update({ where: { id: student.id }, data: { aadhaarNumber: '9876 5432 1098' } });
      s = await prisma.student.findUnique({ where: { id: student.id }, select: { aadhaarNumber: true } });
      assert.strictEqual(s.aadhaarNumber, '9876 5432 1098');
    });

    await test('"Show": the full details, recorded as SENSITIVE_VIEW; only within the institution', async () => {
      const ok = await call(reveal.studentProtected, { params: { studentId: student.id }, institutionId: I, user: { id: adminUser.id } });
      assert.strictEqual(ok.status, 200, ok.error?.message);
      assert.strictEqual(ok.body.data.aadhaarNumber, '9876 5432 1098', 'not masked here');
      assert.strictEqual(ok.body.data.religion, 'Hindu');
      assert.strictEqual(ok.body.data.parents[0].annualIncome, '2,40,000');
      const log = await prisma.auditLog.findFirst({ where: { action: 'SENSITIVE_VIEW', entityId: student.id, createdAt: { gte: started } } });
      assert.ok(log && log.userId === adminUser.id && log.newValues.fields.includes('aadhaarNumber'));
      const other = await prisma.institution.findFirst({ where: { NOT: { id: I } }, select: { id: true } });
      if (other) {
        const no = await call(reveal.studentProtected, { params: { studentId: student.id }, institutionId: other.id, user: { id: adminUser.id } });
        assert.strictEqual(no.status, 404);
      }
    });

    await test('staff: their own bank / PAN masked in the profile, in full only through "Show" (recorded)', async () => {
      await prisma.staff.update({ where: { id: teacher.id }, data: { bankAccountNumber: '33300011122299', panNumber: 'ABCDE1234F' } });
      const res = fakeRes();
      sendSuccess(res, await prisma.staff.findUnique({ where: { id: teacher.id } }));
      assert.strictEqual(res.body.data.bankAccountNumber, '••••••2299');
      assert.strictEqual(res.body.data.panNumber, '••••••234F');
      const full = await call(reveal.ownBank, { institutionId: I, user: { id: teacher.userId, staffId: teacher.id } });
      assert.strictEqual(full.body.data.panNumber, 'ABCDE1234F');
      assert.ok(await prisma.auditLog.findFirst({ where: { action: 'SENSITIVE_VIEW', entityId: teacher.id, createdAt: { gte: started } } }));
      const notStaff = await call(reveal.ownBank, { institutionId: I, user: { id: adminUser.id } });
      assert.strictEqual(notStaff.status, 403);
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    await prisma.staff.update({ where: { id: teacher.id }, data: { bankAccountNumber: teacher.bankAccountNumber, panNumber: teacher.panNumber } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { action: 'SENSITIVE_VIEW', createdAt: { gte: started } } }).catch(() => {});
    const links = await prisma.parentStudent.findMany({ where: { studentId: { in: made.students } }, select: { parentId: true, parent: { select: { userId: true } } } }).catch(() => []);
    await prisma.student.deleteMany({ where: { id: { in: made.students } } }).catch(() => {});
    await prisma.parent.deleteMany({ where: { id: { in: links.map((l) => l.parentId) } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [...made.users, ...links.map((l) => l.parent.userId)] } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { entityId: { in: made.students } } }).catch(() => {});
  }
  console.log('Sensitive fields masked in responses');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
