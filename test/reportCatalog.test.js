/**
 * Report catalog self-heal. A database whose report seed was never run has an EMPTY catalog, so the Super Admin's
 * "Institution Report Assignment" and "Report Catalog" pages showed nothing. Now:
 *   1. the built-in reports that are MISSING are added (at startup of the Super Admin service, and by a button),
 *   2. an existing report is never touched — the seeder overwrites name / description / status, so running it in
 *      full would undo a Super Admin's renames and un-archive archived reports,
 *   3. only the Super Admin service (which owns the catalog) does it at startup, so two services cannot seed at once.
 *
 * No database: Prisma calls are stubbed.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

delete process.env.MODULE_REGISTRY_ENABLED;

const prisma = require('../shared/database/client');
const { seedDefaultReports, ensureDefaultReports, DEFAULT_REPORTS } = require('../shared/reportEngine/seedDefaultReports');
const reports = require('../SuperAdmin_Backend/src/controllers/reportManagementController');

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
const ALL = DEFAULT_REPORTS.map((d) => d.code);
const call = (fn, req = {}) => new Promise((resolve, reject) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ ...b, statusCode: this.statusCode }); } };
  fn({ params: {}, query: {}, body: {}, user: { id: 'sa' }, ...req }, res, reject);
});

/** a database that already holds `present` reports; records what the seeder writes */
const database = (present, institutions = ['inst-1', 'inst-2']) => {
  const written = { reports: [], filters: [], columns: [], assignments: [] };
  prisma.report.findMany = async () => present.map((code) => ({ code }));
  prisma.report.count = async () => present.length + written.reports.length;
  prisma.report.upsert = async (a) => { written.reports.push(a.where.code); return { id: `id-${a.where.code}` }; };
  prisma.reportFilter.deleteMany = async () => ({});
  prisma.reportColumn.deleteMany = async () => ({});
  prisma.reportFilter.createMany = async (a) => { written.filters.push(a.data[0].reportId); return {}; };
  prisma.reportColumn.createMany = async (a) => { written.columns.push(a.data[0].reportId); return {}; };
  prisma.institution.findMany = async () => institutions.map((id) => ({ id }));
  prisma.institutionReport.upsert = async (a) => { written.assignments.push(`${a.where.institutionId_reportId.institutionId}:${a.where.institutionId_reportId.reportId}`); return {}; };
  return written;
};

(async () => {
  await test('there are 12 built-in reports with unique codes', () => {
    assert.strictEqual(ALL.length, 12);
    assert.strictEqual(new Set(ALL).size, 12);
  });

  await test('an EMPTY catalog gets every built-in report, each enabled for every institution', async () => {
    const written = database([]);
    const r = await ensureDefaultReports();
    assert.deepStrictEqual([...written.reports].sort(), [...ALL].sort());
    assert.strictEqual(r.missing.length, 12);
    assert.strictEqual(r.reportsSeeded, 12);
    assert.strictEqual(written.assignments.length, 12 * 2, 'a row per report per institution');
    assert.strictEqual(written.filters.length > 0 && written.columns.length > 0, true, 'with their filters and columns');
  });

  await test('a complete catalog is left completely alone (nothing written, nothing returned)', async () => {
    const written = database(ALL);
    const r = await ensureDefaultReports();
    assert.strictEqual(r, null);
    assert.deepStrictEqual(written.reports, []);
    assert.deepStrictEqual(written.assignments, []);
  });

  await test('a partly filled catalog gets ONLY the missing reports — existing ones are never reset', async () => {
    const present = ALL.slice(0, 9); // a Super Admin may have renamed or archived these: they must not be touched
    const written = database(present);
    const r = await ensureDefaultReports();
    assert.deepStrictEqual([...r.missing].sort(), ALL.slice(9).sort());
    assert.deepStrictEqual([...written.reports].sort(), ALL.slice(9).sort(), 'upserts only for the 3 missing codes');
    for (const code of present) assert.ok(!written.reports.includes(code), `${code} was left alone`);
    assert.strictEqual(written.assignments.length, 3 * 2, 'institution rows only for the added reports');
    assert.ok(written.assignments.every((a) => ALL.slice(9).some((c) => a.endsWith(`id-${c}`))));
  });

  await test('seedDefaultReports({ only }) seeds exactly those; with no list it still seeds everything (the manual command)', async () => {
    let written = database([]);
    await seedDefaultReports({ only: ['STUDENT_LIST', 'FEE_COLLECTION'] });
    assert.deepStrictEqual(written.reports, ['STUDENT_LIST', 'FEE_COLLECTION']);
    written = database([]);
    await seedDefaultReports({ only: ['NOT_A_REPORT'] });
    assert.deepStrictEqual(written.reports, []);
    written = database([]);
    await seedDefaultReports();
    assert.strictEqual(written.reports.length, 12);
  });

  await test('the Super Admin button: adds what is missing and says so; a complete catalog is a no-op', async () => {
    let written = database(ALL.slice(0, 10));
    const added = await call(reports.seedMissingDefaults);
    assert.strictEqual(added.statusCode, 201);
    assert.deepStrictEqual([...added.data.added].sort(), ALL.slice(10).sort());
    assert.match(added.message, /Added 2 built-in report/);
    assert.strictEqual(added.data.total, 12);
    written = database(ALL);
    const none = await call(reports.seedMissingDefaults);
    assert.strictEqual(none.statusCode, 200);
    assert.deepStrictEqual(none.data.added, []);
    assert.match(none.message, /already in the catalog/);
    assert.deepStrictEqual(written.reports, []);
  });

  await test('the endpoint needs the report-management permission', () => {
    const src = fs.readFileSync(path.join(__dirname, '../SuperAdmin_Backend/src/routes/apiRoutes.js'), 'utf8');
    assert.ok(/router\.post\('\/reports\/seed-defaults',\s*shadowPermission\(PERMISSIONS\.REPORTS_MANAGE\)/.test(src));
  });

  await test('only the Super Admin service (and the combined server) fill the catalog at startup — never two services at once', () => {
    const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');
    assert.ok(/ensureDefaultReports\(\)/.test(read('../SuperAdmin_Backend/src/server.js')));
    assert.ok(/ensureDefaultReports\(\)/.test(read('../server/server.js')));
    assert.ok(!/ensureDefaultReports/.test(read('../IntituteAdmin_Backend/src/server.js')), 'the Institute Admin service only reads the catalog');
    assert.ok(/\.catch\(/.test(read('../SuperAdmin_Backend/src/server.js')), 'a failure is logged, it never stops the server');
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
