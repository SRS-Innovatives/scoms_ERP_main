/**
 * Super Admin — Plans & packages: Basic / Standard / Premium (MAIN), custom plans (CUSTOM), add-ons,
 * moving an institution to a plan (preview → now or at renewal), reset to plan, and invoices worked
 * out from the plan. The rules live in shared/plans/planEngine.js.
 */
const { prisma, sendSuccess, NotFoundError, ValidationError } = require('../../../shared');
const engine = require('../../../shared/plans/planEngine');
const billing = require('./billingController');

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const audit = (req, action, entity, entityId, values, institutionId = null) => prisma.auditLog.create({
  data: { institutionId, userId: req.user?.id || null, action, module: 'SUBSCRIPTIONS', entity, entityId, newValues: values, ipAddress: req.ip || '', userAgent: req.get?.('user-agent') || '' },
}).catch(() => {});

// ------------------------------------------------------------------ plans
const listPlans = async (req, res, next) => {
  try {
    const plans = await prisma.subscriptionPlan.findMany({
      orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: { _count: { select: { institutions: true, subscriptions: true } } },
    });
    const forIds = [...new Set(plans.map((p) => p.forInstitutionId).filter(Boolean))];
    const names = new Map((await prisma.institution.findMany({ where: { id: { in: forIds } }, select: { id: true, name: true } })).map((i) => [i.id, i.name]));
    const customised = await prisma.institution.groupBy({ by: ['planId'], where: { planCustomised: true, planId: { not: null } }, _count: { _all: true } });
    const cMap = new Map(customised.map((c) => [c.planId, c._count._all]));
    return sendSuccess(res, plans.map((p) => ({
      ...p,
      institutionCount: p._count.institutions,
      customisedCount: cMap.get(p.id) || 0,
      forInstitutionName: p.forInstitutionId ? names.get(p.forInstitutionId) || null : null,
    })), 'Plans retrieved successfully');
  } catch (err) { return next(err); }
};

const getPlan = async (req, res, next) => {
  try {
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: req.params.id }, include: { _count: { select: { institutions: true } } } });
    if (!plan) throw new NotFoundError('Plan not found');
    return sendSuccess(res, plan, 'Plan retrieved');
  } catch (err) { return next(err); }
};

const assertForInstitution = async (data) => {
  if (data.kind === 'CUSTOM' && data.forInstitutionId) {
    const inst = await prisma.institution.findUnique({ where: { id: data.forInstitutionId }, select: { id: true } });
    if (!inst) throw new ValidationError('The institution this custom plan is for was not found');
  }
};

const createPlan = async (req, res, next) => {
  try {
    const data = engine.parsePlanInput({ kind: 'CUSTOM', ...req.body }, { creating: true });
    await assertForInstitution(data);
    const plan = await prisma.subscriptionPlan.create({ data: { ...data, priceMonthly: 0, priceYearly: 0 } });
    await audit(req, 'PLAN_CREATED', 'SubscriptionPlan', plan.id, { name: plan.name, kind: plan.kind, pricePerStudent: plan.pricePerStudent, modules: plan.modules });
    return sendSuccess(res, plan, `Plan "${plan.name}" created`, 201);
  } catch (err) { return next(err); }
};

/** Edit a plan. When its modules changed, the answer says how many institutions would follow (propagate). */
const updatePlan = async (req, res, next) => {
  try {
    const before = await prisma.subscriptionPlan.findUnique({ where: { id: req.params.id } });
    if (!before) throw new NotFoundError('Plan not found');
    const body = { ...req.body };
    // the module list and its switched-off sub-modules are validated together
    if (body.disabledFeatures !== undefined && body.modules === undefined) body.modules = before.modules;
    const data = engine.parsePlanInput(body);
    if (before.code && data.kind === 'CUSTOM') throw new ValidationError('A main plan (Basic / Standard / Premium) cannot be turned into a custom plan');
    await assertForInstitution({ kind: data.kind || before.kind, forInstitutionId: data.forInstitutionId });
    const plan = await prisma.subscriptionPlan.update({ where: { id: before.id }, data });
    const accessChanged = JSON.stringify(before.modules) !== JSON.stringify(plan.modules) || JSON.stringify(before.disabledFeatures || []) !== JSON.stringify(plan.disabledFeatures || []);
    await audit(req, 'PLAN_UPDATED', 'SubscriptionPlan', plan.id, { changed: Object.keys(data), accessChanged });
    const follow = accessChanged ? await engine.propagatePlan(prisma, plan.id, { dryRun: true }) : null;
    return sendSuccess(res, { plan, accessChanged, follow }, `Plan "${plan.name}" saved`);
  } catch (err) { return next(err); }
};

const createDefaultPlans = async (req, res, next) => {
  try {
    const created = await engine.ensureDefaultPlans(prisma);
    await audit(req, 'PLAN_DEFAULTS_CREATED', 'SubscriptionPlan', null, created);
    return sendSuccess(res, created, created.plans || created.addOns ? `Created ${created.plans} plan(s) and ${created.addOns} add-on(s)` : 'The standard plans and add-ons already exist');
  } catch (err) { return next(err); }
};

/** POST /plans/:id/propagate { dryRun } — institutions on the plan (not customised ones) get its current modules. */
const propagatePlan = async (req, res, next) => {
  try {
    const dryRun = req.body?.dryRun !== false;
    const r = await engine.propagatePlan(prisma, req.params.id, { dryRun, userId: req.user.id });
    if (!dryRun) await audit(req, 'PLAN_PROPAGATED', 'SubscriptionPlan', req.params.id, { updated: r.update.length, skippedCustomised: r.skippedCustomised.length });
    return sendSuccess(res, r, dryRun ? `${r.update.length} institution(s) would change` : `${r.update.length} institution(s) updated`);
  } catch (err) { return next(err); }
};

// ------------------------------------------------------------------ add-ons
const listAddOns = async (req, res, next) => {
  try {
    return sendSuccess(res, await prisma.planAddOn.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }), 'Add-ons');
  } catch (err) { return next(err); }
};
const createAddOn = async (req, res, next) => {
  try {
    const data = engine.parseAddOnInput(req.body, { creating: true });
    if (await prisma.planAddOn.findUnique({ where: { code: data.code } })) throw new ValidationError(`An add-on with code ${data.code} already exists`);
    const row = await prisma.planAddOn.create({ data });
    await audit(req, 'PLAN_ADDON_CREATED', 'PlanAddOn', row.id, data);
    return sendSuccess(res, row, `Add-on "${row.name}" created`, 201);
  } catch (err) { return next(err); }
};
const updateAddOn = async (req, res, next) => {
  try {
    const before = await prisma.planAddOn.findUnique({ where: { id: req.params.id } });
    if (!before) throw new NotFoundError('Add-on not found');
    const data = engine.parseAddOnInput(req.body);
    delete data.code; // the code is how institutions refer to it — fixed once created
    const row = await prisma.planAddOn.update({ where: { id: before.id }, data });
    await audit(req, 'PLAN_ADDON_UPDATED', 'PlanAddOn', row.id, data);
    return sendSuccess(res, row, `Add-on "${row.name}" saved`);
  } catch (err) { return next(err); }
};

// ------------------------------------------------------------------ one institution's plan
const institutionPlan = async (req, res, next) => {
  try {
    const inst = await prisma.institution.findUnique({ where: { id: req.params.id }, select: { id: true, name: true, type: true, planId: true, planAddOns: true, planCustomised: true, pendingPlanChange: true } });
    if (!inst) throw new NotFoundError('Institution not found');
    const [status, plans, addOns, subscriptions] = await Promise.all([
      engine.planStatus(prisma, inst.id),
      prisma.subscriptionPlan.findMany({ where: { isActive: true, OR: [{ kind: 'MAIN' }, { forInstitutionId: inst.id }, { kind: 'CUSTOM', forInstitutionId: null }] }, orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }] }),
      prisma.planAddOn.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      prisma.subscription.findMany({ where: { institutionId: inst.id }, orderBy: { startDate: 'desc' }, take: 10, include: { plan: { select: { name: true } } } }),
    ]);
    let currentQuote = null;
    if (inst.planId) {
      const plan = plans.find((p) => p.id === inst.planId) || await prisma.subscriptionPlan.findUnique({ where: { id: inst.planId } });
      if (plan) currentQuote = engine.quote(plan, inst.type, await engine.loadAddOns(prisma, inst.planAddOns).catch(() => []), status.students);
    }
    let pending = null;
    if (inst.pendingPlanChange?.planId) {
      const p = await prisma.subscriptionPlan.findUnique({ where: { id: inst.pendingPlanChange.planId }, select: { name: true } });
      pending = { ...inst.pendingPlanChange, planName: p?.name || null };
    }
    const priced = plans.map((p) => ({ ...p, price: engine.priceFor(p, inst.type) }));
    return sendSuccess(res, { institution: inst, status, currentQuote, pending, plans: priced, addOns, subscriptions }, 'Institution plan');
  } catch (err) { return next(err); }
};

const previewInstitutionPlan = async (req, res, next) => {
  try {
    const { planId, addOns = [], when } = req.body || {};
    if (!planId) throw new ValidationError('Choose a plan');
    return sendSuccess(res, await engine.previewPlanChange(prisma, req.params.id, { planId, addOns, when }), 'Plan change preview');
  } catch (err) { return next(err); }
};

/** Creates an invoice from worked-out lines (GST added like every other invoice). */
const createPlanInvoice = async ({ req, institution, planName, period, lines, studentCount, subscriptionId = null, dueInDays = 15 }) => {
  const { getGstProfile, computeGstBreakdown, generateInvoiceNumber } = billing._internals;
  const baseAmount = round2(lines.reduce((s, l) => s + l.amount, 0));
  if (!(baseAmount > 0)) throw new ValidationError('Nothing to invoice — the amount is zero');
  const gstProfile = await getGstProfile();
  const gstRate = 18;
  const { cgst, sgst, igst, taxAmount } = computeGstBreakdown(baseAmount, gstRate, institution.state, gstProfile.companyState);
  const invoice = await prisma.invoice.create({
    data: {
      invoiceNumber: await generateInvoiceNumber(), institutionId: institution.id, subscriptionId, planName, billingPeriod: period,
      studentCount, lineItems: lines, baseAmount, gstRate, sacCode: '998313', institutionGstin: institution.gstin || null, placeOfSupply: institution.state,
      cgst, sgst, igst, totalAmount: round2(baseAmount + taxAmount), status: 'PENDING', dueDate: new Date(Date.now() + Number(dueInDays || 15) * 86400000),
    },
  });
  await prisma.auditLog.create({
    data: { institutionId: institution.id, userId: req.user.id, action: 'INVOICE_GENERATED', module: 'BILLING', entity: 'Invoice', entityId: invoice.id, newValues: JSON.stringify({ invoiceNumber: invoice.invoiceNumber, totalAmount: invoice.totalAmount, fromPlan: true }), ipAddress: req.ip || '', userAgent: req.get?.('user-agent') || '' },
  }).catch(() => {});
  return invoice;
};

/** POST /institutions/:id/plan { planId, addOns, when, createDifferenceInvoice } */
const changeInstitutionPlan = async (req, res, next) => {
  try {
    const { planId, addOns = [], when, createDifferenceInvoice } = req.body || {};
    if (!planId) throw new ValidationError('Choose a plan');
    const r = await engine.applyPlanChange(prisma, req.params.id, { planId, addOns, when, userId: req.user.id, source: 'MANUAL' });
    let invoice = null;
    if (!r.scheduled && createDifferenceInvoice && r.preview.difference > 0) {
      const institution = await prisma.institution.findUnique({ where: { id: req.params.id } });
      invoice = await createPlanInvoice({
        req, institution, planName: r.preview.plan.name, period: `Upgrade to ${r.preview.plan.name} — rest of the current term`, studentCount: r.preview.quote.studentCount, subscriptionId: r.subscription.id,
        lines: [{ label: `Upgrade to ${r.preview.plan.name}: difference for the rest of the term (until ${new Date(r.preview.renewalDate).toLocaleDateString('en-IN')})`, qty: 1, rate: r.preview.difference, amount: r.preview.difference }],
      });
    }
    const msg = r.scheduled
      ? `${r.preview.plan.name} will apply on ${new Date(r.effectiveDate).toLocaleDateString('en-IN')} (the renewal date)`
      : `${r.preview.institution.name} is now on ${r.preview.plan.name}${invoice ? ` — invoice ${invoice.invoiceNumber} created for the difference` : ''}`;
    return sendSuccess(res, { scheduled: r.scheduled, effectiveDate: r.effectiveDate || null, changes: r.preview.changes, subscription: r.subscription || null, invoice }, msg);
  } catch (err) { return next(err); }
};

const resetInstitutionPlan = async (req, res, next) => {
  try {
    const r = await engine.resetToPlan(prisma, req.params.id, { userId: req.user.id });
    return sendSuccess(res, r, 'Modules reset to the plan');
  } catch (err) { return next(err); }
};

const cancelPendingPlan = async (req, res, next) => {
  try {
    const { Prisma } = require('@prisma/client');
    const inst = await prisma.institution.findUnique({ where: { id: req.params.id }, select: { id: true, pendingPlanChange: true } });
    if (!inst) throw new NotFoundError('Institution not found');
    if (!inst.pendingPlanChange) throw new ValidationError('No plan change is scheduled');
    await prisma.institution.update({ where: { id: inst.id }, data: { pendingPlanChange: Prisma.DbNull } });
    await audit(req, 'PLAN_CHANGE_CANCELLED', 'Institution', inst.id, inst.pendingPlanChange, inst.id);
    return sendSuccess(res, null, 'Scheduled plan change cancelled');
  } catch (err) { return next(err); }
};

// ------------------------------------------------------------------ invoices from the plan
const planInvoiceLines = async (institutionId, includeSetupFee) => {
  if (!institutionId) throw new ValidationError('Choose the institution to invoice');
  const institution = await prisma.institution.findUnique({ where: { id: institutionId } });
  if (!institution) throw new NotFoundError('Institution not found');
  if (!institution.planId) throw new ValidationError('This institution is not on a plan — choose one first');
  const plan = await engine.loadPlan(prisma, institution.planId);
  const addOnRows = await engine.loadAddOns(prisma, institution.planAddOns).catch(() => []);
  const students = await engine.activeStudentCount(prisma, institutionId);
  const q = engine.quote(plan, institution.type, addOnRows, students);
  const part = q.cycles > 1 ? ` (1/${q.cycles} — ${engine.CYCLE_LABEL[q.cycle]})` : '';
  // one billing period: every yearly line divided by the number of periods (half-year = ÷2, month = ÷12)
  const lines = q.lines.map((l) => ({ label: `${l.label}${part}`, qty: l.qty, rate: round2(l.rate / q.cycles), amount: round2(l.amount / q.cycles) }));
  const previous = await prisma.invoice.count({ where: { institutionId, status: { not: 'CANCELLED' } } });
  const setup = includeSetupFee === undefined ? previous === 0 : includeSetupFee === true;
  if (setup && q.setupFee > 0) lines.push({ label: 'One-time setup (data import, training, configuration)', qty: 1, rate: q.setupFee, amount: q.setupFee });
  const sub = await prisma.subscription.findFirst({ where: { institutionId, status: 'ACTIVE' }, orderBy: { startDate: 'desc' } });
  return { institution, plan, quote: q, lines, includeSetupFee: setup, subscription: sub, baseAmount: round2(lines.reduce((s, l) => s + l.amount, 0)) };
};

const previewPlanInvoice = async (req, res, next) => {
  try {
    const { institutionId, includeSetupFee } = req.body || {};
    const r = await planInvoiceLines(institutionId, includeSetupFee);
    const { getGstProfile, computeGstBreakdown } = billing._internals;
    const gst = computeGstBreakdown(r.baseAmount, 18, r.institution.state, (await getGstProfile()).companyState);
    return sendSuccess(res, { plan: r.plan.name, studentCount: r.quote.studentCount, cycle: r.quote.cycle, lines: r.lines, includeSetupFee: r.includeSetupFee, baseAmount: r.baseAmount, gst, totalAmount: round2(r.baseAmount + gst.taxAmount), minimumApplied: r.quote.minimumApplied }, 'Invoice preview');
  } catch (err) { return next(err); }
};

const generatePlanInvoice = async (req, res, next) => {
  try {
    const { institutionId, includeSetupFee, dueInDays } = req.body || {};
    const r = await planInvoiceLines(institutionId, includeSetupFee);
    const period = `${r.plan.name} plan — ${r.quote.cycles > 1 ? `one ${engine.CYCLE_LABEL[r.quote.cycle]}` : '1 year'} (${r.quote.studentCount} students)`;
    const invoice = await createPlanInvoice({ req, institution: r.institution, planName: r.plan.name, period, lines: r.lines, studentCount: r.quote.studentCount, subscriptionId: r.subscription?.id || null, dueInDays });
    return sendSuccess(res, invoice, `Invoice ${invoice.invoiceNumber} created`, 201);
  } catch (err) { return next(err); }
};

module.exports = {
  listPlans, getPlan, createPlan, updatePlan, createDefaultPlans, propagatePlan,
  listAddOns, createAddOn, updateAddOn,
  institutionPlan, previewInstitutionPlan, changeInstitutionPlan, resetInstitutionPlan, cancelPendingPlan,
  previewPlanInvoice, generatePlanInvoice,
};
