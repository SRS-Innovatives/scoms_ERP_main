/**
 * Library Members & Cards (shared/library/membership.js; Institute Admin → Library → Library Members & Cards).
 *   - the library number IS the admission number (whatever the client sends),
 *   - add a whole class: active students only, already-members skipped, safe to press twice or at the same time,
 *   - one student: not twice, not an inactive student, not another school's student; Form Builder answers kept,
 *   - status changes (Active / Suspended / Expired) for own members only,
 *   - cards: active members only, sorted by roll number, with the school and "valid until"; no SCOMS ID,
 *   - Issue Book lookup: the admission number typed / scanned → the student, membership, books out,
 *   - wiring: endpoints, menu name, the page shows the admission number and never the SCOMS ID.
 *
 * No database: an in-memory stand-in for the Prisma calls the module makes.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const m = require('../shared/library/membership');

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

const SEC = { name: 'A', semester: { name: 'Term 1', course: { name: 'Class 6' } } };
const fakeDb = () => {
  const students = [
    { id: 's1', institutionId: 'I1', firstName: 'Asha', lastName: 'K', admissionNumber: 'ADM/1', rollNumber: '2', status: 'ACTIVE', deletedAt: null, sectionId: 'SA', section: SEC, user: { avatar: 'data:img', scomsId: '482917' } },
    { id: 's2', institutionId: 'I1', firstName: 'Bala', lastName: 'M', admissionNumber: 'ADM/2', rollNumber: '1', status: 'ACTIVE', deletedAt: null, sectionId: 'SA', section: SEC, user: { avatar: null, scomsId: '613404' } },
    { id: 's3', institutionId: 'I1', firstName: 'Chitra', lastName: 'R', admissionNumber: 'ADM/3', rollNumber: '3', status: 'INACTIVE', deletedAt: null, sectionId: 'SA', section: SEC, user: {} },
    { id: 's4', institutionId: 'I1', firstName: 'Deepa', lastName: 'S', admissionNumber: 'ADM/4', rollNumber: '10', status: 'ACTIVE', deletedAt: null, sectionId: 'SA', section: SEC, user: {} },
    { id: 'x1', institutionId: 'I2', firstName: 'Other', lastName: 'School', admissionNumber: 'ADM/1', rollNumber: '1', status: 'ACTIVE', deletedAt: null, sectionId: 'SX', section: SEC, user: {} },
  ];
  const members = [];
  const issues = [{ studentId: 's1', status: 'ISSUED' }, { studentId: 's1', status: 'RETURNED' }, { studentId: 's1', status: 'ISSUED' }];
  let seq = 0;
  const uniqueClash = (d) => members.some((x) => x.studentId === d.studentId || (x.institutionId === d.institutionId && x.membershipNumber === d.membershipNumber));
  const withStudent = (x) => ({ ...x, student: students.find((s) => s.id === x.studentId) });
  const studentOk = (s, w = {}) => (!w.institutionId || s.institutionId === w.institutionId) && (!w.sectionId || s.sectionId === w.sectionId)
    && (!w.status || s.status === w.status) && (w.deletedAt === undefined || s.deletedAt === w.deletedAt)
    && (!w.id || s.id === w.id) && (!w.admissionNumber || s.admissionNumber.toLowerCase() === String(w.admissionNumber.equals).toLowerCase());
  return {
    _members: members,
    student: {
      findFirst: async ({ where }) => {
        const s = students.find((x) => studentOk(x, where));
        return s ? { ...s, libraryMember: members.find((x) => x.studentId === s.id) || null } : null;
      },
      findMany: async ({ where }) => students.filter((s) => studentOk(s, where)).map((s) => ({ ...s, libraryMember: members.find((x) => x.studentId === s.id) || null })),
    },
    section: { findFirst: async ({ where }) => (where.semester.course.institutionId === 'I1' && ['SA'].includes(where.id) ? { id: where.id } : null) },
    libraryMember: {
      findUnique: async ({ where }) => (where.studentId ? members.find((x) => x.studentId === where.studentId)
        : members.find((x) => x.institutionId === where.institutionId_membershipNumber.institutionId && x.membershipNumber === where.institutionId_membershipNumber.membershipNumber)) || null,
      findFirst: async ({ where }) => members.find((x) => x.id === where.id && x.institutionId === where.institutionId) || null,
      create: async ({ data }) => {
        if (uniqueClash(data)) { const e = new Error('unique'); e.code = 'P2002'; throw e; }
        const row = { id: `m${(seq += 1)}`, status: 'ACTIVE', joinedAt: new Date(), ...data };
        members.push(row);
        return withStudent(row);
      },
      createMany: async ({ data }) => {
        let count = 0;
        for (const d of data) if (!uniqueClash(d)) { members.push({ id: `m${(seq += 1)}`, status: 'ACTIVE', joinedAt: new Date(), ...d }); count += 1; }
        return { count };
      },
      update: async ({ where, data }) => Object.assign(members.find((x) => x.id === where.id), data),
      findMany: async ({ where }) => members.filter((x) => x.institutionId === where.institutionId
        && (!where.status || x.status === where.status)
        && (!where.studentId || x.studentId === where.studentId)
        && (!where.student?.sectionId || students.find((s) => s.id === x.studentId)?.sectionId === where.student.sectionId)).map(withStudent),
    },
    institution: { findUnique: async () => ({ name: 'Delhi Public School', code: 'DPS', logo: null }) },
    academicYear: { findFirst: async ({ select }) => { assert.ok(select.yearName && !select.name, 'real field names'); return { yearName: '2026-27', endDate: new Date('2027-03-31') }; } },
    bookIssue: { count: async ({ where }) => issues.filter((i) => i.studentId === where.studentId && i.status === where.status).length },
  };
};

(async () => {
  await test('add a whole class: active students only; the library number is the admission number; twice is safe', async () => {
    const db = fakeDb();
    const r = await m.registerClass(db, 'I1', { sectionId: 'SA' });
    assert.deepStrictEqual(r, { added: 3, alreadyMembers: 0, students: 3 }, 'the inactive student is left out');
    assert.deepStrictEqual(db._members.map((x) => `${x.studentId}=${x.membershipNumber}`).sort(), ['s1=ADM/1', 's2=ADM/2', 's4=ADM/4']);
    assert.deepStrictEqual(await m.registerClass(db, 'I1', { sectionId: 'SA' }), { added: 0, alreadyMembers: 3, students: 3 });
    assert.strictEqual(db._members.length, 3);
  });

  await test('two admins adding the same class at the same moment never makes duplicates', async () => {
    const db = fakeDb();
    const [a, b] = await Promise.all([m.registerClass(db, 'I1', { sectionId: 'SA' }), m.registerClass(db, 'I1', { sectionId: 'SA' })]);
    assert.strictEqual(a.added + b.added, 3);
    assert.strictEqual(db._members.length, 3);
  });

  await test('a class from another school, or no class chosen, is refused', async () => {
    const db = fakeDb();
    await assert.rejects(m.registerClass(db, 'I1', { sectionId: 'SX' }), /Class not found/);
    await assert.rejects(m.registerClass(db, 'I1', {}), /Choose a class/);
  });

  await test('one student: admission number used, Form Builder answers kept; not twice; not inactive; not another school', async () => {
    const db = fakeDb();
    const one = await m.registerOne(db, 'I1', { studentId: 's1', customFields: { locker: '12' } });
    assert.deepStrictEqual([one.membershipNumber, one.name, one.className, one.customFields.locker], ['ADM/1', 'Asha K', 'Class 6 · Term 1 · A', '12']);
    assert.ok(!('scomsId' in one) && !JSON.stringify(one).includes('482917'), 'no SCOMS ID');
    await assert.rejects(m.registerOne(db, 'I1', { studentId: 's1' }), /already a library member/);
    await assert.rejects(m.registerOne(db, 'I1', { studentId: 's3' }), /active/);
    await assert.rejects(m.registerOne(db, 'I1', { studentId: 'x1' }), /Student not found/);
    await assert.rejects(m.registerOne(db, 'I1', {}), /Choose a student/);
  });

  await test('status: Active / Suspended / Expired, own members only', async () => {
    const db = fakeDb();
    const one = await m.registerOne(db, 'I1', { studentId: 's2' });
    assert.strictEqual((await m.setStatus(db, 'I1', one.id, 'SUSPENDED')).status, 'SUSPENDED');
    await assert.rejects(m.setStatus(db, 'I1', one.id, 'BANNED'), /ACTIVE, SUSPENDED or EXPIRED/);
    await assert.rejects(m.setStatus(db, 'I2', one.id, 'ACTIVE'), /not found/);
  });

  await test('cards: active members only, by roll number, with the school and "valid until"', async () => {
    const db = fakeDb();
    await m.registerClass(db, 'I1', { sectionId: 'SA' });
    const s4 = db._members.find((x) => x.studentId === 's4');
    await m.setStatus(db, 'I1', s4.id, 'EXPIRED');
    const c = await m.cardData(db, 'I1', { sectionId: 'SA' });
    assert.deepStrictEqual(c.cards.map((x) => `${x.rollNumber}:${x.admissionNumber}`), ['1:ADM/2', '2:ADM/1'], 'expired left out; roll order');
    assert.strictEqual(c.institution.name, 'Delhi Public School');
    assert.strictEqual(c.academicYear, '2026-27');
    assert.strictEqual(c.validUntil.toISOString().slice(0, 10), '2027-03-31');
    assert.strictEqual(c.cards[1].photo, 'data:img');
    assert.ok(!JSON.stringify(c).includes('482917') && !JSON.stringify(c).includes('613404'), 'no SCOMS ID on cards');
    const single = await m.cardData(db, 'I1', { studentId: 's1' });
    assert.strictEqual(single.cards.length, 1);
    await assert.rejects(m.cardData(db, 'I1', {}), /Choose a class or a student/);
  });

  await test('Issue Book lookup: the number from the card (any case) → student, membership, books out', async () => {
    const db = fakeDb();
    await m.registerOne(db, 'I1', { studentId: 's1' });
    const r = await m.lookup(db, 'I1', ' adm/1 ');
    assert.deepStrictEqual([r.studentId, r.name, r.membership.status, r.booksOut], ['s1', 'Asha K', 'ACTIVE', 2]);
    const notMember = await m.lookup(db, 'I1', 'ADM/2');
    assert.strictEqual(notMember.membership, null);
    assert.strictEqual(await m.lookup(db, 'I1', 'ADM/999'), null);
    assert.strictEqual((await m.lookup(db, 'I2', 'ADM/1')).studentId, 'x1', 'each school only finds its own student');
    await assert.rejects(m.lookup(db, 'I1', ''), /Type or scan/);
  });

  await test('wiring: endpoints, menu name, the page uses the admission number and never the SCOMS ID', () => {
    const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');
    const routes = read('../IntituteAdmin_Backend/src/routes/apiRoutes.js');
    for (const r of ["'/library/members/class'", "'/library/cards'", "'/library/lookup'"]) assert.ok(routes.includes(r), r);
    assert.ok(/'Library Members & Cards', path: '\/admin\/library\/card'/.test(read('../IntituteAdmin_module_frontend/src/routes/navigationConfig.js')));
    const page = read('../IntituteAdmin_module_frontend/src/pages/library/StudentLibraryCardPage.jsx').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); // code only, not comments
    assert.ok(!/IDCardPreviewPage/.test(page), 'no longer the ID card page');
    assert.ok(/QRCodeSVG value=\{card\.admissionNumber\}/.test(page) && !/scomsId|SCOMS ID/.test(page));
    assert.ok(/lookupCard\(/.test(read('../IntituteAdmin_module_frontend/src/pages/library/IssueBookPage.jsx')));
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
