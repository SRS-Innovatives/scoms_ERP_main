/**
 * "Undo this import" for bulk student uploads (IntituteAdmin_Backend/src/services/studentImportUndo.js).
 *
 * Runs against the real (seeded) database because the thing under test is exactly what the
 * database does: it creates a few students through the real admission code, gives some of them
 * history (attendance, a fee payment), then checks that undo removes ONLY the untouched ones and
 * that nothing of the kept students is lost. Everything it creates is removed again at the end.
 */
const assert = require('assert');

const prisma = require('../shared/database/client');
const { admitStudentWithinTx } = require('../IntituteAdmin_Backend/src/controllers/studentController');
const undo = require('../IntituteAdmin_Backend/src/services/studentImportUndo');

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

const tag = `undo${Date.now()}`;
const created = { students: [], users: [], audits: [], sessions: [], assignments: [], payments: [], heads: [] };
let inst; let admin; let section; let staff; let structure;

/** Admits n students exactly the way the bulk import does, and writes the import record. */
const importStudents = async (n, { withParents = true, file = 'class-5.xlsx' } = {}) => {
  const made = [];
  for (let i = 0; i < n; i += 1) {
    const r = await prisma.$transaction((tx) => admitStudentWithinTx(tx, inst.id, admin.id, {
      firstName: `Imp${i}`, lastName: tag, email: `${tag}.${made.length}.${Date.now()}@import.test`, dob: '2012-04-05', gender: 'FEMALE',
      sectionId: section.id, courseId: section.courseId, ...(withParents ? { fatherName: `Father ${i}`, parentPhone: `99${String(Date.now()).slice(-8)}` } : {}),
    }));
    made.push(r.student);
    created.students.push(r.student.id);
    created.users.push(r.user.id);
  }
  const audit = await prisma.auditLog.create({
    data: { institutionId: inst.id, userId: admin.id, action: 'BULK_CREATE', module: 'STUDENT', entity: 'Student', newValues: { file, total: n, created: n, failed: 0, studentIds: made.map((s) => s.id) } },
  });
  created.audits.push(audit.id);
  return { audit, students: made };
};

const addFee = async (student, { paid = 0 } = {}) => {
  const a = await prisma.studentFeeAssignment.create({ data: { feeStructureId: structure.id, studentId: student.id, totalAmount: 1000, dueAmount: 1000 - paid, paidAmount: paid } });
  created.assignments.push(a.id);
  await prisma.studentFeeItem.create({ data: { studentFeeAssignmentId: a.id, feeHeadId: structure.headId, feeHeadName: 'Tuition', amount: 1000, dueAmount: 1000 - paid } });
  await prisma.feeInstallment.create({ data: { studentFeeAssignmentId: a.id, installmentNumber: 1, amount: 1000, dueDate: new Date() } });
  if (paid) {
    const p = await prisma.feePayment.create({ data: { institutionId: inst.id, studentId: student.id, studentFeeAssignmentId: a.id, amountPaid: paid } });
    created.payments.push(p.id);
  }
  return a;
};

const exists = async (ids) => (await prisma.student.count({ where: { id: { in: ids } } }));

(async () => {
  inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN' }, select: { id: true } });
  const sec = await prisma.section.findFirst({ where: { semester: { course: { institutionId: inst.id } } }, select: { id: true, semester: { select: { courseId: true } } } });
  section = { id: sec.id, courseId: sec.semester.courseId };
  staff = await prisma.staff.findFirst({ where: { institutionId: inst.id }, select: { id: true } });
  const fs = await prisma.feeStructure.findFirst({ where: { institutionId: inst.id }, select: { id: true } });
  // the demo data has no fee head, so the test makes (and removes) its own
  const head = await prisma.feeHead.create({ data: { institutionId: inst.id, name: `Tuition ${tag}`, code: `T${Date.now()}`.slice(0, 12) } });
  created.heads.push(head.id);
  structure = { id: fs.id, headId: head.id };

  try {
    await test('activity is read from the database schema: attendance, marks, payments, documents … all count', () => {
      const lists = undo._internals.studentLists;
      ['attendanceRecords', 'studentMarks', 'feePayments', 'documents', 'bookIssues', 'leaveRequests', 'feeCredits'].forEach((n) => assert.ok(lists.includes(n), `${n} must block an undo`));
      assert.ok(!lists.includes('parents') && !lists.includes('feeAssignments'), 'what the import itself makes must not block it');
    });

    await test('a freshly imported class can be undone completely (students, logins, parents, fee records)', async () => {
      const { audit, students } = await importStudents(3);
      await addFee(students[0]);
      const ids = students.map((s) => s.id);
      const parentLinks = await prisma.parentStudent.findMany({ where: { studentId: { in: ids } }, select: { parentId: true } });
      assert.strictEqual(parentLinks.length, 3);

      const preview = await undo.previewUndo(prisma, inst.id, audit.id);
      assert.strictEqual(preview.willRemove, 3);
      assert.strictEqual(preview.willKeep, 0);
      assert.strictEqual(await exists(ids), 3, 'a preview changes nothing');

      const r = await undo.undoImport(prisma, { institutionId: inst.id, importId: audit.id, userId: admin.id });
      assert.strictEqual(r.removed, 3);
      assert.strictEqual(r.parentAccounts, 3);
      assert.strictEqual(r.feeRecords, 1);
      assert.strictEqual(await exists(ids), 0);
      assert.strictEqual(await prisma.user.count({ where: { id: { in: students.map((s) => s.userId) } } }), 0, 'student logins are gone');
      assert.strictEqual(await prisma.parent.count({ where: { id: { in: parentLinks.map((l) => l.parentId) } } }), 0, 'parent records are gone');
      assert.strictEqual(await prisma.studentFeeAssignment.count({ where: { studentId: { in: ids } } }), 0);
      assert.ok(await prisma.auditLog.findFirst({ where: { action: 'BULK_CREATE_UNDONE', entityId: audit.id } }), 'the undo is recorded');
      assert.ok(await prisma.auditLog.findFirst({ where: { action: 'CREATE', entityId: ids[0] } }), 'the "student created" history stays');
    });

    await test('a student who already has history is KEPT, with their records intact; the rest are removed', async () => {
      const { audit, students } = await importStudents(4);
      const [clean, withAttendance, withPayment, cleanWithFee] = students;
      const session = await prisma.attendanceSession.create({ data: { institutionId: inst.id, sectionId: section.id, takenById: staff.id, date: new Date(Date.UTC(2001, 5, 15)), periodNumber: 7 } }).catch(async () => prisma.attendanceSession.findFirst({ where: { institutionId: inst.id, sectionId: section.id } }));
      created.sessions.push(session.id);
      await prisma.attendanceRecord.create({ data: { sessionId: session.id, studentId: withAttendance.id, status: 'PRESENT' } });
      await addFee(withPayment, { paid: 400 });
      await addFee(cleanWithFee);

      const preview = await undo.previewUndo(prisma, inst.id, audit.id);
      assert.strictEqual(preview.willRemove, 2);
      assert.strictEqual(preview.willKeep, 2);
      const keptAtt = preview.kept.find((k) => k.id === withAttendance.id);
      const keptPay = preview.kept.find((k) => k.id === withPayment.id);
      assert.ok(keptAtt.reasons.some((x) => /attendance records/.test(x)), JSON.stringify(keptAtt));
      assert.ok(keptPay.reasons.some((x) => /fees already paid/.test(x)) && keptPay.reasons.some((x) => /fee payments/.test(x)), JSON.stringify(keptPay));

      const r = await undo.undoImport(prisma, { institutionId: inst.id, importId: audit.id, userId: admin.id });
      assert.strictEqual(r.removed, 2);
      assert.strictEqual(r.kept.length, 2);
      assert.strictEqual(await exists([clean.id, cleanWithFee.id]), 0, 'untouched students removed');
      assert.strictEqual(await exists([withAttendance.id, withPayment.id]), 2, 'students with history stay');
      // nothing of the kept students was lost through a cascade
      assert.strictEqual(await prisma.attendanceRecord.count({ where: { studentId: withAttendance.id } }), 1, 'attendance kept');
      assert.strictEqual(await prisma.feePayment.count({ where: { studentId: withPayment.id } }), 1, 'payment kept');
      assert.strictEqual(await prisma.studentFeeAssignment.count({ where: { studentId: withPayment.id } }), 1, 'their fee record kept');
      assert.strictEqual(await prisma.parentStudent.count({ where: { studentId: { in: [withAttendance.id, withPayment.id] } } }), 2, 'their parents stay linked');
      assert.strictEqual(await prisma.studentFeeAssignment.count({ where: { studentId: cleanWithFee.id } }), 0, 'removed student\'s unpaid fee record gone');
    });

    await test('an import can only be undone once', async () => {
      const { audit } = await importStudents(1);
      await undo.undoImport(prisma, { institutionId: inst.id, importId: audit.id, userId: admin.id });
      await assert.rejects(() => undo.undoImport(prisma, { institutionId: inst.id, importId: audit.id, userId: admin.id }), /already undone/);
      await assert.rejects(() => undo.previewUndo(prisma, inst.id, audit.id), /already undone/);
    });

    await test('after seven days an import can no longer be undone', async () => {
      const { audit, students } = await importStudents(1);
      await prisma.auditLog.update({ where: { id: audit.id }, data: { createdAt: new Date(Date.now() - 8 * 86400000) } });
      await assert.rejects(() => undo.undoImport(prisma, { institutionId: inst.id, importId: audit.id, userId: admin.id }), /7 days/);
      assert.strictEqual(await exists([students[0].id]), 1);
      const list = await undo.listImports(prisma, inst.id);
      const row = list.imports.find((i) => i.id === audit.id);
      assert.ok(row && row.status === 'EXPIRED' && row.canUndo === false);
    });

    await test('an import made before undo existed (no student list) cannot be undone and nothing is touched', async () => {
      const legacy = await prisma.auditLog.create({ data: { institutionId: inst.id, userId: admin.id, action: 'BULK_CREATE', module: 'STUDENT', entity: 'Student', newValues: JSON.stringify({ total: 5, created: 5, failed: 0 }) } });
      created.audits.push(legacy.id);
      await assert.rejects(() => undo.undoImport(prisma, { institutionId: inst.id, importId: legacy.id, userId: admin.id }), /before undo existed/);
      const row = (await undo.listImports(prisma, inst.id)).imports.find((i) => i.id === legacy.id);
      assert.strictEqual(row.status, 'NOT_AVAILABLE');
    });

    await test('another institution cannot see or undo this import', async () => {
      const { audit, students } = await importStudents(1);
      const other = await prisma.institution.findFirst({ where: { NOT: { id: inst.id } }, select: { id: true } });
      await assert.rejects(() => undo.previewUndo(prisma, other.id, audit.id), /Import not found/);
      await assert.rejects(() => undo.undoImport(prisma, { institutionId: other.id, importId: audit.id, userId: admin.id }), /Import not found/);
      assert.strictEqual(await exists([students[0].id]), 1);
      assert.ok(!(await undo.listImports(prisma, other.id)).imports.some((i) => i.id === audit.id));
    });

    await test('all-or-nothing: if anything fails part-way, nothing at all is removed', async () => {
      const { audit, students } = await importStudents(3);
      const failing = {
        ...prisma,
        auditLog: prisma.auditLog,
        student: prisma.student,
        $transaction: (fn, opts) => prisma.$transaction((tx) => fn(new Proxy(tx, {
          get: (t, k) => (k === 'user'
            ? new Proxy(t.user, { get: (u, m) => (m === 'deleteMany' ? async () => { throw new Error('simulated failure'); } : u[m]) })
            : t[k]),
        })), opts),
      };
      await assert.rejects(() => undo.undoImport(failing, { institutionId: inst.id, importId: audit.id, userId: admin.id }), /simulated failure/);
      assert.strictEqual(await exists(students.map((s) => s.id)), 3, 'every student is still there');
      assert.strictEqual(await prisma.parentStudent.count({ where: { studentId: { in: students.map((s) => s.id) } } }), 3, 'their parent links too');
      assert.ok(!(await prisma.auditLog.findFirst({ where: { action: 'BULK_CREATE_UNDONE', entityId: audit.id } })), 'and no "undone" record');
      // the failed attempt must not block a later, real undo
      const ok = await undo.undoImport(prisma, { institutionId: inst.id, importId: audit.id, userId: admin.id });
      assert.strictEqual(ok.removed, 3);
    });

    await test('new admissions never reuse an admission number that is still taken (after students vanished from the middle)', async () => {
      const { audit, students } = await importStudents(3, { withParents: false });
      const lastNumber = students[2].admissionNumber;
      // remove the FIRST two only (the third has history) — count + 1 would now equal a number in use
      const session = await prisma.attendanceSession.findFirst({ where: { institutionId: inst.id, sectionId: section.id } });
      await prisma.attendanceRecord.create({ data: { sessionId: session.id, studentId: students[2].id, status: 'PRESENT' } });
      created.sessions.push(session.id);
      await undo.undoImport(prisma, { institutionId: inst.id, importId: audit.id, userId: admin.id });
      assert.strictEqual(await exists([students[2].id]), 1);
      const next = await prisma.$transaction((tx) => admitStudentWithinTx(tx, inst.id, admin.id, {
        firstName: 'Next', lastName: tag, email: `${tag}.next.${Date.now()}@import.test`, dob: '2012-01-01', gender: 'MALE', sectionId: section.id, courseId: section.courseId,
      }));
      created.students.push(next.student.id); created.users.push(next.user.id);
      assert.notStrictEqual(next.student.admissionNumber, lastNumber);
      assert.ok(next.student.admissionNumber > lastNumber, `${next.student.admissionNumber} should come after ${lastNumber}`);
    });
  } finally {
    // remove everything this test made, whatever happened
    await prisma.attendanceRecord.deleteMany({ where: { studentId: { in: created.students } } }).catch(() => {});
    await prisma.feePayment.deleteMany({ where: { id: { in: created.payments } } }).catch(() => {});
    const a = await prisma.studentFeeAssignment.findMany({ where: { studentId: { in: created.students } }, select: { id: true } }).catch(() => []);
    const aIds = [...new Set([...a.map((x) => x.id), ...created.assignments])];
    await prisma.feeInstallment.deleteMany({ where: { studentFeeAssignmentId: { in: aIds } } }).catch(() => {});
    await prisma.studentFeeItem.deleteMany({ where: { studentFeeAssignmentId: { in: aIds } } }).catch(() => {});
    await prisma.studentFeeAssignment.deleteMany({ where: { id: { in: aIds } } }).catch(() => {});
    const links = await prisma.parentStudent.findMany({ where: { studentId: { in: created.students } }, select: { parentId: true, parent: { select: { userId: true } } } }).catch(() => []);
    await prisma.student.deleteMany({ where: { id: { in: created.students } } }).catch(() => {});
    await prisma.parent.deleteMany({ where: { id: { in: links.map((l) => l.parentId) } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [...created.users, ...links.map((l) => l.parent.userId)] } } }).catch(() => {});
    await prisma.feeHead.deleteMany({ where: { id: { in: created.heads } } }).catch(() => {});
    await prisma.attendanceSession.deleteMany({ where: { id: { in: created.sessions }, records: { none: {} }, takenById: staff?.id, date: new Date(Date.UTC(2001, 5, 15)) } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { OR: [{ id: { in: created.audits } }, { entityId: { in: [...created.audits, ...created.students] } }] } }).catch(() => {});
  }

  console.log('Bulk import undo');
  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failing`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
