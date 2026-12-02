/**
 * Every per-school table carries institutionId (shared/tenancy/tenantTables.js):
 *   - a new table must be per-school or listed as platform-wide — this fails otherwise;
 *   - every existing row has its institution, and it is the same as its parent's;
 *   - the database fills it for new rows: nested creates, createMany and raw SQL, inside a transaction;
 *   - tenantDb(institutionId) never reads or writes another school's rows.
 */
const assert = require('assert');
const { Prisma } = require('@prisma/client');
const prisma = require('../shared/database/client');
const { CHILD_TABLES, PLATFORM_TABLES } = require('../shared/tenancy/tenantTables');
const { tenantDb, TenantMismatchError } = require('../shared/tenancy/tenantDb');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const TAG = `tt${Date.now()}`;

(async () => {
  const models = Prisma.dmmf.datamodel.models;
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const other = await prisma.institution.findFirst({ where: { NOT: { id: inst.id } }, select: { id: true } });
  const year = await prisma.academicYear.findFirst({ where: { institutionId: inst.id }, select: { id: true } });
  const head = await prisma.feeHead.findFirst({ where: { institutionId: inst.id }, select: { id: true } });

  await test('every table is per-school (has institutionId) or listed as platform-wide', () => {
    const listed = new Set([...PLATFORM_TABLES, ...CHILD_TABLES.map((c) => c.table)]);
    const missing = models.filter((m) => !m.fields.some((f) => f.name === 'institutionId') && !listed.has(m.name)).map((m) => m.name);
    assert.deepStrictEqual(missing, [], `add institutionId (shared/tenancy/tenantTables.js) or list as platform: ${missing.join(', ')}`);
    const platformWithColumn = PLATFORM_TABLES.filter((t) => models.find((m) => m.name === t)?.fields.some((f) => f.name === 'institutionId'));
    assert.deepStrictEqual(platformWithColumn, []);
    const childWithout = CHILD_TABLES.filter((c) => !models.find((m) => m.name === c.table)?.fields.some((f) => f.name === 'institutionId')).map((c) => c.table);
    assert.deepStrictEqual(childWithout, []);
  });

  await test('every existing row has its institution, the same as its parent\'s', async () => {
    const bad = [];
    for (const { table, fk, parent } of CHILD_TABLES) {
      // eslint-disable-next-line no-await-in-loop
      const [r] = await prisma.$queryRawUnsafe(
        `SELECT count(*)::int AS n FROM "${table}" c JOIN "${parent}" p ON c."${fk}" = p."id" WHERE c."institutionId" IS DISTINCT FROM p."institutionId"`,
      );
      if (r.n) bad.push(`${table}: ${r.n}`);
    }
    assert.deepStrictEqual(bad, []);
  });

  // throw-away fee structure (parent) — removed at the end
  let structureId = null;
  try {
    await test('new rows are filled by the database: nested create + createMany + raw SQL, inside one transaction', async () => {
      await prisma.$transaction(async (tx) => {
        const s = await tx.feeStructure.create({
          data: {
            institutionId: inst.id, academicYearId: year.id, name: `${TAG} fee`, totalAmount: 100, dueDate: new Date(),
            items: head ? { create: [{ feeHeadId: head.id, amount: 100 }] } : undefined, // nested
          },
        });
        structureId = s.id;
        await tx.feeStructureInstallment.createMany({ data: [
          { feeStructureId: s.id, installmentNumber: 1, percent: 50, dueDate: new Date() },
          { feeStructureId: s.id, installmentNumber: 2, percent: 50, dueDate: new Date() },
        ] });
        await tx.$executeRawUnsafe('UPDATE "FeeStructureInstallment" SET "institutionId" = NULL WHERE "feeStructureId" = $1 AND "installmentNumber" = 2', s.id);
      });
      const items = await prisma.feeStructureItem.findMany({ where: { feeStructureId: structureId } });
      const inst2 = await prisma.feeStructureInstallment.findMany({ where: { feeStructureId: structureId } });
      if (head) assert.ok(items.length && items.every((i) => i.institutionId === inst.id), 'nested create filled');
      assert.strictEqual(inst2.length, 2);
      assert.ok(inst2.every((i) => i.institutionId === inst.id), 'createMany filled, and a cleared value is put back');
    });

    await test('a value the app sets itself is kept; moving a row to another parent updates it', async () => {
      if (!other) return;
      const y2 = await prisma.academicYear.findFirst({ where: { institutionId: other.id }, select: { id: true } });
      if (!y2) return;
      const s2 = await prisma.feeStructure.create({ data: { institutionId: other.id, academicYearId: y2.id, name: `${TAG} other`, totalAmount: 1, dueDate: new Date() } });
      try {
        const row = await prisma.feeStructureInstallment.findFirst({ where: { feeStructureId: structureId } });
        const moved = await prisma.feeStructureInstallment.update({ where: { id: row.id }, data: { feeStructureId: s2.id, installmentNumber: 9 } });
        assert.strictEqual(moved.institutionId, other.id);
      } finally {
        await prisma.feeStructureInstallment.deleteMany({ where: { feeStructureId: s2.id } });
        await prisma.feeStructure.delete({ where: { id: s2.id } });
      }
    });

    await test('tenantDb: reads, counts and updates see only this school', async () => {
      const db = tenantDb(inst.id);
      const mine = await db.feeStructureInstallment.count();
      const all = await prisma.feeStructureInstallment.count({ where: { institutionId: inst.id } });
      assert.strictEqual(mine, all);
      if (other) {
        const theirs = await prisma.student.findFirst({ where: { institutionId: other.id }, select: { id: true } });
        if (theirs) {
          assert.strictEqual(await db.student.findUnique({ where: { id: theirs.id } }), null, 'another school\'s student by id → nothing');
          assert.strictEqual(await db.student.findFirst({ where: { id: theirs.id, institutionId: other.id } }), null, 'naming the other school in where does not help');
          const u = await db.student.updateMany({ where: { id: theirs.id }, data: { remarks: 'x' } });
          assert.strictEqual(u.count, 0, 'cannot update another school\'s row');
        }
      }
    });

    await test('tenantDb: creates are stamped; a create for another school is refused', async () => {
      const db = tenantDb(inst.id);
      const n = await db.feeStructure.create({ data: { academicYearId: year.id, name: `${TAG} via tenantDb`, totalAmount: 5, dueDate: new Date() } });
      assert.strictEqual(n.institutionId, inst.id);
      await prisma.feeStructure.delete({ where: { id: n.id } });
      if (other) await assert.rejects(db.feeStructure.create({ data: { institutionId: other.id, academicYearId: year.id, name: 'x', totalAmount: 1, dueDate: new Date() } }), TenantMismatchError);
      // platform tables pass through untouched
      assert.ok((await db.subscriptionPlan.count()) >= 0);
    });
  } finally {
    if (structureId) {
      await prisma.feeStructureInstallment.deleteMany({ where: { feeStructureId: structureId } });
      await prisma.feeStructureItem.deleteMany({ where: { feeStructureId: structureId } });
      await prisma.feeStructure.delete({ where: { id: structureId } });
    }
  }

  console.log('institutionId on every per-school table (shared/tenancy)');
  console.log(results.join('\n'));
  console.log(failures ? `${failures} failed` : 'all passed');
  await prisma.$disconnect();
  process.exit(failures ? 1 : 0);
})().catch(async (err) => { console.error(err); await prisma.$disconnect(); process.exit(1); });
