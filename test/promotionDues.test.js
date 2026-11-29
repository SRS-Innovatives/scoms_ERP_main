/**
 * Fee Policy "promotion with unpaid fees" (shared/fees/promotionDues.js + POST /students/promote)
 * against the real seeded database: three throw-away students — one owes a fee, one owes but has a
 * management dues exception, one owes nothing — promoted under ALLOW, WARN and BLOCK.
 * Everything it creates (and the policy it changes) is put back at the end.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { admitStudentWithinTx, promoteStudents } = require('../IntituteAdmin_Backend/src/controllers/studentController');
const { decidePromotion, studentsWithDues } = require('../shared/fees/promotionDues');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};

const tag = `pd${Date.now()}`;
const made = { students: [], users: [], sections: [], assignments: [], exceptions: [] };
const started = new Date();

/** Calls the real controller; resolves { status, body } (errors go through next like Express would). */
const callPromote = (inst, admin, body) => new Promise((resolve) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
  promoteStudents({ body, institutionId: inst.id, user: { id: admin.id } }, res, (err) => resolve({ status: err.statusCode || 500, body: { code: err.code, message: err.message, errors: err.errors } }));
});

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN' }, select: { id: true } });
  const base = await prisma.section.findFirst({ where: { semester: { course: { institutionId: inst.id } } }, select: { semesterId: true, semester: { select: { courseId: true } } } });
  const structure = await prisma.feeStructure.findFirst({ where: { institutionId: inst.id }, select: { id: true } });
  const policyBefore = await prisma.feePolicy.findUnique({ where: { institutionId: inst.id } }).catch(() => null);

  const from = await prisma.section.create({ data: { semesterId: base.semesterId, name: `PD-from ${tag}` } });
  const to = await prisma.section.create({ data: { semesterId: base.semesterId, name: `PD-to ${tag}` } });
  made.sections.push(from.id, to.id);

  const setRule = (promotionWithDues) => prisma.feePolicy.upsert({ where: { institutionId: inst.id }, update: { promotionWithDues }, create: { institutionId: inst.id, promotionWithDues } });
  const sectionOf = async (id) => (await prisma.student.findUnique({ where: { id }, select: { sectionId: true } })).sectionId;
  const backToStart = () => prisma.student.updateMany({ where: { id: { in: made.students } }, data: { sectionId: from.id } });

  try {
    const admit = async (first) => {
      const r = await prisma.$transaction((tx) => admitStudentWithinTx(tx, inst.id, admin.id, {
        firstName: first, lastName: tag, email: `${tag}.${first}@promo.test`, dob: '2012-04-05', gender: 'MALE', sectionId: from.id, courseId: base.semester.courseId,
      }));
      made.students.push(r.student.id); made.users.push(r.user.id);
      return r.student;
    };
    const owes = await admit('Owes'); const excused = await admit('Excused'); const clear = await admit('Clear');
    for (const s of [owes, excused]) {
      const a = await prisma.studentFeeAssignment.create({ data: { feeStructureId: structure.id, studentId: s.id, totalAmount: 5000, dueAmount: 4000, paidAmount: 1000, lateFeeCharged: 150, status: 'PARTIAL' } });
      made.assignments.push(a.id);
    }
    const ex = await prisma.feeDuesException.create({ data: { institutionId: inst.id, studentId: excused.id, reason: 'Management approval', validUntil: new Date(Date.now() + 86400000), createdById: admin.id } });
    made.exceptions.push(ex.id);
    const ids = [owes.id, excused.id, clear.id];

    await test('dues = unpaid fee + unpaid late fee; a management exception does not count as owing', async () => {
      const list = await studentsWithDues(prisma, { institutionId: inst.id, studentIds: ids });
      assert.deepStrictEqual(list.map((x) => x.studentId), [owes.id]);
      assert.strictEqual(list[0].due, 4150);
    });

    await test('another institution cannot see these students\' dues', async () => {
      const other = await prisma.institution.findFirst({ where: { NOT: { id: inst.id } }, select: { id: true } });
      if (other) assert.deepStrictEqual(await studentsWithDues(prisma, { institutionId: other.id, studentIds: ids }), []);
    });

    await test('ALLOW promotes everyone without asking', async () => {
      await setRule('ALLOW');
      const r = await callPromote(inst, admin, { studentIds: ids, targetSectionId: to.id });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(r.body.data.promotedCount, 3);
      await backToStart();
    });

    await test('WARN asks first (409 with who owes what) and moves nobody', async () => {
      await setRule('WARN');
      const r = await callPromote(inst, admin, { studentIds: ids, targetSectionId: to.id });
      assert.strictEqual(r.status, 409);
      assert.strictEqual(r.body.code, 'PROMOTION_DUES');
      assert.strictEqual(r.body.errors.rule, 'WARN');
      assert.deepStrictEqual(r.body.errors.students.map((s) => s.name), [`Owes ${tag}`]);
      for (const id of ids) assert.strictEqual(await sectionOf(id), from.id);
    });

    await test('WARN + "promote everyone" moves all three and records the student who owes in the audit log', async () => {
      const r = await callPromote(inst, admin, { studentIds: ids, targetSectionId: to.id, duesAction: 'CONFIRM' });
      assert.strictEqual(r.body.data.promotedCount, 3);
      const log = await prisma.auditLog.findFirst({ where: { institutionId: inst.id, action: 'PROMOTE_WITH_DUES', createdAt: { gte: started } }, orderBy: { createdAt: 'desc' } });
      assert.ok(log && log.newValues.students.length === 1 && log.newValues.students[0].studentId === owes.id);
      await backToStart();
    });

    await test('"promote only the others" leaves the student who owes behind', async () => {
      const r = await callPromote(inst, admin, { studentIds: ids, targetSectionId: to.id, duesAction: 'SKIP' });
      assert.strictEqual(r.body.data.promotedCount, 2);
      assert.deepStrictEqual(r.body.data.heldBack.map((h) => h.studentId), [owes.id]);
      assert.strictEqual(await sectionOf(owes.id), from.id);
      assert.strictEqual(await sectionOf(clear.id), to.id);
      assert.strictEqual(await sectionOf(excused.id), to.id, 'the excused student moves up');
      await backToStart();
    });

    await test('BLOCK refuses "promote everyone" without an override', async () => {
      await setRule('BLOCK');
      const r = await callPromote(inst, admin, { studentIds: ids, targetSectionId: to.id, duesAction: 'CONFIRM' });
      assert.strictEqual(r.status, 409);
      assert.strictEqual(r.body.errors.rule, 'BLOCK');
      assert.strictEqual(await sectionOf(owes.id), from.id);
    });

    await test('BLOCK override needs a real reason, and the reason is recorded', async () => {
      const weak = await callPromote(inst, admin, { studentIds: ids, targetSectionId: to.id, duesAction: 'OVERRIDE', overrideReason: 'ok' });
      assert.strictEqual(weak.status, 409);
      assert.strictEqual(await sectionOf(owes.id), from.id);
      const r = await callPromote(inst, admin, { studentIds: ids, targetSectionId: to.id, duesAction: 'OVERRIDE', overrideReason: 'Principal approved, pays by June' });
      assert.strictEqual(r.body.data.promotedCount, 3);
      const log = await prisma.auditLog.findFirst({ where: { institutionId: inst.id, action: 'PROMOTE_DUES_OVERRIDE', createdAt: { gte: started } } });
      assert.strictEqual(log.newValues.reason, 'Principal approved, pays by June');
      await backToStart();
    });

    await test('nobody owing → no question asked even under BLOCK', async () => {
      const d = await decidePromotion(prisma, { institutionId: inst.id, studentIds: [clear.id, excused.id], policy: { promotionWithDues: 'BLOCK' } });
      assert.strictEqual(d.needsDecision, null);
      assert.strictEqual(d.promoteIds.length, 2);
    });

    await test('a paid-up fee no longer holds anyone back', async () => {
      await prisma.studentFeeAssignment.update({ where: { id: made.assignments[0] }, data: { dueAmount: 0, paidAmount: 5000, lateFeePaid: 150, status: 'PAID' } });
      const d = await decidePromotion(prisma, { institutionId: inst.id, studentIds: ids, policy: { promotionWithDues: 'BLOCK' } });
      assert.strictEqual(d.needsDecision, null);
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.message}`);
  } finally {
    if (policyBefore) await prisma.feePolicy.update({ where: { institutionId: inst.id }, data: { promotionWithDues: policyBefore.promotionWithDues } }).catch(() => {});
    else await prisma.feePolicy.delete({ where: { institutionId: inst.id } }).catch(() => {});
    await prisma.feeDuesException.deleteMany({ where: { id: { in: made.exceptions } } }).catch(() => {});
    const all = await prisma.studentFeeAssignment.findMany({ where: { studentId: { in: made.students } }, select: { id: true } }).catch(() => []);
    const aIds = [...new Set([...made.assignments, ...all.map((a) => a.id)])];
    await prisma.feeInstallment.deleteMany({ where: { studentFeeAssignmentId: { in: aIds } } }).catch(() => {});
    await prisma.studentFeeItem.deleteMany({ where: { studentFeeAssignmentId: { in: aIds } } }).catch(() => {});
    await prisma.studentFeeAssignment.deleteMany({ where: { id: { in: aIds } } }).catch(() => {});
    const links = await prisma.parentStudent.findMany({ where: { studentId: { in: made.students } }, select: { parentId: true, parent: { select: { userId: true } } } }).catch(() => []);
    await prisma.student.deleteMany({ where: { id: { in: made.students } } }).catch(() => {});
    await prisma.parent.deleteMany({ where: { id: { in: links.map((l) => l.parentId) } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [...made.users, ...links.map((l) => l.parent.userId)] } } }).catch(() => {});
    await prisma.section.deleteMany({ where: { id: { in: made.sections } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { createdAt: { gte: started }, OR: [{ entityId: { in: made.students } }, { action: { in: ['PROMOTE_WITH_DUES', 'PROMOTE_DUES_OVERRIDE'] } }] } }).catch(() => {});
  }

  console.log('Promotion with unpaid fees');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
