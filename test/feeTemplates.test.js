/**
 * Ready-made fee templates per institution type (shared/fees/feeTemplates.js), against the real
 * seeded database: a throw-away college is onboarded through the real Super Admin onboarding (which
 * applies its type's template), then the template is previewed / re-applied / applied over an
 * institution that already has its own heads, to prove nothing existing is ever changed.
 * Everything it creates is removed at the end.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { TEMPLATES, listTemplates, planTemplate, applyTemplate } = require('../shared/fees/feeTemplates');
const { parsePolicyInput, getFeePolicy } = require('../shared/fees/feePolicy');
const { createInstitutionOnboarding } = require('../SuperAdmin_Backend/src/controllers/institutionController');
const { getFeeTemplates, applyFeeTemplate } = require('../IntituteAdmin_Backend/src/controllers/feePolicyController');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const call = (fn, req) => new Promise((resolve) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
  fn(req, res, (err) => resolve({ status: err.statusCode || 500, body: { code: err.code, message: err.message } }));
});

const tag = `ft${Date.now()}`;
let newInstId = null;

(async () => {
  const superAdmin = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' }, select: { id: true } });
  const dpis = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const dpisAdmin = await prisma.user.findFirst({ where: { institutionId: dpis.id, role: 'INSTITUTE_ADMIN' }, select: { id: true } });
  const dpisBefore = {
    heads: await prisma.feeHead.findMany({ where: { institutionId: dpis.id }, orderBy: { id: 'asc' } }),
    policy: await prisma.feePolicy.findUnique({ where: { institutionId: dpis.id } }),
  };

  try {
    await test('every template is valid: policy passes the Fee Policy rules, codes are unique, categories exist', () => {
      assert.deepStrictEqual(listTemplates().map((t) => t.type), ['SCHOOL', 'COLLEGE', 'AUTONOMOUS_COLLEGE', 'UNIVERSITY'], 'one per institution type');
      for (const [type, t] of Object.entries(TEMPLATES)) {
        parsePolicyInput(t.policy);
        const codes = t.heads.map((h) => h.code);
        assert.strictEqual(new Set(codes).size, codes.length, `${type}: duplicate head code`);
        t.heads.forEach((h) => assert.ok(t.categories.includes(h.category), `${type}: ${h.code} uses a category the template doesn't add`));
        assert.strictEqual(new Set(t.schemes.map((s) => s.code)).size, t.schemes.length, `${type}: duplicate scheme code`);
      }
    });

    await test('onboarding a college sets up its fee categories, heads, schemes and policy', async () => {
      const r = await call(createInstitutionOnboarding, {
        body: { name: `Template College ${tag}`, code: `TC-${tag}`, type: 'COLLEGE', email: `${tag}@college.test`, phone: '9000000000', city: 'Chennai', state: 'Tamil Nadu', adminName: 'T Admin', adminEmail: `admin.${tag}@college.test`, adminPassword: 'Password@123' },
        user: { id: superAdmin.id }, ip: '127.0.0.1', get: () => 'test',
      });
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      newInstId = r.body.data.id;
      const heads = await prisma.feeHead.findMany({ where: { institutionId: newInstId }, include: { category: true } });
      assert.strictEqual(heads.length, TEMPLATES.COLLEGE.heads.length);
      assert.ok(heads.find((h) => h.code === 'UNIEXAM' && h.category?.code === 'EXAM'), 'university exam fee under Examination');
      assert.strictEqual(await prisma.concessionScheme.count({ where: { institutionId: newInstId } }), TEMPLATES.COLLEGE.schemes.length);
      const policy = await getFeePolicy(prisma, newInstId);
      assert.strictEqual(policy.remindersEnabled, true);
      assert.strictEqual(policy.reminderRecipients, 'BOTH');
      assert.strictEqual(policy.autoAssignOnAdmission, true);
    });

    await test('applying the same template again adds nothing', async () => {
      const r = await applyTemplate(prisma, newInstId, 'COLLEGE', { includePolicy: true });
      assert.deepStrictEqual(r.created, { categories: 0, heads: 0, schemes: 0 });
      assert.deepStrictEqual(r.policyChanged, []);
    });

    await test('an admin\'s own edits are never overwritten — only missing items are added', async () => {
      await prisma.feeHead.update({ where: { institutionId_code: { institutionId: newInstId, code: 'TUITION' } }, data: { name: 'Tuition (our own name)', lateFeeApplicable: false } });
      await prisma.feeHead.delete({ where: { institutionId_code: { institutionId: newInstId, code: 'LIB' } } });
      const plan = await planTemplate(prisma, newInstId, 'AUTONOMOUS_COLLEGE');
      assert.ok(plan.heads.find((h) => h.code === 'LIB' && !h.exists), 'the deleted head shows as "will be added"');
      assert.ok(plan.heads.find((h) => h.code === 'REVAL' && !h.exists), 'the autonomous-only heads show as new');
      assert.ok(plan.heads.find((h) => h.code === 'TUITION' && h.exists), 'the edited head shows as already there');
      const r = await applyTemplate(prisma, newInstId, 'AUTONOMOUS_COLLEGE', { includePolicy: false });
      assert.strictEqual(r.created.heads, plan.heads.filter((h) => !h.exists).length);
      const tuition = await prisma.feeHead.findUnique({ where: { institutionId_code: { institutionId: newInstId, code: 'TUITION' } } });
      assert.strictEqual(tuition.name, 'Tuition (our own name)');
      assert.strictEqual(tuition.lateFeeApplicable, false);
      const policy = await getFeePolicy(prisma, newInstId);
      assert.deepStrictEqual(policy.holds, [], 'policy untouched when "include policy" is off');
    });

    await test('the Institute Admin preview defaults to the institution\'s own type and changes nothing', async () => {
      const before = await prisma.feeHead.count({ where: { institutionId: dpis.id } });
      const r = await call(getFeeTemplates, { query: {}, institutionId: dpis.id, user: { id: dpisAdmin.id } });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(r.body.data.preview.type, 'SCHOOL');
      assert.strictEqual(r.body.data.templates.length, 4);
      assert.ok(Array.isArray(r.body.data.preview.policyChanges));
      assert.strictEqual(await prisma.feeHead.count({ where: { institutionId: dpis.id } }), before);
    });

    await test('an unknown template is refused', async () => {
      const r = await call(applyFeeTemplate, { body: { type: 'NONSENSE' }, institutionId: newInstId, user: { id: dpisAdmin.id } });
      assert.strictEqual(r.status, 400);
      assert.ok(/Unknown template/.test(r.body.message), r.body.message);
    });

    await test('a template only ever touches its own institution', async () => {
      const after = await prisma.feeHead.findMany({ where: { institutionId: dpis.id }, orderBy: { id: 'asc' } });
      assert.deepStrictEqual(after.map((h) => [h.id, h.name, h.code]), dpisBefore.heads.map((h) => [h.id, h.name, h.code]));
      const policy = await prisma.feePolicy.findUnique({ where: { institutionId: dpis.id } });
      assert.strictEqual(JSON.stringify(policy), JSON.stringify(dpisBefore.policy));
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    if (newInstId) {
      const users = (await prisma.user.findMany({ where: { institutionId: newInstId }, select: { id: true } })).map((u) => u.id);
      await prisma.auditLog.deleteMany({ where: { OR: [{ institutionId: newInstId }, { userId: { in: users } }, { entityId: newInstId }] } }).catch(() => {});
      await prisma.feePolicy.deleteMany({ where: { institutionId: newInstId } }).catch(() => {});
      await prisma.concessionScheme.deleteMany({ where: { institutionId: newInstId } }).catch(() => {});
      await prisma.feeHead.deleteMany({ where: { institutionId: newInstId } }).catch(() => {});
      await prisma.feeCategory.deleteMany({ where: { institutionId: newInstId } }).catch(() => {});
      await prisma.staff.deleteMany({ where: { institutionId: newInstId } }).catch(() => {});
      await prisma.notification.deleteMany({ where: { OR: [{ institutionId: newInstId }, { userId: { in: users } }] } }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: { in: users } } }).catch(() => {});
      await prisma.institution.delete({ where: { id: newInstId } }).catch((e) => console.error('could not remove test institution:', e.message));
    }
    await prisma.notification.deleteMany({ where: { message: { contains: tag } } }).catch(() => {});
  }

  console.log('Fee templates');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
