/**
 * Fee Policy "carry forward unpaid fees" (shared/fees/carryForward.js) against the real seeded database.
 * Builds its own two academic years (2001 → 2002), an old-year fee with two heads, two instalments, a
 * part payment and a late fee, then checks that moving it: closes the old fee as CARRIED_FORWARD (never
 * a discount — scholarship / concession figures untouched), opens one arrears fee in the new year, keeps
 * heads and instalments consistent, runs only once, respects the late-fee switch and other schools, and
 * that promotion into the new year does it automatically. Everything it creates is removed at the end.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { admitStudentWithinTx, promoteStudents } = require('../IntituteAdmin_Backend/src/controllers/studentController');
const { planCarryForward, applyCarryForward, ARREARS_NAME } = require('../shared/fees/carryForward');
const { applyToAssignment } = require('../shared/fees/feePolicy');
const { concessionHeadroom } = require('../shared/fees/concession');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const near = (a, b, label) => assert.ok(Math.abs(a - b) < 0.01, `${label}: expected ${b}, got ${a}`);

const tag = `cf${Date.now()}`;
const made = { students: [], users: [], years: [], semesters: [], sections: [], structures: [], heads: [] };
const started = new Date();

const callPromote = (inst, admin, body) => new Promise((resolve) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
  promoteStudents({ body, institutionId: inst.id, user: { id: admin.id } }, res, (err) => resolve({ status: err.statusCode || 500, body: { code: err.code, message: err.message } }));
});

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN' }, select: { id: true } });
  const course = await prisma.course.findFirst({ where: { institutionId: inst.id }, select: { id: true } });
  const policyBefore = await prisma.feePolicy.findUnique({ where: { institutionId: inst.id } });

  try {
    const oldYear = await prisma.academicYear.create({ data: { institutionId: inst.id, yearName: `Old ${tag}`, startDate: new Date('2001-04-01'), endDate: new Date('2002-03-31') } });
    const newYear = await prisma.academicYear.create({ data: { institutionId: inst.id, yearName: `New ${tag}`, startDate: new Date('2002-04-01'), endDate: new Date('2003-03-31') } });
    made.years.push(oldYear.id, newYear.id);
    const semOld = await prisma.semester.create({ data: { courseId: course.id, academicYearId: oldYear.id, name: `T ${tag}`, semesterNumber: 901 } });
    const semNew = await prisma.semester.create({ data: { courseId: course.id, academicYearId: newYear.id, name: `T ${tag}`, semesterNumber: 902 } });
    made.semesters.push(semOld.id, semNew.id);
    const secOld = await prisma.section.create({ data: { semesterId: semOld.id, name: `Old ${tag}` } });
    const secNew = await prisma.section.create({ data: { semesterId: semNew.id, name: `New ${tag}` } });
    made.sections.push(secOld.id, secNew.id);
    const tuition = await prisma.feeHead.create({ data: { institutionId: inst.id, name: `Tuition ${tag}`, code: `T${Date.now()}`.slice(0, 14) } });
    const bus = await prisma.feeHead.create({ data: { institutionId: inst.id, name: `Bus ${tag}`, code: `B${Date.now()}`.slice(0, 14) } });
    made.heads.push(tuition.id, bus.id);
    const structure = await prisma.feeStructure.create({ data: { institutionId: inst.id, academicYearId: oldYear.id, name: `Annual ${tag}`, totalAmount: 5000, dueDate: new Date('2001-06-30'), status: 'PUBLISHED' } });
    made.structures.push(structure.id);

    const admit = async (first) => {
      const r = await prisma.$transaction((tx) => admitStudentWithinTx(tx, inst.id, admin.id, {
        firstName: first, lastName: tag, email: `${tag}.${first}@cf.test`, dob: '2010-04-05', gender: 'FEMALE', sectionId: secOld.id, courseId: course.id,
      }));
      made.students.push(r.student.id); made.users.push(r.user.id);
      return r.student;
    };
    /** 5000 fee (Tuition 4000 + Bus 1000), two instalments of 2500, ₹1000 paid, ₹150 late fee charged. */
    const oldFee = async (student) => {
      const a = await prisma.studentFeeAssignment.create({ data: { feeStructureId: structure.id, studentId: student.id, totalAmount: 5000, dueAmount: 5000, lateFeeCharged: 150 } });
      await prisma.studentFeeItem.createMany({ data: [
        { studentFeeAssignmentId: a.id, feeHeadId: tuition.id, feeHeadName: 'Tuition', amount: 4000, dueAmount: 4000 },
        { studentFeeAssignmentId: a.id, feeHeadId: bus.id, feeHeadName: 'Bus', amount: 1000, dueAmount: 1000 },
      ] });
      await prisma.feeInstallment.createMany({ data: [
        { studentFeeAssignmentId: a.id, installmentNumber: 1, amount: 2500, dueDate: new Date('2001-06-30') },
        { studentFeeAssignmentId: a.id, installmentNumber: 2, amount: 2500, dueDate: new Date('2001-12-31') },
      ] });
      const pay = await prisma.feePayment.create({ data: { institutionId: inst.id, studentId: student.id, studentFeeAssignmentId: a.id, amountPaid: 1000 } });
      await prisma.$transaction((tx) => applyToAssignment(tx, { assignmentId: a.id, paymentId: pay.id, amount: 1000 }));
      // a late fee that the late-fee job would not recompute here (structure has no per-day rate) — keep it as charged
      return a;
    };

    const asha = await admit('Asha');
    const feeA = await oldFee(asha);

    await test('the preview shows what would move and changes nothing', async () => {
      const plan = await planCarryForward(prisma, { institutionId: inst.id, toYearId: newYear.id });
      const mine = plan.students.find((s) => s.studentId === asha.id);
      assert.ok(mine, 'Asha is in the plan');
      near(mine.total, 4150, 'balance 4000 + late fee 150');
      const a = await prisma.studentFeeAssignment.findUnique({ where: { id: feeA.id } });
      near(a.dueAmount, 4000, 'still due after the preview');
      near(a.carriedForwardAmount, 0, 'nothing carried by a preview');
    });

    await test('another school cannot see or move these fees', async () => {
      const other = await prisma.institution.findFirst({ where: { NOT: { id: inst.id } }, select: { id: true } });
      if (!other) return;
      const plan = await planCarryForward(prisma, { institutionId: other.id, toYearId: newYear.id });
      assert.strictEqual(plan.toYear, null, 'another school cannot even name this year');
    });

    let arrearsId;
    await test('moving closes the old fee as CARRIED_FORWARD — not paid, not a discount', async () => {
      const r = await applyCarryForward(prisma, { institutionId: inst.id, toYearId: newYear.id, studentIds: [asha.id], userId: admin.id });
      assert.strictEqual(r.count, 1, JSON.stringify(r.skipped));
      near(r.total, 4150, 'moved');
      const a = await prisma.studentFeeAssignment.findUnique({ where: { id: feeA.id } });
      near(a.dueAmount, 0, 'old due');
      near(a.carriedForwardAmount, 4000, 'old carried');
      near(a.discountAmount, 0, 'discount untouched');
      near(a.paidAmount, 1000, 'payment untouched');
      assert.strictEqual(a.status, 'CARRIED_FORWARD');
      near(a.lateFeeWaived, 150, 'late fee moved off the old fee');
      assert.ok(a.carriedForwardToId && a.carriedForwardAt);
      arrearsId = a.carriedForwardToId;
      const entry = await prisma.lateFeeEntry.findFirst({ where: { studentFeeAssignmentId: a.id, type: 'WAIVER' } });
      assert.ok(/Carried forward to/.test(entry.reason), entry.reason);
    });

    await test('the old fee\'s heads and instalments still add up', async () => {
      const items = await prisma.studentFeeItem.findMany({ where: { studentFeeAssignmentId: feeA.id }, orderBy: { createdAt: 'asc' } });
      near(items.reduce((s, i) => s + i.dueAmount, 0), 0, 'head dues');
      near(items.reduce((s, i) => s + i.carriedForwardAmount, 0), 4000, 'head carried');
      near(items.reduce((s, i) => s + i.discountAmount, 0), 0, 'head discounts');
      near(items.reduce((s, i) => s + i.paidAmount, 0), 1000, 'head paid');
      items.forEach((i) => near(i.amount, i.discountAmount + i.carriedForwardAmount + i.paidAmount + i.dueAmount, `${i.feeHeadName} adds up`));
      const inst2 = await prisma.feeInstallment.findMany({ where: { studentFeeAssignmentId: feeA.id }, orderBy: { installmentNumber: 'asc' } });
      near(inst2.reduce((s, i) => s + i.amount, 0), 1000, 'instalments now cover only what was paid');
      near(inst2.reduce((s, i) => s + Math.max(0, i.amount - i.paidAmount), 0), 0, 'no instalment is left open');
    });

    await test('one arrears fee in the new year, one line per old fee, never auto-assigned', async () => {
      const arrears = await prisma.studentFeeAssignment.findUnique({ where: { id: arrearsId }, include: { feeStructure: true, items: true } });
      assert.strictEqual(arrears.studentId, asha.id);
      assert.strictEqual(arrears.feeStructure.name, ARREARS_NAME);
      assert.strictEqual(arrears.feeStructure.academicYearId, newYear.id);
      assert.strictEqual(arrears.feeStructure.status, 'ARCHIVED', 'fee rules only ever auto-assign PUBLISHED structures');
      near(arrears.totalAmount, 4150, 'arrears total');
      near(arrears.dueAmount, 4150, 'arrears due');
      assert.strictEqual(arrears.items.length, 1);
      assert.ok(arrears.items[0].feeHeadName.includes(`Arrears Old ${tag}`) && arrears.items[0].feeHeadName.includes('late fee'), arrears.items[0].feeHeadName);
      const log = await prisma.auditLog.findFirst({ where: { action: 'FEES_CARRIED_FORWARD', entityId: asha.id } });
      near(log.newValues.total, 4150, 'audit');
    });

    await test('the moved fee never shows up as a scholarship or concession', async () => {
      const scholarships = await prisma.studentFeeAssignment.count({ where: { id: { in: [feeA.id, arrearsId] }, discountAmount: { gt: 0 } } });
      assert.strictEqual(scholarships, 0);
      const a = await prisma.studentFeeAssignment.findUnique({ where: { id: feeA.id } });
      near(concessionHeadroom(a), 1000, 'only the paid part of the old fee is left to concede');
    });

    await test('running it again moves nothing more', async () => {
      const r = await applyCarryForward(prisma, { institutionId: inst.id, toYearId: newYear.id, studentIds: [asha.id], userId: admin.id });
      assert.strictEqual(r.count, 0);
      const arrears = await prisma.studentFeeAssignment.findUnique({ where: { id: arrearsId } });
      near(arrears.totalAmount, 4150, 'unchanged');
    });

    await test('the arrears fee is paid like any other fee', async () => {
      const pay = await prisma.feePayment.create({ data: { institutionId: inst.id, studentId: asha.id, studentFeeAssignmentId: arrearsId, amountPaid: 150 } });
      await prisma.$transaction((tx) => applyToAssignment(tx, { assignmentId: arrearsId, paymentId: pay.id, amount: 150 }));
      const arrears = await prisma.studentFeeAssignment.findUnique({ where: { id: arrearsId } });
      near(arrears.dueAmount, 4000, 'arrears due after paying 150');
      assert.strictEqual(arrears.status, 'PARTIAL');
    });

    await test('two admins pressing the button together move the money once', async () => {
      const ben = await admit('Ben');
      await oldFee(ben);
      const both = await Promise.allSettled([
        applyCarryForward(prisma, { institutionId: inst.id, toYearId: newYear.id, studentIds: [ben.id], userId: admin.id }),
        applyCarryForward(prisma, { institutionId: inst.id, toYearId: newYear.id, studentIds: [ben.id], userId: admin.id }),
      ]);
      const movedTotal = both.filter((x) => x.status === 'fulfilled').reduce((s, x) => s + x.value.total, 0);
      near(movedTotal, 4150, 'moved once');
      const arrears = await prisma.studentFeeAssignment.findFirst({ where: { studentId: ben.id, feeStructure: { name: ARREARS_NAME, academicYearId: newYear.id } } });
      near(arrears.totalAmount, 4150, 'one arrears total');
    });

    await test('with "include late fee" off, the late fee stays on the old fee', async () => {
      const chen = await admit('Chen');
      const f = await oldFee(chen);
      const r = await applyCarryForward(prisma, { institutionId: inst.id, toYearId: newYear.id, studentIds: [chen.id], includeLateFee: false, userId: admin.id });
      near(r.total, 4000, 'only the balance moved');
      const a = await prisma.studentFeeAssignment.findUnique({ where: { id: f.id } });
      near(a.lateFeeWaived, 0, 'late fee not waived');
      near(a.lateFeeCharged - a.lateFeeWaived - a.lateFeePaid, 150, 'late fee still owed on the old fee');
    });

    await test('promotion into the new year moves the fees automatically when the policy says MOVE', async () => {
      await prisma.feePolicy.upsert({ where: { institutionId: inst.id }, update: { carryForward: 'MOVE', promotionWithDues: 'ALLOW' }, create: { institutionId: inst.id, carryForward: 'MOVE', promotionWithDues: 'ALLOW' } });
      const dev = await admit('Dev');
      const f = await oldFee(dev);
      const r = await callPromote(inst, admin, { studentIds: [dev.id], targetSectionId: secNew.id });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.ok(/carried forward to New/.test(r.body.message), r.body.message);
      assert.strictEqual(r.body.data.carriedForward.count, 1);
      const a = await prisma.studentFeeAssignment.findUnique({ where: { id: f.id } });
      assert.strictEqual(a.status, 'CARRIED_FORWARD');
    });

    await test('with the policy on KEEP, promotion leaves old fees open', async () => {
      await prisma.feePolicy.update({ where: { institutionId: inst.id }, data: { carryForward: 'KEEP' } });
      const eve = await admit('Eve');
      const f = await oldFee(eve);
      const r = await callPromote(inst, admin, { studentIds: [eve.id], targetSectionId: secNew.id });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      const a = await prisma.studentFeeAssignment.findUnique({ where: { id: f.id } });
      near(a.dueAmount, 4000, 'still open');
      assert.strictEqual(a.status, 'PARTIAL');
    });
    // ---- Fees → Previous Year Dues (report C) through the real controller
    const callCtl = (fn, { query = {}, body = {} } = {}) => new Promise((resolve) => {
      const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
      fn({ query, body, institutionId: inst.id, user: { id: admin.id } }, res, (err) => resolve({ status: err.statusCode || 500, body: { code: err.code, message: err.message } }));
    });
    const { getPreviousDues, runCarryForward } = require('../IntituteAdmin_Backend/src/controllers/feePolicyController');

    await test('Previous Year Dues: by class, with years, balance and late fee', async () => {
      const r = await callCtl(getPreviousDues, { query: { toYearId: newYear.id, sectionId: secNew.id } });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.deepStrictEqual(r.body.data.rows.map((x) => x.name), [`Eve ${tag}`], 'only Eve (fees kept open) still owes in the new class');
      const eve = r.body.data.rows[0];
      near(eve.balance, 4000, 'balance'); near(eve.lateFee, 150, 'late fee'); near(eve.total, 4150, 'total');
      assert.deepStrictEqual(eve.years, [`Old ${tag}`]);
      assert.strictEqual(eve.assignmentIds.length, 1);
      const old = await callCtl(getPreviousDues, { query: { toYearId: newYear.id, sectionId: secOld.id } });
      const chen = old.body.data.rows.find((x) => x.name === `Chen ${tag}`);
      assert.ok(chen, 'Chen still owes the late fee left on his old fee');
      near(chen.balance, 0, 'Chen balance'); near(chen.lateFee, 150, 'Chen late fee');
      const big = await callCtl(getPreviousDues, { query: { toYearId: newYear.id, sectionId: secOld.id, minDue: '1000' } });
      assert.ok(!big.body.data.rows.some((x) => x.name === `Chen ${tag}`), '"at least ₹1000" hides the ₹150');
    });

    await test('Previous Year Dues: carry forward only the selected students', async () => {
      const refused = await callCtl(runCarryForward, { body: { toYearId: newYear.id, studentIds: made.students.slice(-1) } });
      assert.strictEqual(refused.status, 422, 'refused while the policy keeps old fees open');
      await prisma.feePolicy.update({ where: { institutionId: inst.id }, data: { carryForward: 'MOVE' } });
      const eveId = made.students[made.students.length - 1];
      const r = await callCtl(runCarryForward, { body: { toYearId: newYear.id, studentIds: [eveId] } });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(r.body.data.count, 1);
      assert.deepStrictEqual(r.body.data.moved.map((m) => m.studentId), [eveId]);
      const after = await callCtl(getPreviousDues, { query: { toYearId: newYear.id, sectionId: secOld.id } });
      assert.ok(after.body.data.rows.some((x) => x.name === `Chen ${tag}`), 'Chen (not selected) is untouched');
    });

    await test('Previous Year Dues: another school sees none of it', async () => {
      const other = await prisma.institution.findFirst({ where: { NOT: { id: inst.id } }, select: { id: true } });
      if (!other) return;
      const res = await new Promise((resolve) => {
        const rs = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
        getPreviousDues({ query: { toYearId: newYear.id }, institutionId: other.id, user: { id: admin.id } }, rs, (err) => resolve({ status: err.statusCode || 500 }));
      });
      assert.strictEqual(res.status, 404, 'the year is not theirs');
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    if (policyBefore) {
      await prisma.feePolicy.update({ where: { institutionId: inst.id }, data: { carryForward: policyBefore.carryForward, promotionWithDues: policyBefore.promotionWithDues } }).catch(() => {});
    } else await prisma.feePolicy.delete({ where: { institutionId: inst.id } }).catch(() => {});
    const aIds = (await prisma.studentFeeAssignment.findMany({ where: { studentId: { in: made.students } }, select: { id: true } })).map((a) => a.id);
    await prisma.paymentAllocation.deleteMany({ where: { feePayment: { studentFeeAssignmentId: { in: aIds } } } }).catch(() => {});
    await prisma.feePayment.deleteMany({ where: { studentFeeAssignmentId: { in: aIds } } }).catch(() => {});
    await prisma.lateFeeEntry.deleteMany({ where: { studentFeeAssignmentId: { in: aIds } } }).catch(() => {});
    await prisma.feeInstallment.deleteMany({ where: { studentFeeAssignmentId: { in: aIds } } }).catch(() => {});
    await prisma.studentFeeItem.deleteMany({ where: { studentFeeAssignmentId: { in: aIds } } }).catch(() => {});
    await prisma.studentFeeAssignment.deleteMany({ where: { id: { in: aIds } } }).catch(() => {});
    const links = await prisma.parentStudent.findMany({ where: { studentId: { in: made.students } }, select: { parentId: true, parent: { select: { userId: true } } } }).catch(() => []);
    await prisma.student.deleteMany({ where: { id: { in: made.students } } }).catch(() => {});
    await prisma.parent.deleteMany({ where: { id: { in: links.map((l) => l.parentId) } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [...made.users, ...links.map((l) => l.parent.userId)] } } }).catch(() => {});
    await prisma.feeStructure.deleteMany({ where: { OR: [{ id: { in: made.structures } }, { academicYearId: { in: made.years } }] } }).catch(() => {});
    await prisma.section.deleteMany({ where: { id: { in: made.sections } } }).catch(() => {});
    await prisma.semester.deleteMany({ where: { id: { in: made.semesters } } }).catch(() => {});
    await prisma.academicYear.deleteMany({ where: { id: { in: made.years } } }).catch(() => {});
    await prisma.feeHead.deleteMany({ where: { id: { in: made.heads } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { createdAt: { gte: started }, OR: [{ entityId: { in: made.students } }, { action: { in: ['FEES_CARRIED_FORWARD', 'PROMOTE_WITH_DUES'] } }] } }).catch(() => {});
  }

  console.log('Carry unpaid fees forward');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
