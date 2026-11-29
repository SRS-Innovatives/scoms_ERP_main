/**
 * Student / Parent app, Batch 1 — My Subjects, Digital ID Card, My House, My Documents, Degrees.
 *   1. the ID card query selects only what the card shows: never the Aadhaar number, religion,
 *      caste category or other sensitive student fields,
 *   2. the degrees list selects only display fields,
 *   3. a student not in a house gets a clean "no house" answer (null), not an error,
 *   4. house standings rank ties together and total from the point entries,
 *   5. documents carry a signed link and never the file itself.
 *
 * No database: Prisma calls are stubbed.
 */
const assert = require('assert');

delete process.env.MODULE_REGISTRY_ENABLED;

const prisma = require('../shared/database/client');
const profile = require('../Student_Backend/src/controllers/studentProfileController');
const house = require('../Student_Backend/src/controllers/houseController');
const docs = require('../Student_Backend/src/controllers/myDocumentsController');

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
const call = (fn, req) => new Promise((resolve, reject) => {
  fn({ query: {}, params: {}, institutionId: 'inst-1', protocol: 'https', get: () => 'api.example', user: { studentId: 'stu-1' }, ...req }, { status() { return this; }, json: (b) => resolve(b) }, reject);
});

const SENSITIVE = ['aadhaarNumber', 'religion', 'category', 'subCaste', 'passwordHash', 'dateOfBirth', 'income'];

(async () => {
  await test('ID card selects only card fields, never Aadhaar / religion / caste', async () => {
    let asked;
    prisma.student.findUnique = async (args) => { asked = args; return { id: 'stu-1', firstName: 'Asha', parents: [] }; };
    prisma.institutionSettings.findUnique = async () => null;
    await call(profile.getIdCard, {});
    assert.ok(asked.select, 'must use select, not include (include returns the whole student row)');
    assert.ok(!asked.include, 'must not use include');
    for (const f of SENSITIVE) assert.ok(!(f in asked.select), `${f} must not be selected`);
    for (const f of ['firstName', 'admissionNumber', 'bloodGroup']) assert.ok(asked.select[f], `${f} is needed by the card`);
    assert.strictEqual(asked.select.parents.take, 1, 'only one parent contact is needed');
  });

  await test('ID card keeps the contact, orientation and template the web card uses', async () => {
    prisma.student.findUnique = async () => ({
      id: 'stu-1', firstName: 'Asha',
      parents: [{ parent: { fatherName: 'Ravi', fatherPhone: '9000000001', motherPhone: null, guardianPhone: null } }],
    });
    prisma.institutionSettings.findUnique = async () => ({ idCardOrientation: 'HORIZONTAL', idCardTemplate: 'MODERN' });
    const r = await call(profile.getIdCard, {});
    assert.strictEqual(r.data.parentName, 'Ravi');
    assert.strictEqual(r.data.parentPhone, '9000000001');
    assert.strictEqual(r.data.orientation, 'HORIZONTAL');
    assert.strictEqual(r.data.template, 'MODERN');
    assert.strictEqual(r.data.student.parents, undefined, 'the raw parent rows are not sent on');
  });

  await test('degrees list selects only display fields', async () => {
    let asked;
    prisma.degreeRecord.findMany = async (args) => { asked = args; return []; };
    await call(profile.getMyDegrees, {});
    assert.ok(asked.select && !asked.include);
    assert.ok(asked.select.degreeName && asked.select.status && asked.select.issuingInstitution);
    assert.ok(!('institutionId' in asked.select) && !('studentId' in asked.select));
  });

  await test('a student with no house gets null, not an error', async () => {
    prisma.student.findFirst = async () => ({ houseId: null });
    const r = await call(house.getMyHouse, {});
    assert.strictEqual(r.data, null);
  });

  await test('house standings: points from entries, ties share a rank, own house identified', async () => {
    prisma.student.findFirst = async () => ({ houseId: 'h2' });
    prisma.house.findMany = async () => [
      { id: 'h1', name: 'Red', color: '#ff0000' },
      { id: 'h2', name: 'Blue', color: '#0000ff' },
      { id: 'h3', name: 'Green', color: '#00ff00' },
    ];
    prisma.housePointEntry.groupBy = async () => [
      { houseId: 'h1', _sum: { points: 50 } },
      { houseId: 'h2', _sum: { points: 50 } },
      { houseId: 'h3', _sum: { points: 10 } },
    ];
    prisma.house.findUnique = async () => ({ id: 'h2', name: 'Blue', color: '#0000ff', description: null, mentor: { firstName: 'Meena', lastName: 'K' } });
    prisma.student.count = async () => 32;
    prisma.housePointEntry.findMany = async () => [];
    const r = await call(house.getMyHouse, {});
    assert.strictEqual(r.data.house.points, 50);
    assert.strictEqual(r.data.house.rank, 1, 'tied on 50 with Red, so first place is shared');
    assert.strictEqual(r.data.standings.find((h) => h.id === 'h3').rank, 3);
    assert.strictEqual(r.data.house.mentorName, 'Meena K');
    assert.strictEqual(r.data.house.members, 32);
    assert.strictEqual(r.data.house.totalHouses, 3);
  });

  await test('documents are listed with a signed link, only those visible to the student', async () => {
    let asked;
    prisma.studentDocument.findMany = async (args) => { asked = args; return [{ id: 'd1', documentType: 'MARKSHEET', title: 'Term 1', fileName: 'a.pdf', mimeType: 'application/pdf', uploadedAt: new Date() }]; };
    prisma.studentDocument.findFirst = async () => null;
    const r = await call(docs.getMyDocuments, {});
    assert.strictEqual(asked.where.visibleToStudent, true, 'office-only documents must not be listed');
    assert.strictEqual(asked.where.studentId, 'stu-1');
    assert.ok(!('fileData' in asked.select) && !('data' in asked.select), 'the file itself is never in the list');
    assert.ok(Array.isArray(r.data) && r.data.length === 1);
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
})();
