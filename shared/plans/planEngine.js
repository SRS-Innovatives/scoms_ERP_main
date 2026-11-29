/**
 * Plans & packages — Basic / Standard / Premium (MAIN), plans made for one institution or group
 * (CUSTOM), and paid add-ons (Hostel, Transport …).
 *
 * A plan decides which modules and sub-modules an institution has, its price per student, the
 * yearly minimum, the setup fee, the billing cycle and an optional student / staff limit.
 *   apply      the institution's modules + sub-modules become exactly the plan's (+ add-ons); a
 *              Subscription row records the agreed price (a snapshot — later plan edits never
 *              rewrite history). Data of switched-off modules is never deleted, only hidden.
 *   customised Super Admin may still tick extras for one institution; it is then marked customised
 *              and "Reset to plan" puts it back. Editing a plan updates only institutions that
 *              are on it and not customised (after a preview).
 *   schedule   a change can wait for the renewal date (default for a downgrade); the plan job
 *              applies it when due.
 *   quote      active students × (price + add-ons per student), the minimum when that is less,
 *              flat add-ons, the setup fee on the first invoice; GST is added by billing.
 */
const { OPTIONAL_MODULE_KEYS, MODULE_CATALOG } = require('../constants/institutionModules');
const { FEATURES_BY_KEY, sanitizeFeatureKeys } = require('../constants/featureCatalog');
const { ValidationError, NotFoundError } = require('../errors/customErrors');

const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const DAY = 24 * 60 * 60 * 1000;
const CYCLES = { YEARLY: 1, HALF_YEARLY: 2, MONTHLY: 12 };
const CYCLE_LABEL = { YEARLY: 'year', HALF_YEARLY: 'half-year', MONTHLY: 'month' };
const TYPES = ['SCHOOL', 'COLLEGE', 'AUTONOMOUS_COLLEGE', 'UNIVERSITY'];
const MODULE_LABEL = Object.fromEntries(MODULE_CATALOG.map((m) => [m.key, m.label]));
const label = (k) => MODULE_LABEL[k] || k;
const list = (v) => (Array.isArray(v) ? v : []);

// ---------------------------------------------------------------- the ready-made plans and add-ons
const BASIC_MODULES = ['student', 'staff', 'attendance', 'timetable', 'examination', 'fee', 'communication', 'homework', 'academic_calendar', 'certificates', 'gallery', 'reports'];
const STANDARD_MODULES = [...BASIC_MODULES, 'library', 'transport', 'front_office', 'visitor_management', 'pre_admission', 'ptm', 'messaging', 'events_clubs', 'grievance_feedback', 'discipline', 'health', 'inventory', 'alumni', 'expense_management'];
const college = (perStudent, minAnnual, setupFee) => ({ perStudent, minAnnual, setupFee });

const DEFAULT_PLANS = [
  {
    code: 'BASIC', name: 'Basic', sortOrder: 1, description: 'Everything to run a school day to day: students, staff, attendance, timetable, exams, fees, communication.',
    pricePerStudent: 350, minAnnualAmount: 30000, setupFee: 15000,
    priceByType: { COLLEGE: college(450, 75000, 40000), AUTONOMOUS_COLLEGE: college(450, 75000, 40000), UNIVERSITY: college(450, 75000, 75000) },
    modules: BASIC_MODULES,
    disabledFeatures: ['reports.builder', 'reports.attention', 'fee.policy', 'attendance.biometric', 'communication.whatsapp', 'communication.scheduled', 'examination.analysis', 'examination.question_bank', 'examination.practice_tests'],
  },
  {
    code: 'STANDARD', name: 'Standard', sortOrder: 2, description: 'Basic plus library, transport, front office, admissions, PTM, messaging and the full reports module.',
    pricePerStudent: 499, minAnnualAmount: 40000, setupFee: 15000,
    priceByType: { COLLEGE: college(649, 100000, 40000), AUTONOMOUS_COLLEGE: college(649, 100000, 40000), UNIVERSITY: college(649, 100000, 75000) },
    modules: STANDARD_MODULES,
    disabledFeatures: ['reports.builder', 'attendance.biometric', 'examination.practice_tests'],
  },
  {
    code: 'PREMIUM', name: 'Premium', sortOrder: 3, description: 'Everything: hostel, payroll, HR, placement, research, AI tutor, workflows and every advanced feature.',
    pricePerStudent: 699, minAnnualAmount: 60000, setupFee: 15000,
    priceByType: { COLLEGE: college(949, 150000, 40000), AUTONOMOUS_COLLEGE: college(949, 150000, 40000), UNIVERSITY: college(949, 150000, 75000) },
    modules: [...OPTIONAL_MODULE_KEYS],
    disabledFeatures: [],
  },
];

const DEFAULT_ADDONS = [
  { code: 'HOSTEL', name: 'Hostel', description: 'Hostel rooms, attendance, mess fee and visitors', modules: ['hostel'], pricePerStudent: 60, sortOrder: 1 },
  { code: 'TRANSPORT', name: 'Transport', description: 'Routes, vehicles, drivers and transport fees', modules: ['transport'], pricePerStudent: 40, sortOrder: 2 },
  { code: 'PAYROLL', name: 'Payroll', description: 'Salary structure, payslips and statutory deductions', modules: ['payroll'], pricePerStudent: 40, sortOrder: 3 },
  { code: 'PLACEMENT', name: 'Placement', description: 'Internships, placement drives and offers', modules: ['placement'], pricePerStudent: 50, sortOrder: 4 },
  { code: 'WHITE_LABEL', name: 'White-label mobile apps', description: 'Student and staff apps under the institution\'s own name and logo', modules: [], flatPrice: 35000, sortOrder: 5 },
];

/** Creates the three main plans and the add-ons if they don't exist yet. Never changes an existing one. */
const ensureDefaultPlans = async (db) => {
  const created = { plans: 0, addOns: 0 };
  for (const p of DEFAULT_PLANS) {
    if (await db.subscriptionPlan.findUnique({ where: { code: p.code } })) continue;
    await db.subscriptionPlan.create({
      data: {
        ...p, kind: 'MAIN', priceMonthly: 0, priceYearly: 0, maxStudents: 0, maxStaff: 0, billingCycle: 'YEARLY',
        modules: p.modules, disabledFeatures: p.disabledFeatures, priceByType: p.priceByType,
      },
    });
    created.plans += 1;
  }
  for (const a of DEFAULT_ADDONS) {
    if (await db.planAddOn.findUnique({ where: { code: a.code } })) continue;
    await db.planAddOn.create({ data: { ...a, modules: a.modules } });
    created.addOns += 1;
  }
  return created;
};

// ---------------------------------------------------------------- validation of what an admin types
const cleanModules = (modules) => {
  if (!Array.isArray(modules)) throw new ValidationError('modules must be a list of module keys');
  const bad = modules.filter((m) => !OPTIONAL_MODULE_KEYS.includes(m));
  if (bad.length) throw new ValidationError(`Unknown module(s): ${bad.join(', ')}`);
  const out = [...new Set(modules)];
  // an empty list would mean "every module" to the rest of the system — never allow it
  if (!out.length) throw new ValidationError('A plan must include at least one module');
  return out;
};
const cleanFeatures = (keys) => {
  if (keys === undefined || keys === null) return [];
  if (!Array.isArray(keys)) throw new ValidationError('disabledFeatures must be a list of sub-module keys');
  const bad = keys.filter((k) => !FEATURES_BY_KEY[k]);
  if (bad.length) throw new ValidationError(`Unknown sub-module(s): ${bad.join(', ')}`);
  return sanitizeFeatureKeys(keys).sort();
};
const money = (v, name) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new ValidationError(`${name} must be zero or more`);
  return round2(n);
};

/** Body of a create / edit → Prisma data. Only fields present in the body are returned (edit-friendly). */
const parsePlanInput = (body = {}, { creating = false } = {}) => {
  const d = {};
  if (creating || body.name !== undefined) {
    if (!String(body.name || '').trim()) throw new ValidationError('Plan name is required');
    d.name = String(body.name).trim().slice(0, 80);
  }
  if (body.kind !== undefined) {
    if (!['MAIN', 'CUSTOM'].includes(body.kind)) throw new ValidationError('kind must be MAIN or CUSTOM');
    d.kind = body.kind;
  }
  if (body.description !== undefined) d.description = body.description ? String(body.description).slice(0, 500) : null;
  if (body.notes !== undefined) d.notes = body.notes ? String(body.notes).slice(0, 2000) : null;
  if (creating || body.pricePerStudent !== undefined) d.pricePerStudent = money(body.pricePerStudent ?? 0, 'Price per student');
  if (body.minAnnualAmount !== undefined) d.minAnnualAmount = money(body.minAnnualAmount, 'Minimum per year');
  if (body.setupFee !== undefined) d.setupFee = money(body.setupFee, 'Setup fee');
  if (body.billingCycle !== undefined) {
    if (!CYCLES[body.billingCycle]) throw new ValidationError(`billingCycle must be one of ${Object.keys(CYCLES).join(', ')}`);
    d.billingCycle = body.billingCycle;
  }
  if (body.maxStudents !== undefined) d.maxStudents = Math.max(0, parseInt(body.maxStudents, 10) || 0);
  if (body.maxStaff !== undefined) d.maxStaff = Math.max(0, parseInt(body.maxStaff, 10) || 0);
  if (body.smsCreditsIncluded !== undefined) d.smsCreditsIncluded = Math.max(0, parseInt(body.smsCreditsIncluded, 10) || 0);
  if (body.showUpsell !== undefined) d.showUpsell = body.showUpsell === true;
  if (body.isActive !== undefined) d.isActive = body.isActive === true;
  if (body.sortOrder !== undefined) d.sortOrder = parseInt(body.sortOrder, 10) || 0;
  if (body.forInstitutionId !== undefined) d.forInstitutionId = body.forInstitutionId || null;
  if (creating || body.modules !== undefined) d.modules = cleanModules(body.modules ?? []);
  if (body.disabledFeatures !== undefined || d.modules) {
    // only sub-modules of included modules can be "off" — the others are off with their module anyway
    const mods = d.modules || null;
    const feats = cleanFeatures(body.disabledFeatures ?? []);
    d.disabledFeatures = mods ? feats.filter((k) => mods.includes(FEATURES_BY_KEY[k].module)) : feats;
  }
  if (body.priceByType !== undefined) {
    if (body.priceByType === null) d.priceByType = null;
    else {
      if (typeof body.priceByType !== 'object') throw new ValidationError('priceByType must be an object');
      const out = {};
      for (const [t, v] of Object.entries(body.priceByType)) {
        if (!TYPES.includes(t)) throw new ValidationError(`Unknown institution type ${t}`);
        if (!v) continue;
        out[t] = { perStudent: money(v.perStudent ?? 0, `${t} price per student`), minAnnual: money(v.minAnnual ?? 0, `${t} minimum`), setupFee: money(v.setupFee ?? 0, `${t} setup fee`) };
      }
      d.priceByType = Object.keys(out).length ? out : null;
    }
  }
  if (d.kind === 'MAIN') d.forInstitutionId = null;
  return d;
};

const parseAddOnInput = (body = {}, { creating = false } = {}) => {
  const d = {};
  if (creating || body.code !== undefined) {
    const code = String(body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    if (!code) throw new ValidationError('Add-on code is required');
    d.code = code.slice(0, 40);
  }
  if (creating || body.name !== undefined) {
    if (!String(body.name || '').trim()) throw new ValidationError('Add-on name is required');
    d.name = String(body.name).trim().slice(0, 80);
  }
  if (body.description !== undefined) d.description = body.description ? String(body.description).slice(0, 300) : null;
  if (body.modules !== undefined) {
    if (!Array.isArray(body.modules)) throw new ValidationError('modules must be a list');
    const bad = body.modules.filter((m) => !OPTIONAL_MODULE_KEYS.includes(m));
    if (bad.length) throw new ValidationError(`Unknown module(s): ${bad.join(', ')}`);
    d.modules = [...new Set(body.modules)];
  }
  if (creating || body.pricePerStudent !== undefined) d.pricePerStudent = money(body.pricePerStudent ?? 0, 'Price per student');
  if (body.flatPrice !== undefined) d.flatPrice = money(body.flatPrice, 'Flat price');
  if (body.isActive !== undefined) d.isActive = body.isActive === true;
  if (body.sortOrder !== undefined) d.sortOrder = parseInt(body.sortOrder, 10) || 0;
  return d;
};

// ---------------------------------------------------------------- what a plan gives and costs
/** The modules + switched-off sub-modules an institution gets from a plan and its add-ons. */
const effectiveAccess = (plan, addOns = []) => {
  const base = list(plan.modules).filter((m) => OPTIONAL_MODULE_KEYS.includes(m));
  const extra = addOns.flatMap((a) => list(a.modules)).filter((m) => OPTIONAL_MODULE_KEYS.includes(m));
  const modules = [...new Set([...base, ...extra])];
  // sub-modules off only for modules that come from the plan itself (an add-on's module is fully on)
  const disabledFeatures = list(plan.disabledFeatures).filter((k) => FEATURES_BY_KEY[k] && base.includes(FEATURES_BY_KEY[k].module) && !extra.includes(FEATURES_BY_KEY[k].module)).sort();
  return { modules, disabledFeatures };
};

/** The plan's price for this institution type: { perStudent, minAnnual, setupFee }. */
const priceFor = (plan, institutionType) => {
  const t = plan.priceByType && plan.priceByType[institutionType];
  return t
    ? { perStudent: round2(t.perStudent), minAnnual: round2(t.minAnnual), setupFee: round2(t.setupFee) }
    : { perStudent: round2(plan.pricePerStudent), minAnnual: round2(plan.minAnnualAmount), setupFee: round2(plan.setupFee) };
};

const activeStudentCount = (db, institutionId) => db.student.count({ where: { institutionId, deletedAt: null, status: 'ACTIVE' } });
const activeStaffCount = (db, institutionId) => db.staff.count({ where: { institutionId, status: 'ACTIVE' } });

/**
 * What a year costs, and one billing period of it.
 * → { studentCount, lines: [{ label, qty, rate, amount }], annual, minimumApplied, perCycle, cycle, cycles, setupFee }
 */
const quote = (plan, institutionType, addOns, studentCount) => {
  const p = priceFor(plan, institutionType);
  const lines = [{ label: `${plan.name} plan — per student per year`, qty: studentCount, rate: p.perStudent, amount: round2(studentCount * p.perStudent) }];
  addOns.forEach((a) => {
    if (a.pricePerStudent > 0) lines.push({ label: `${a.name} add-on — per student per year`, qty: studentCount, rate: round2(a.pricePerStudent), amount: round2(studentCount * a.pricePerStudent) });
  });
  const variable = round2(lines.reduce((s, l) => s + l.amount, 0));
  let minimumApplied = false;
  if (variable < p.minAnnual) {
    lines.push({ label: `Minimum yearly amount for the ${plan.name} plan`, qty: 1, rate: round2(p.minAnnual - variable), amount: round2(p.minAnnual - variable) });
    minimumApplied = true;
  }
  addOns.forEach((a) => {
    if (a.flatPrice > 0) lines.push({ label: `${a.name} add-on — per year`, qty: 1, rate: round2(a.flatPrice), amount: round2(a.flatPrice) });
  });
  const annual = round2(lines.reduce((s, l) => s + l.amount, 0));
  const cycle = plan.billingCycle || 'YEARLY';
  const cycles = CYCLES[cycle] || 1;
  return { studentCount, lines, annual, minimumApplied, cycle, cycles, perCycle: round2(annual / cycles), setupFee: p.setupFee, perStudent: p.perStudent, minAnnual: p.minAnnual };
};

// ---------------------------------------------------------------- loading
const loadPlan = async (db, planId) => {
  const plan = await db.subscriptionPlan.findUnique({ where: { id: planId } });
  if (!plan) throw new NotFoundError('Plan not found');
  return plan;
};
const loadAddOns = async (db, codes) => {
  const wanted = [...new Set(list(codes).map(String))];
  if (!wanted.length) return [];
  const rows = await db.planAddOn.findMany({ where: { code: { in: wanted } } });
  const missing = wanted.filter((c) => !rows.find((r) => r.code === c));
  if (missing.length) throw new ValidationError(`Unknown add-on(s): ${missing.join(', ')}`);
  return rows.sort((a, b) => a.sortOrder - b.sortOrder);
};
const loadInstitution = async (db, institutionId) => {
  const inst = await db.institution.findUnique({
    where: { id: institutionId },
    select: { id: true, name: true, type: true, modules: true, disabledFeatures: true, planId: true, planName: true, planAddOns: true, planCustomised: true, pendingPlanChange: true },
  });
  if (!inst) throw new NotFoundError('Institution not found');
  return inst;
};
const activeSubscription = (db, institutionId) => db.subscription.findFirst({ where: { institutionId, status: 'ACTIVE' }, orderBy: { startDate: 'desc' } });

/** Modules an institution has now (null / empty modules = every module, as everywhere else). */
const currentAccess = (inst) => ({
  modules: Array.isArray(inst.modules) && inst.modules.length ? inst.modules.filter((m) => OPTIONAL_MODULE_KEYS.includes(m)) : [...OPTIONAL_MODULE_KEYS],
  disabledFeatures: list(inst.disabledFeatures).slice().sort(),
});

const sameAccess = (a, b) => JSON.stringify([...a.modules].sort()) === JSON.stringify([...b.modules].sort())
  && JSON.stringify([...a.disabledFeatures].sort()) === JSON.stringify([...b.disabledFeatures].sort());

/** What changes for the users: modules switched on / off, sub-modules switched on / off. */
const diffAccess = (from, to) => {
  const on = to.modules.filter((m) => !from.modules.includes(m));
  const off = from.modules.filter((m) => !to.modules.includes(m));
  const featureState = (acc, k) => acc.modules.includes(FEATURES_BY_KEY[k].module) && !acc.disabledFeatures.includes(k);
  const keys = Object.keys(FEATURES_BY_KEY).filter((k) => to.modules.includes(FEATURES_BY_KEY[k].module) && from.modules.includes(FEATURES_BY_KEY[k].module));
  return {
    modulesOn: on.map((k) => ({ key: k, label: label(k) })),
    modulesOff: off.map((k) => ({ key: k, label: label(k) })),
    featuresOn: keys.filter((k) => !featureState(from, k) && featureState(to, k)).map((k) => ({ key: k, label: FEATURES_BY_KEY[k].label, module: label(FEATURES_BY_KEY[k].module) })),
    featuresOff: keys.filter((k) => featureState(from, k) && !featureState(to, k)).map((k) => ({ key: k, label: FEATURES_BY_KEY[k].label, module: label(FEATURES_BY_KEY[k].module) })),
  };
};

// ---------------------------------------------------------------- previews and changes
/**
 * What moving an institution to a plan would do — nothing is changed.
 * when: 'NOW' | 'RENEWAL' | undefined (upgrade → NOW, downgrade → RENEWAL when there is a renewal date)
 */
const previewPlanChange = async (db, institutionId, { planId, addOns = [], when } = {}) => {
  const [inst, plan, addOnRows, students, sub] = await Promise.all([
    loadInstitution(db, institutionId), loadPlan(db, planId), loadAddOns(db, addOns), activeStudentCount(db, institutionId), activeSubscription(db, institutionId),
  ]);
  if (!plan.isActive) throw new ValidationError(`The ${plan.name} plan is switched off`);
  if (plan.kind === 'CUSTOM' && plan.forInstitutionId && plan.forInstitutionId !== institutionId) throw new ValidationError(`${plan.name} is a custom plan made for another institution`);
  if (!Array.isArray(plan.modules) || !plan.modules.length) throw new ValidationError(`${plan.name} has no modules chosen yet — edit the plan first`);

  const from = currentAccess(inst);
  const to = effectiveAccess(plan, addOnRows);
  const newQuote = quote(plan, inst.type, addOnRows, students);
  let oldQuote = null;
  if (inst.planId) {
    const oldPlan = await db.subscriptionPlan.findUnique({ where: { id: inst.planId } });
    if (oldPlan) oldQuote = quote(oldPlan, inst.type, await loadAddOns(db, inst.planAddOns).catch(() => []), students);
  }
  const isUpgrade = !oldQuote || newQuote.annual >= oldQuote.annual;
  const renewalDate = sub && sub.endDate > new Date() ? sub.endDate : null;
  const effective = when === 'NOW' || when === 'RENEWAL' ? when : (!isUpgrade && renewalDate ? 'RENEWAL' : 'NOW');
  if (effective === 'RENEWAL' && !renewalDate) throw new ValidationError('There is no active subscription with a renewal date — apply the plan now instead');

  // the rest of the current term is charged at the new price (upgrade applied now)
  let difference = 0;
  if (effective === 'NOW' && oldQuote && renewalDate && newQuote.annual > oldQuote.annual) {
    const total = Math.max(1, (sub.endDate - sub.startDate) / DAY);
    const left = Math.max(0, (sub.endDate - new Date()) / DAY);
    difference = round2((newQuote.annual - oldQuote.annual) * (left / total));
  }
  // extras ticked on top of the current plan that the change removes
  let lostExtras = [];
  if (inst.planCustomised && inst.planId) {
    const oldPlan = await db.subscriptionPlan.findUnique({ where: { id: inst.planId } });
    if (oldPlan) {
      const planned = effectiveAccess(oldPlan, await loadAddOns(db, inst.planAddOns).catch(() => []));
      lostExtras = from.modules.filter((m) => !planned.modules.includes(m) && !to.modules.includes(m)).map((k) => ({ key: k, label: label(k) }));
    }
  }
  return {
    institution: { id: inst.id, name: inst.name, type: inst.type },
    plan: { id: plan.id, name: plan.name, kind: plan.kind },
    addOns: addOnRows.map((a) => ({ code: a.code, name: a.name })),
    changes: diffAccess(from, to),
    unchanged: sameAccess(from, to),
    quote: newQuote,
    currentQuote: oldQuote,
    isUpgrade,
    effective,
    renewalDate,
    difference,
    lostExtras,
    studentLimit: plan.maxStudents > 0 ? { limit: plan.maxStudents, students, over: students > plan.maxStudents } : null,
  };
};

/** Switches the modules and records the subscription. `db` may be a transaction. */
const applyNow = async (db, institutionId, { plan, addOnRows, userId, source }) => {
  const inst = await loadInstitution(db, institutionId);
  const access = effectiveAccess(plan, addOnRows);
  const students = await activeStudentCount(db, institutionId);
  const q = quote(plan, inst.type, addOnRows, students);
  const sub = await activeSubscription(db, institutionId);
  const now = new Date();
  // same term continues on a change; a first plan starts a one-year term
  const endDate = sub && sub.endDate > now ? sub.endDate : new Date(now.getTime() + 365 * DAY);
  if (sub) await db.subscription.updateMany({ where: { institutionId, status: 'ACTIVE' }, data: { status: 'CHANGED', endedAt: now } });
  const subscription = await db.subscription.create({
    data: {
      institutionId, planId: plan.id, startDate: now, endDate, status: 'ACTIVE',
      addOns: addOnRows.map((a) => a.code), pricePerStudent: round2(q.perStudent + addOnRows.reduce((s, a) => s + a.pricePerStudent, 0)), minAnnualAmount: q.minAnnual, billingCycle: plan.billingCycle,
    },
  });
  const { Prisma } = require('@prisma/client');
  await db.institution.update({
    where: { id: institutionId },
    data: {
      modules: access.modules,
      disabledFeatures: access.disabledFeatures.length ? access.disabledFeatures : Prisma.DbNull,
      planId: plan.id, planName: plan.name, planAddOns: addOnRows.map((a) => a.code), planCustomised: false, pendingPlanChange: Prisma.DbNull,
    },
  });
  await db.auditLog.create({
    data: {
      institutionId, userId: userId || null, action: 'PLAN_APPLIED', module: 'INSTITUTION', entity: 'Institution', entityId: institutionId,
      oldValues: { planId: inst.planId, planName: inst.planName, addOns: inst.planAddOns || [], modules: currentAccess(inst).modules },
      newValues: { planId: plan.id, planName: plan.name, addOns: addOnRows.map((a) => a.code), modules: access.modules, source: source || 'MANUAL', subscriptionId: subscription.id },
    },
  }).catch(() => {});
  return { subscription, access, quote: q };
};

/** Moves an institution to a plan now, or schedules it for the renewal date. */
const applyPlanChange = async (db, institutionId, { planId, addOns = [], when, userId, source } = {}) => {
  const preview = await previewPlanChange(db, institutionId, { planId, addOns, when });
  if (preview.effective === 'RENEWAL') {
    await db.institution.update({
      where: { id: institutionId },
      data: { pendingPlanChange: { planId, addOns: preview.addOns.map((a) => a.code), effectiveDate: preview.renewalDate, requestedById: userId || null, requestedAt: new Date() } },
    });
    await db.auditLog.create({
      data: { institutionId, userId: userId || null, action: 'PLAN_CHANGE_SCHEDULED', module: 'INSTITUTION', entity: 'Institution', entityId: institutionId, newValues: { planId, planName: preview.plan.name, addOns: preview.addOns.map((a) => a.code), effectiveDate: preview.renewalDate } },
    }).catch(() => {});
    return { scheduled: true, effectiveDate: preview.renewalDate, preview };
  }
  const plan = await loadPlan(db, planId);
  const addOnRows = await loadAddOns(db, addOns);
  // a transaction client (onboarding) has no $transaction of its own — it already is one
  const r = db.$transaction
    ? await db.$transaction((tx) => applyNow(tx, institutionId, { plan, addOnRows, userId, source }))
    : await applyNow(db, institutionId, { plan, addOnRows, userId, source });
  return { scheduled: false, preview, ...r };
};

/** Puts the institution's modules back to exactly its plan (drops the extras ticked on top). */
const resetToPlan = async (db, institutionId, { userId } = {}) => {
  const inst = await loadInstitution(db, institutionId);
  if (!inst.planId) throw new ValidationError('This institution is not on a plan');
  const plan = await loadPlan(db, inst.planId);
  const access = effectiveAccess(plan, await loadAddOns(db, inst.planAddOns));
  const { Prisma } = require('@prisma/client');
  await db.institution.update({ where: { id: institutionId }, data: { modules: access.modules, disabledFeatures: access.disabledFeatures.length ? access.disabledFeatures : Prisma.DbNull, planCustomised: false } });
  await db.auditLog.create({ data: { institutionId, userId: userId || null, action: 'PLAN_RESET', module: 'INSTITUTION', entity: 'Institution', entityId: institutionId, newValues: { planId: plan.id, modules: access.modules } } }).catch(() => {});
  return { changes: diffAccess(currentAccess(inst), access), access };
};

/** After Super Admin edits one institution's modules by hand: is it still exactly its plan? */
const refreshCustomised = async (db, institutionId) => {
  const inst = await loadInstitution(db, institutionId);
  if (!inst.planId) return false;
  const plan = await db.subscriptionPlan.findUnique({ where: { id: inst.planId } });
  if (!plan || !Array.isArray(plan.modules)) return false;
  const customised = !sameAccess(currentAccess(inst), effectiveAccess(plan, await loadAddOns(db, inst.planAddOns).catch(() => [])));
  if (customised !== inst.planCustomised) await db.institution.update({ where: { id: institutionId }, data: { planCustomised: customised } });
  return customised;
};

/**
 * After a plan's modules were edited: bring the institutions on it (not customised ones) up to date.
 * dryRun → who would change, and how.
 */
const propagatePlan = async (db, planId, { dryRun = true, userId } = {}) => {
  const plan = await loadPlan(db, planId);
  const insts = await db.institution.findMany({ where: { planId }, select: { id: true, name: true, modules: true, disabledFeatures: true, planAddOns: true, planCustomised: true } });
  const out = { plan: { id: plan.id, name: plan.name }, update: [], skippedCustomised: [], unchanged: 0 };
  for (const i of insts) {
    if (i.planCustomised) { out.skippedCustomised.push({ id: i.id, name: i.name }); continue; }
    const to = effectiveAccess(plan, await loadAddOns(db, i.planAddOns).catch(() => []));
    const from = currentAccess(i);
    if (sameAccess(from, to)) { out.unchanged += 1; continue; }
    out.update.push({ id: i.id, name: i.name, changes: diffAccess(from, to) });
    if (!dryRun) {
      const { Prisma } = require('@prisma/client');
      await db.institution.update({ where: { id: i.id }, data: { modules: to.modules, disabledFeatures: to.disabledFeatures.length ? to.disabledFeatures : Prisma.DbNull } });
      await db.auditLog.create({ data: { institutionId: i.id, userId: userId || null, action: 'PLAN_UPDATED_FOR_INSTITUTION', module: 'INSTITUTION', entity: 'Institution', entityId: i.id, newValues: { planId, modules: to.modules } } }).catch(() => {});
    }
  }
  return out;
};

/** Plan changes scheduled for the renewal date that are now due. Returns how many were applied. */
const runDuePlanChanges = async (db, now = new Date()) => {
  const { Prisma } = require('@prisma/client');
  const insts = await db.institution.findMany({ where: { pendingPlanChange: { not: Prisma.DbNull } }, select: { id: true, pendingPlanChange: true } });
  let applied = 0;
  for (const i of insts) {
    const p = i.pendingPlanChange;
    if (!p || !p.planId || !p.effectiveDate || new Date(p.effectiveDate) > now) continue;
    try {
      const plan = await loadPlan(db, p.planId);
      const addOnRows = await loadAddOns(db, p.addOns);
      await db.$transaction((tx) => applyNow(tx, i.id, { plan, addOnRows, userId: p.requestedById, source: 'SCHEDULED' }));
      applied += 1;
    } catch (err) {
      require('../utils/logger').error(`Scheduled plan change failed for institution ${i.id}: ${err.message}`);
    }
  }
  return applied;
};

/**
 * Institute Admin "Your plan": plan, add-ons, renewal, students used against the limit, and the
 * modules they don't have with the cheapest main plan that includes each (when the plan shows them).
 */
const planStatus = async (db, institutionId) => {
  const inst = await loadInstitution(db, institutionId);
  const [students, staff, sub] = await Promise.all([activeStudentCount(db, institutionId), activeStaffCount(db, institutionId), activeSubscription(db, institutionId)]);
  if (!inst.planId) return { onPlan: false, students, staff };
  const plan = await db.subscriptionPlan.findUnique({ where: { id: inst.planId } });
  if (!plan) return { onPlan: false, students, staff };
  const addOnRows = await loadAddOns(db, inst.planAddOns).catch(() => []);
  const access = currentAccess(inst);
  let upsell = [];
  if (plan.showUpsell) {
    const mains = await db.subscriptionPlan.findMany({ where: { kind: 'MAIN', isActive: true }, orderBy: { sortOrder: 'asc' }, select: { name: true, modules: true } });
    const addOns = await db.planAddOn.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' }, select: { name: true, modules: true } });
    upsell = OPTIONAL_MODULE_KEYS.filter((m) => !access.modules.includes(m)).map((m) => {
      const inPlan = mains.find((p) => list(p.modules).includes(m));
      const inAddOn = addOns.find((a) => list(a.modules).includes(m));
      return { key: m, label: label(m), plan: inPlan?.name || null, addOn: inAddOn?.name || null };
    }).filter((u) => u.plan || u.addOn);
  }
  const limit = plan.maxStudents > 0 ? plan.maxStudents : null;
  const usage = limit ? Math.round((students / limit) * 1000) / 10 : null;
  return {
    onPlan: true,
    plan: { name: plan.name, kind: plan.kind, description: plan.description, billingCycle: plan.billingCycle },
    addOns: addOnRows.map((a) => ({ code: a.code, name: a.name })),
    customised: inst.planCustomised,
    renewalDate: sub?.endDate || null,
    pendingChange: inst.pendingPlanChange ? { effectiveDate: inst.pendingPlanChange.effectiveDate } : null,
    students,
    staff,
    studentLimit: limit,
    staffLimit: plan.maxStaff > 0 ? plan.maxStaff : null,
    usagePercent: usage,
    nearLimit: usage !== null && usage >= 90,
    overLimit: limit !== null && students > limit,
    modules: access.modules.map((k) => ({ key: k, label: label(k) })),
    upsell,
  };
};

module.exports = {
  DEFAULT_PLANS, DEFAULT_ADDONS, CYCLES, CYCLE_LABEL,
  ensureDefaultPlans, parsePlanInput, parseAddOnInput,
  effectiveAccess, priceFor, quote, activeStudentCount,
  previewPlanChange, applyPlanChange, applyNow, resetToPlan, refreshCustomised, propagatePlan, runDuePlanChanges, planStatus,
  loadPlan, loadAddOns, currentAccess, diffAccess,
};
