/**
 * Plans & packages (shared/plans/planEngine.js + Super Admin planController) against the real seeded
 * database: throw-away institutions are onboarded on plans, upgraded, customised, reset, downgraded at
 * renewal, invoiced from the plan, and a main plan is edited — proving custom plans and customised
 * institutions are left alone and nothing is ever deleted. Everything it creates is removed at the end.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const engine = require('../shared/plans/planEngine');
const plans = require('../SuperAdmin_Backend/src/controllers/planController');
const { createInstitutionOnboarding, updateInstitutionModules } = require('../SuperAdmin_Backend/src/controllers/institutionController');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const near = (a, b, l) => assert.ok(Math.abs(a - b) < 0.01, `${l}: expected ${b}, got ${a}`);
const call = (fn, req) => new Promise((resolve) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
  fn({ ip: '127.0.0.1', get: () => 'test', query: {}, params: {}, body: {}, ...req }, res, (err) => resolve({ status: err.statusCode || 500, body: { code: err.code, message: err.message } }));
});

const tag = `pl${Date.now()}`;
const made = { institutions: [], plans: [], addOns: [] };
const started = new Date();

(async () => {
  const sa = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' }, select: { id: true } });
  const as = { user: { id: sa.id } };
  const existing = { plans: (await prisma.subscriptionPlan.findMany({ select: { id: true } })).map((p) => p.id), addOns: (await prisma.planAddOn.findMany({ select: { id: true } })).map((a) => a.id) };
  const onboard = async (n, extra) => {
    const r = await call(createInstitutionOnboarding, {
      ...as,
      body: { name: `Plan School ${n} ${tag}`, code: `PS${n}-${tag}`, type: 'SCHOOL', email: `${n}.${tag}@plan.test`, phone: `9${String(Date.now()).slice(-8)}${n.charCodeAt(0) % 10}`, state: 'Tamil Nadu', adminName: 'A', adminEmail: `admin${n}.${tag}@plan.test`, adminPassword: 'Password@123', applyFeeTemplate: false, ...extra },
    });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    made.institutions.push(r.body.data.id);
    return r.body.data.id;
  };
  const inst = (id) => prisma.institution.findUnique({ where: { id } });

  try {
    let basic; let standard; let premium;
    await test('the three main plans and the add-ons are created once, and an edited plan is never overwritten', async () => {
      const r = await call(plans.createDefaultPlans, as);
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      [basic, standard, premium] = await Promise.all(['BASIC', 'STANDARD', 'PREMIUM'].map((code) => prisma.subscriptionPlan.findUnique({ where: { code } })));
      assert.ok(basic && standard && premium);
      near(basic.pricePerStudent, 350, 'Basic school price');
      near(basic.priceByType.COLLEGE.perStudent, 450, 'Basic college price');
      assert.strictEqual(premium.modules.length, 37, 'Premium has every module');
      await prisma.subscriptionPlan.update({ where: { id: basic.id }, data: { description: `edited ${tag}` } });
      const again = await call(plans.createDefaultPlans, as);
      assert.deepStrictEqual(again.body.data, { plans: 0, addOns: 0 });
      assert.strictEqual((await prisma.subscriptionPlan.findUnique({ where: { id: basic.id } })).description, `edited ${tag}`);
    });

    await test('the price: students × (plan + add-ons), the yearly minimum, flat add-ons, the billing period', () => {
      const addOns = engine.DEFAULT_ADDONS;
      const transport = addOns.find((a) => a.code === 'TRANSPORT');
      const white = { ...addOns.find((a) => a.code === 'WHITE_LABEL'), pricePerStudent: 0 };
      const big = engine.quote(standard, 'COLLEGE', [{ ...transport, flatPrice: 0 }], 620);
      near(big.annual, 620 * (649 + 40), 'college Standard + Transport');
      assert.strictEqual(big.minimumApplied, false);
      const small = engine.quote(basic, 'SCHOOL', [white], 50);
      near(small.annual, 30000 + 35000, 'minimum ₹30,000 then the flat white-label fee on top');
      assert.strictEqual(small.minimumApplied, true);
      const monthly = engine.quote({ ...basic, billingCycle: 'MONTHLY' }, 'SCHOOL', [], 1000);
      near(monthly.perCycle, 350000 / 12, 'one month');
    });

    let a; let b;
    await test('onboarding on Basic + Transport sets exactly those modules and starts the subscription', async () => {
      a = await onboard('a', { planId: basic.id, planAddOns: ['TRANSPORT'] });
      const i = await inst(a);
      assert.deepStrictEqual([...i.modules].sort(), [...basic.modules, 'transport'].sort());
      assert.ok(i.disabledFeatures.includes('reports.builder') && !i.disabledFeatures.some((k) => k.startsWith('transport.')), 'Basic\'s sub-modules off, Transport fully on');
      assert.strictEqual(i.planId, basic.id);
      assert.deepStrictEqual(i.planAddOns, ['TRANSPORT']);
      const sub = await prisma.subscription.findFirst({ where: { institutionId: a, status: 'ACTIVE' } });
      near(sub.pricePerStudent, 390, 'agreed price per student (350 + 40)');
      near(sub.minAnnualAmount, 30000, 'agreed minimum');
    });

    await test('upgrading to Standard previews the new modules and applies now, keeping the same term', async () => {
      const before = await prisma.subscription.findFirst({ where: { institutionId: a, status: 'ACTIVE' } });
      const pv = await call(plans.previewInstitutionPlan, { ...as, params: { id: a }, body: { planId: standard.id, addOns: [] } });
      assert.strictEqual(pv.status, 200, JSON.stringify(pv.body));
      assert.strictEqual(pv.body.data.effective, 'NOW');
      assert.ok(pv.body.data.changes.modulesOn.some((m) => m.key === 'library'), 'Library switches on');
      assert.strictEqual(await prisma.subscription.count({ where: { institutionId: a } }), 1, 'a preview changes nothing');
      const r = await call(plans.changeInstitutionPlan, { ...as, params: { id: a }, body: { planId: standard.id, addOns: [] } });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      const i = await inst(a);
      assert.strictEqual(i.planId, standard.id);
      assert.ok(i.modules.includes('library') && i.modules.includes('transport'), 'Standard includes transport itself');
      const subs = await prisma.subscription.findMany({ where: { institutionId: a }, orderBy: { createdAt: 'asc' } });
      assert.deepStrictEqual(subs.map((s) => s.status), ['CHANGED', 'ACTIVE']);
      assert.strictEqual(subs[1].endDate.getTime(), before.endDate.getTime(), 'same renewal date');
    });

    await test('ticking an extra module marks it customised; "Reset to plan" undoes it', async () => {
      const i = await inst(a);
      const r = await call(updateInstitutionModules, { ...as, params: { id: a }, body: { modules: [...i.modules, 'hostel'] } });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual((await inst(a)).planCustomised, true);
      const reset = await call(plans.resetInstitutionPlan, { ...as, params: { id: a } });
      assert.strictEqual(reset.status, 200, JSON.stringify(reset.body));
      const after = await inst(a);
      assert.strictEqual(after.planCustomised, false);
      assert.ok(!after.modules.includes('hostel'));
    });

    await test('a downgrade waits for the renewal date, then the job applies it (data is never deleted)', async () => {
      const pv = await engine.previewPlanChange(prisma, a, { planId: basic.id });
      assert.strictEqual(pv.effective, 'RENEWAL', 'cheaper plan → at renewal by default');
      assert.ok(pv.changes.modulesOff.some((m) => m.key === 'library'));
      const r = await call(plans.changeInstitutionPlan, { ...as, params: { id: a }, body: { planId: basic.id } });
      assert.strictEqual(r.body.data.scheduled, true, JSON.stringify(r.body));
      assert.strictEqual((await inst(a)).planId, standard.id, 'still Standard until renewal');
      assert.strictEqual(await engine.runDuePlanChanges(prisma, new Date()), 0, 'not due yet');
      const due = new Date(new Date(r.body.data.effectiveDate).getTime() + 3600000);
      assert.strictEqual(await engine.runDuePlanChanges(prisma, due), 1);
      const i = await inst(a);
      assert.strictEqual(i.planId, basic.id);
      assert.ok(!i.modules.includes('library'));
      assert.strictEqual(i.pendingPlanChange, null);
    });

    await test('editing a main plan updates institutions on it — but never customised ones or custom plans', async () => {
      b = await onboard('b', { planId: standard.id });
      const c = await onboard('c', { planId: standard.id });
      const ci = await inst(c);
      await call(updateInstitutionModules, { ...as, params: { id: c }, body: { modules: [...ci.modules, 'payroll'] } });
      const custom = await call(plans.createPlan, { ...as, body: { name: `Custom ${tag}`, kind: 'CUSTOM', forInstitutionId: a, pricePerStudent: 300, modules: ['student', 'staff', 'fee'] } });
      assert.strictEqual(custom.status, 201, JSON.stringify(custom.body));
      made.plans.push(custom.body.data.id);

      const edit = await call(plans.updatePlan, { ...as, params: { id: standard.id }, body: { modules: [...standard.modules, 'hostel'] } });
      assert.strictEqual(edit.status, 200, JSON.stringify(edit.body));
      assert.strictEqual(edit.body.data.accessChanged, true);
      assert.ok(edit.body.data.follow.update.some((x) => x.id === b), 'b would get Hostel');
      assert.ok(edit.body.data.follow.skippedCustomised.some((x) => x.id === c), 'c is customised — skipped');
      assert.ok(!(await inst(b)).modules.includes('hostel'), 'nothing changes until confirmed');
      const go = await call(plans.propagatePlan, { ...as, params: { id: standard.id }, body: { dryRun: false } });
      assert.strictEqual(go.status, 200, JSON.stringify(go.body));
      assert.ok((await inst(b)).modules.includes('hostel'));
      assert.ok(!(await inst(c)).modules.includes('hostel'), 'customised institution untouched');
      await prisma.subscriptionPlan.update({ where: { id: standard.id }, data: { modules: standard.modules } });
    });

    await test('a custom plan made for one institution cannot be given to another; a plan needs modules', async () => {
      const custom = made.plans[0];
      const r = await call(plans.previewInstitutionPlan, { ...as, params: { id: b }, body: { planId: custom } });
      assert.strictEqual(r.status, 400);
      assert.ok(/another institution/.test(r.body.message), r.body.message);
      const empty = await call(plans.createPlan, { ...as, body: { name: `Empty ${tag}`, modules: [] } });
      assert.strictEqual(empty.status, 400);
    });

    await test('an invoice worked out from the plan: minimum, setup fee the first time, GST, line items', async () => {
      const pv = await call(plans.previewPlanInvoice, { ...as, body: { institutionId: b } });
      assert.strictEqual(pv.status, 200, JSON.stringify(pv.body));
      assert.strictEqual(pv.body.data.minimumApplied, true, 'a new school with 0 students pays the minimum');
      assert.ok(pv.body.data.lines.some((l) => /setup/i.test(l.label)), 'setup fee on the first invoice');
      near(pv.body.data.baseAmount, 40000 + 15000, 'Standard minimum + setup');
      const inv = await call(plans.generatePlanInvoice, { ...as, body: { institutionId: b } });
      assert.strictEqual(inv.status, 201, JSON.stringify(inv.body));
      near(inv.body.data.totalAmount, 55000 * 1.18, 'with 18% GST');
      assert.ok(Array.isArray(inv.body.data.lineItems) && inv.body.data.lineItems.length >= 2);
      const again = await call(plans.previewPlanInvoice, { ...as, body: { institutionId: b } });
      assert.ok(!again.body.data.lines.some((l) => /setup/i.test(l.label)), 'no setup fee on the next one');
    });

    await test('Institute Admin "Your plan": usage, the 90% warning, and modules available in other plans', async () => {
      await prisma.subscriptionPlan.update({ where: { id: basic.id }, data: { maxStudents: 1 } });
      const s = await engine.planStatus(prisma, a);
      assert.strictEqual(s.onPlan, true);
      assert.strictEqual(s.plan.name, 'Basic');
      assert.strictEqual(s.studentLimit, 1);
      assert.ok(s.upsell.find((u) => u.key === 'library')?.plan === 'Standard', 'Library → Standard');
      assert.ok(s.upsell.find((u) => u.key === 'hostel')?.addOn === 'Hostel', 'Hostel → add-on');
      await prisma.subscriptionPlan.update({ where: { id: basic.id }, data: { maxStudents: 0 } });
      const none = await engine.planStatus(prisma, (await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' } })).id);
      assert.strictEqual(none.onPlan, false, 'an institution without a plan keeps working as before');
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    for (const id of made.institutions) {
      const users = (await prisma.user.findMany({ where: { institutionId: id }, select: { id: true } })).map((u) => u.id);
      await prisma.invoice.deleteMany({ where: { institutionId: id } }).catch(() => {});
      await prisma.subscription.deleteMany({ where: { institutionId: id } }).catch(() => {});
      await prisma.auditLog.deleteMany({ where: { OR: [{ institutionId: id }, { userId: { in: users } }, { entityId: id }] } }).catch(() => {});
      await prisma.staff.deleteMany({ where: { institutionId: id } }).catch(() => {});
      await prisma.notification.deleteMany({ where: { OR: [{ institutionId: id }, { userId: { in: users } }] } }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: { in: users } } }).catch(() => {});
      await prisma.institution.delete({ where: { id } }).catch((e) => console.error('could not remove test institution:', e.message));
    }
    // plans / add-ons this run created (the defaults too, if they didn't exist before)
    await prisma.subscriptionPlan.deleteMany({ where: { id: { notIn: existing.plans }, createdAt: { gte: started } } }).catch((e) => console.error('plans:', e.message));
    await prisma.planAddOn.deleteMany({ where: { id: { notIn: existing.addOns }, createdAt: { gte: started } } }).catch(() => {});
    await prisma.subscriptionPlan.updateMany({ where: { description: `edited ${tag}` }, data: { description: engine.DEFAULT_PLANS[0].description } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { createdAt: { gte: started }, action: { startsWith: 'PLAN_' } } }).catch(() => {});
    await prisma.notification.deleteMany({ where: { message: { contains: tag } } }).catch(() => {});
  }

  console.log('Plans & packages');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
