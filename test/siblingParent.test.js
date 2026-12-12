/**
 * One parent, several children (IntituteAdmin studentController admitStudentWithinTx):
 *   - a brother / sister admitted with the same parent phone is linked to the parent's EXISTING account
 *     (no second parent login, no new password) and the parent's app lists both children;
 *   - a parent phone that already signs in to a parent account in ANOTHER school can't be a second login
 *     (mobile is unique everywhere): the new parent account signs in with its email, the phone is kept on the
 *     parent record for SMS, and nothing is linked across schools.
 * Uses the demo school; everything it creates is removed.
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
const PHONE = `9${String(Date.now()).slice(-9)}`; // a 10-digit number nobody has

(async () => {
  const app = require('../server/app');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    const r = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN', status: 'ACTIVE' } });
  const ADM = generateAccessToken({ id: admin.id, email: admin.email, role: admin.role, institutionId: admin.institutionId });
  const studentIds = [];
  const extraUserIds = [];
  const admit = async (firstName, phone, extra = {}) => {
    const r = await call('POST', '/api/v1/admin/students/admission', ADM, {
      firstName, lastName: `Sib${RUN}`, dob: '2015-04-01', gender: 'MALE', email: `${firstName.toLowerCase()}.${RUN}@example.com`,
      fatherName: `Ramesh ${RUN}`, parentPhone: phone, ...extra,
    });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    studentIds.push(r.body.data.student.id);
    return r.body.data;
  };

  try {
    await test('a brother admitted with the same parent phone is linked to the parent\'s existing account', async () => {
      const first = await admit('Arjun', PHONE);
      assert.ok(first.login.parent, 'the first child creates the parent login');
      assert.ok(!first.parentLinked);
      // the same number written differently still matches
      const second = await admit('Meera', `+91 ${PHONE.slice(0, 5)} ${PHONE.slice(5)}`);
      assert.ok(second.parentLinked, JSON.stringify(second));
      assert.strictEqual(second.parentLinked.loginId, PHONE);
      assert.ok(!second.login.parent, 'no second parent login and no new password');

      const parents = await prisma.user.findMany({ where: { mobile: PHONE }, select: { id: true, role: true, parent: { select: { id: true, _count: { select: { students: true } } } } } });
      assert.strictEqual(parents.length, 1);
      assert.strictEqual(parents[0].role, 'PARENT');
      assert.strictEqual(parents[0].parent._count.students, 2);

      // the parent's app lists both children
      const pu = await prisma.user.findUnique({ where: { id: parents[0].id } });
      const PAR = generateAccessToken({ id: pu.id, email: pu.email, role: pu.role, institutionId: pu.institutionId, parentId: parents[0].parent.id });
      const kids = await call('GET', '/api/v1/student/parent/children', PAR);
      assert.strictEqual(kids.status, 200, JSON.stringify(kids.body));
      assert.deepStrictEqual(kids.body.data.map((k) => k.firstName).sort(), ['Arjun', 'Meera']);
    });

    await test('a phone that signs in to a parent account in another school → this parent signs in with the email', async () => {
      const other = await prisma.institution.findFirst({ where: { id: { not: inst.id } }, select: { id: true } });
      if (!other) { results.push('       (skipped — only one school in this database)'); return; }
      const phone2 = `8${String(Date.now()).slice(-9)}`;
      const elsewhere = await prisma.user.create({ data: { institutionId: other.id, mobile: phone2, email: `other.parent.${RUN}@example.com`, password: 'x', role: 'PARENT', status: 'ACTIVE' } });
      extraUserIds.push(elsewhere.id);
      await prisma.parent.create({ data: { userId: elsewhere.id, fatherName: 'Elsewhere' } });

      const r = await admit('Kavin', phone2, { parentEmail: `kavin.dad.${RUN}@example.com` });
      assert.ok(!r.parentLinked, 'never linked across schools');
      assert.strictEqual(r.login.parent.phoneUsedElsewhere, true);
      assert.strictEqual(r.login.parent.loginId, `kavin.dad.${RUN}@example.com`);
      const link = await prisma.parentStudent.findFirst({ where: { studentId: r.student.id }, select: { parent: { select: { fatherPhone: true, user: { select: { mobile: true, institutionId: true } } } } } });
      assert.strictEqual(link.parent.user.mobile, null);
      assert.strictEqual(link.parent.user.institutionId, inst.id);
      assert.strictEqual(link.parent.fatherPhone, phone2, 'the phone is kept for SMS');
    });

    await test('a new family with a new phone still gets its own parent login', async () => {
      const phone3 = `7${String(Date.now()).slice(-9)}`;
      const r = await admit('Diya', phone3, { fatherName: `Suresh ${RUN}` });
      assert.ok(!r.parentLinked);
      assert.strictEqual(r.login.parent.loginId, phone3);
      assert.ok(!r.login.parent.phoneUsedElsewhere);
    });
  } finally {
    // the students, then any parent account left with no children, then the made-up other-school parent
    const links = await prisma.parentStudent.findMany({ where: { studentId: { in: studentIds } }, select: { parent: { select: { id: true, userId: true } } } });
    const studentUsers = await prisma.student.findMany({ where: { id: { in: studentIds } }, select: { userId: true } });
    await prisma.feeAssignment?.deleteMany?.({ where: { studentId: { in: studentIds } } }).catch(() => {});
    await prisma.studentFeeAssignment.deleteMany({ where: { studentId: { in: studentIds } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { entityId: { in: studentIds } } }).catch(() => {});
    await prisma.student.deleteMany({ where: { id: { in: studentIds } } });
    await prisma.user.deleteMany({ where: { id: { in: studentUsers.map((s) => s.userId) } } }).catch((e) => console.error('cleanup students', e.message));
    const parentUserIds = [...new Set([...links.map((l) => l.parent.userId), ...extraUserIds])];
    await prisma.parent.deleteMany({ where: { userId: { in: parentUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: parentUserIds } } }).catch((e) => console.error('cleanup parents', e.message));
    server.close();
    await prisma.$disconnect();
    console.log(`siblingParent\n${results.join('\n')}`);
    process.exit(failures ? 1 : 0);
  }
})();
