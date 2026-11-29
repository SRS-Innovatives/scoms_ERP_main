/**
 * Field-level encryption of sensitive personal data (shared/security/fieldEncryption.js) against the real
 * seeded database. A separate database connection WITHOUT the encryption hook reads what is really stored.
 * Checks: a real admission stores Aadhaar / religion / caste / health / bank / parent income encrypted and the
 * app reads them back normally; nested writes, upsert, updateMany, createMany; documents; includes; old plain
 * records still read, and the one-time conversion encrypts them (only the test's own rows); key rotation;
 * tamper / missing key never turns a value into empty; no key = plain text as before.
 * Uses a throw-away key and removes everything it creates.
 */
const crypto = require('crypto');
process.env.FIELD_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
delete process.env.FIELD_ENCRYPTION_KEY_PREVIOUS;

const assert = require('assert');
const { PrismaClient } = require('@prisma/client');
const prisma = require('../shared/database/client');
const fe = require('../shared/security/fieldEncryption');
const { encryptExisting } = require('../shared/security/encryptExisting');
const { admitStudentWithinTx } = require('../IntituteAdmin_Backend/src/controllers/studentController');

const raw = new PrismaClient(); // no hooks: what is really in the database
let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const tag = `fe${Date.now()}`;
const made = { students: [], users: [] };
const ENC = /^enc:v1:[0-9a-f]{8}:[A-Za-z0-9+/=]+$/;
const rawStudent = (id) => raw.student.findUnique({ where: { id }, select: { aadhaarNumber: true, religion: true, category: true, subCaste: true, medicalConditions: true, allergies: true, bankAccountNumber: true, bankIfscCode: true, firstName: true } });

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const I = inst.id;
  const adminUser = await prisma.user.findFirst({ where: { institutionId: I, role: 'INSTITUTE_ADMIN' }, select: { id: true } });
  const sec = await prisma.section.findFirst({ where: { semester: { course: { institutionId: I } } }, select: { id: true, semester: { select: { courseId: true } } } });
  let student;

  try {
    await test('values: AES-256-GCM, a new random IV every time, decrypts back; empty / null untouched', async () => {
      const a = fe.encryptValue('1234 5678 9012'); const b = fe.encryptValue('1234 5678 9012');
      assert.match(a, ENC);
      assert.notStrictEqual(a, b, 'same value encrypts differently each time');
      assert.strictEqual(fe.decryptValue(a), '1234 5678 9012');
      assert.strictEqual(fe.encryptValue(''), '');
      assert.strictEqual(fe.encryptValue(null), null);
      assert.strictEqual(fe.encryptValue(a), a, 'never encrypted twice');
      assert.strictEqual(fe.decryptValue('plain old text'), 'plain old text');
    });

    await test('a tampered value, or one whose key is missing, comes back unchanged — never empty (so saving a form cannot wipe it)', async () => {
      const v = fe.encryptValue('secret');
      const tampered = `${v.slice(0, -6)}AAAAAA`;
      assert.strictEqual(fe.decryptValue(tampered), tampered);
      const unknown = v.replace(/^enc:v1:[0-9a-f]{8}:/, 'enc:v1:deadbeef:');
      assert.strictEqual(fe.decryptValue(unknown), unknown);
      assert.strictEqual(fe.encryptValue(unknown), unknown);
    });

    await test('a real admission: Aadhaar, religion, caste, health, bank and parent income are stored encrypted; the app reads them normally', async () => {
      const r = await prisma.$transaction((tx) => admitStudentWithinTx(tx, I, adminUser.id, {
        firstName: 'Meena', lastName: tag, email: `meena.${tag}@fe.test`, dob: '2012-01-01', gender: 'FEMALE', sectionId: sec.id, courseId: sec.semester.courseId,
        fatherName: 'Raman', parentPhone: `9${String(Date.now()).slice(-9)}`, annualIncome: '3,20,000',
        aadhaarNumber: '2345 6789 0123', religion: 'Hindu', category: 'OBC', subCaste: 'Vanniyar', medicalConditions: 'Asthma', allergies: 'Peanuts', bankAccountNumber: '50100234567890', bankIfscCode: 'HDFC0001234',
      }));
      student = r.student; made.students.push(r.student.id); made.users.push(r.user.id);
      const stored = await rawStudent(student.id);
      for (const f of ['aadhaarNumber', 'religion', 'category', 'subCaste', 'medicalConditions', 'allergies', 'bankAccountNumber', 'bankIfscCode']) assert.match(stored[f], ENC, `${f} stored encrypted`);
      assert.strictEqual(stored.firstName, 'Meena', 'names stay searchable (not encrypted)');
      assert.ok(!JSON.stringify(stored).includes('2345 6789 0123'));
      const read = await prisma.student.findUnique({ where: { id: student.id } });
      assert.deepStrictEqual([read.aadhaarNumber, read.religion, read.category, read.medicalConditions, read.bankAccountNumber], ['2345 6789 0123', 'Hindu', 'OBC', 'Asthma', '50100234567890']);
      const link = await raw.parentStudent.findFirst({ where: { studentId: student.id }, select: { parent: { select: { id: true, annualIncome: true } } } });
      assert.match(link.parent.annualIncome, ENC, 'parent income encrypted');
      const viaInclude = await prisma.parentStudent.findFirst({ where: { studentId: student.id }, include: { parent: true, student: { select: { aadhaarNumber: true } } } });
      assert.strictEqual(viaInclude.parent.annualIncome, '3,20,000');
      assert.strictEqual(viaInclude.student.aadhaarNumber, '2345 6789 0123', 'decrypted inside includes too');
    });

    await test('nested writes, update, upsert, updateMany, createMany: all encrypted', async () => {
      await prisma.student.update({ where: { id: student.id }, data: { aadhaarNumber: { set: '9999 8888 7777' }, healthRecords: { create: { institutionId: I, symptoms: 'Fever', diagnosis: 'Viral fever', actionTaken: 'Sent home' } } } });
      assert.match((await rawStudent(student.id)).aadhaarNumber, ENC);
      assert.strictEqual((await prisma.student.findUnique({ where: { id: student.id }, select: { aadhaarNumber: true } })).aadhaarNumber, '9999 8888 7777');
      const h = await raw.healthRecord.findFirst({ where: { studentId: student.id } });
      assert.ok([h.symptoms, h.diagnosis, h.actionTaken].every((v) => ENC.test(v)), 'nested create encrypted');
      const hr = await prisma.healthRecord.findFirst({ where: { studentId: student.id } });
      assert.strictEqual(hr.diagnosis, 'Viral fever');

      const d = await prisma.disciplineRecord.create({ data: { institutionId: I, studentId: student.id, category: 'MINOR', description: 'Late to class', actionTaken: 'Warned' } });
      await prisma.disciplineRecord.updateMany({ where: { id: d.id }, data: { actionTaken: 'Parent informed' } });
      const dr = await raw.disciplineRecord.findUnique({ where: { id: d.id } });
      assert.ok(ENC.test(dr.description) && ENC.test(dr.actionTaken), 'create + updateMany encrypted');
      assert.strictEqual(dr.category, 'MINOR', 'the category stays filterable');

      await prisma.studentRiskNote.createMany({ data: [{ institutionId: I, studentId: student.id, authorUserId: adminUser.id, authorName: 'Office', action: 'NOTE', note: 'Family is moving house' }] });
      const n = await raw.studentRiskNote.findFirst({ where: { studentId: student.id } });
      assert.match(n.note, ENC, 'createMany encrypted');

      const doc = await prisma.studentDocument.upsert({
        where: { id: '00000000-0000-0000-0000-000000000000' },
        create: { institutionId: I, studentId: student.id, title: 'Birth certificate', fileData: 'data:application/pdf;base64,JVBERi0xLjQK', fileName: 'bc.pdf', mimeType: 'application/pdf' },
        update: {},
      });
      assert.match((await raw.studentDocument.findUnique({ where: { id: doc.id } })).fileData, ENC, 'upsert (documents) encrypted');
      assert.strictEqual((await prisma.studentDocument.findUnique({ where: { id: doc.id } })).fileData, 'data:application/pdf;base64,JVBERi0xLjQK');
    });

    await test('old plain records still read; the one-time conversion encrypts them (only the rows it is given) and is safe to run twice', async () => {
      await raw.student.update({ where: { id: student.id }, data: { aadhaarNumber: '1111 2222 3333', religion: 'Christian' } }); // as saved before encryption
      assert.strictEqual((await prisma.student.findUnique({ where: { id: student.id } })).aadhaarNumber, '1111 2222 3333', 'plain old value reads');
      const dry = await encryptExisting(prisma, { only: { Student: [student.id] } });
      assert.strictEqual(dry.Student.pending, 1);
      assert.strictEqual((await rawStudent(student.id)).aadhaarNumber, '1111 2222 3333', 'dry run changes nothing');
      const done = await encryptExisting(prisma, { apply: true, only: { Student: [student.id] } });
      assert.strictEqual(done.Student.encrypted, 1);
      const s = await rawStudent(student.id);
      assert.ok(ENC.test(s.aadhaarNumber) && ENC.test(s.religion));
      assert.strictEqual((await prisma.student.findUnique({ where: { id: student.id } })).religion, 'Christian');
      const again = await encryptExisting(prisma, { apply: true, only: { Student: [student.id] } });
      assert.strictEqual(again.Student.pending, 0, 'nothing left the second time');
    });

    await test('the dry run over the whole database works for every encrypted model (required and optional fields)', async () => {
      const dry = await encryptExisting(prisma, {}); // count only — no `only` filter, like the real script
      assert.deepStrictEqual(Object.keys(dry).sort(), Object.keys(fe.ENCRYPTED_FIELDS).sort());
      for (const r of Object.values(dry)) assert.ok(Number.isInteger(r.pending) && r.encrypted === 0);
    });

    await test('key rotation: the old key keeps reading; the conversion re-encrypts with the new key', async () => {
      const oldKey = process.env.FIELD_ENCRYPTION_KEY;
      const oldId = fe.keys().current.id;
      process.env.FIELD_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
      process.env.FIELD_ENCRYPTION_KEY_PREVIOUS = oldKey;
      assert.strictEqual((await prisma.student.findUnique({ where: { id: student.id } })).aadhaarNumber, '1111 2222 3333', 'read with the previous key');
      const r = await encryptExisting(prisma, { apply: true, only: { Student: [student.id] } });
      assert.strictEqual(r.Student.encrypted, 1);
      const s = await rawStudent(student.id);
      assert.ok(!s.aadhaarNumber.includes(`:${oldId}:`) && s.aadhaarNumber.includes(`:${fe.keys().current.id}:`));
      delete process.env.FIELD_ENCRYPTION_KEY_PREVIOUS;
      assert.strictEqual((await prisma.student.findUnique({ where: { id: student.id } })).aadhaarNumber, '1111 2222 3333', 'readable with the new key alone');
    });

    await test('no key configured: saved as plain text exactly as before', async () => {
      const keep = process.env.FIELD_ENCRYPTION_KEY;
      delete process.env.FIELD_ENCRYPTION_KEY;
      await prisma.student.update({ where: { id: student.id }, data: { allergies: 'Dust' } });
      assert.strictEqual((await rawStudent(student.id)).allergies, 'Dust');
      process.env.FIELD_ENCRYPTION_KEY = keep;
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    await prisma.studentRiskNote.deleteMany({ where: { studentId: { in: made.students } } }).catch(() => {});
    await prisma.studentDocument.deleteMany({ where: { studentId: { in: made.students } } }).catch(() => {});
    await prisma.disciplineRecord.deleteMany({ where: { studentId: { in: made.students } } }).catch(() => {});
    await prisma.healthRecord.deleteMany({ where: { studentId: { in: made.students } } }).catch(() => {});
    const links = await prisma.parentStudent.findMany({ where: { studentId: { in: made.students } }, select: { parentId: true, parent: { select: { userId: true } } } }).catch(() => []);
    await prisma.student.deleteMany({ where: { id: { in: made.students } } }).catch(() => {});
    await prisma.parent.deleteMany({ where: { id: { in: links.map((l) => l.parentId) } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [...made.users, ...links.map((l) => l.parent.userId)] } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { entityId: { in: made.students } } }).catch(() => {});
    await raw.$disconnect();
  }
  console.log('Field encryption (sensitive personal data)');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
