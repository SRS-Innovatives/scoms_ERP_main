/**
 * Ready-made fee set-ups per institution type (School, College, Autonomous college, University):
 * fee categories, fee heads, concession schemes and sensible Fee Policy settings.
 *
 * Applying a template only ADDS what is missing (matched by code) — an existing category, head or
 * scheme is never changed or removed, so it is safe on an institution that is already running and
 * safe to apply twice. The Fee Policy part is optional (includePolicy) and only sets the keys the
 * template lists. Fee structures (amounts per class) are not created: amounts differ per institution
 * and are set up in the Fee Structure Builder from these heads.
 *
 * Used by Institute Admin → Fee Policy → "Start from a template" (preview first) and by Super Admin
 * onboarding (the new institution starts with its type's template).
 */
const { parsePolicyInput, HOLD_TYPES } = require('./feePolicy');

const cat = (code, name, description, sortOrder) => ({ code, name, description, sortOrder });
// head(code, name, category, { optional, lateFee, tax, description })
const head = (code, name, category, o = {}) => ({
  code, name, category, description: o.description || null,
  mandatory: !o.optional, lateFeeApplicable: !!o.lateFee, taxApplicable: !!o.tax,
});
const scheme = (code, name, type, valueType, value, description, maxAmount = null) => ({ code, name, type, valueType, value, description, maxAmount });

const CATEGORIES = {
  ACAD: cat('ACAD', 'Academic', 'Admission, tuition and other academic fees', 1),
  EXAM: cat('EXAM', 'Examination', 'Examination, university and certificate fees', 2),
  TRANS: cat('TRANS', 'Transport', 'Bus / transport fees', 3),
  HOSTEL: cat('HOSTEL', 'Hostel & Mess', 'Hostel room and mess charges', 4),
  OTHER: cat('OTHER', 'Other Charges', 'Books, uniform, activities and similar', 5),
  DEP: cat('DEP', 'Deposits', 'Refundable deposits', 6),
};

const COMMON_COLLEGE_HEADS = [
  head('ADM', 'Admission Fee', 'ACAD', { description: 'Charged once, at admission' }),
  head('TUITION', 'Tuition Fee', 'ACAD', { lateFee: true, description: 'Per semester or year' }),
  head('SPECIAL', 'Special Fee', 'ACAD'),
  head('LAB', 'Laboratory Fee', 'ACAD'),
  head('LIB', 'Library Fee', 'ACAD'),
  head('HOSTEL', 'Hostel Fee', 'HOSTEL', { optional: true, lateFee: true }),
  head('MESS', 'Mess Fee', 'HOSTEL', { optional: true }),
  head('TRANSPORT', 'Transport Fee', 'TRANS', { optional: true, lateFee: true }),
  head('CAUTION', 'Caution Deposit (refundable)', 'DEP', { optional: true }),
];
const OWN_EXAM_HEADS = [
  head('EXAMPAPER', 'Examination Fee (per paper)', 'EXAM'),
  head('SUPPLY', 'Supplementary / Arrear Exam Fee', 'EXAM', { optional: true }),
  head('REVAL', 'Revaluation Fee', 'EXAM', { optional: true }),
  head('TRANSCRIPT', 'Transcript / Certificate Fee', 'EXAM', { optional: true }),
];

const TEMPLATES = {
  SCHOOL: {
    label: 'School',
    description: 'Term or monthly billing, class-wise fees, transport by route, sibling and staff-ward concessions, RTE free seats. No holds.',
    categories: ['ACAD', 'EXAM', 'TRANS', 'OTHER', 'DEP'],
    heads: [
      head('ADM', 'Admission Fee', 'ACAD', { description: 'Charged once, at admission' }),
      head('TUITION', 'Tuition Fee', 'ACAD', { lateFee: true, description: 'Monthly or per term' }),
      head('ANNUAL', 'Annual / Development Charges', 'ACAD'),
      head('EXAM', 'Examination Fee', 'EXAM'),
      head('COMPUTER', 'Computer / Lab Fee', 'ACAD', { optional: true }),
      head('TRANSPORT', 'Transport Fee', 'TRANS', { optional: true, lateFee: true, description: 'By route / stop' }),
      head('BOOKS', 'Books & Stationery', 'OTHER', { optional: true }),
      head('UNIFORM', 'Uniform', 'OTHER', { optional: true }),
      head('ACTIVITY', 'Activity / Sports Fee', 'OTHER', { optional: true }),
      head('CAUTION', 'Caution Deposit (refundable)', 'DEP', { optional: true }),
    ],
    schemes: [
      scheme('SIBLING', 'Sibling Discount', 'CONCESSION', 'PERCENT', 10, 'For the second and later child studying here'),
      scheme('STAFFWARD', 'Staff Ward Concession', 'CONCESSION', 'PERCENT', 50, 'Children of our staff'),
      scheme('RTE', 'RTE Free Seat (25% quota)', 'WAIVER', 'PERCENT', 100, 'Right to Education Act admissions — fees reimbursed by the government'),
      scheme('MERIT', 'Merit Scholarship', 'SCHOLARSHIP', 'PERCENT', 25, 'For top performers'),
    ],
    policy: {
      partialPayment: 'ALLOWED', lateFeeOrder: 'SEPARATE', holds: [],
      remindersEnabled: true, reminderBeforeDays: 3, reminderOnDueDate: true, reminderAfterEveryDays: 7, reminderAfterMaxTimes: 3, reminderRecipients: 'PARENT',
      autoAssignOnAdmission: true, autoAssignOnPromotion: true, midYearChange: 'PRORATA', onLeaving: 'STOP_FUTURE',
      previousYearDues: 'ALLOW', carryForward: 'KEEP', promotionWithDues: 'WARN',
    },
  },
  COLLEGE: {
    label: 'College (affiliated)',
    description: 'Semester billing, quota-wise structures, government post-matric scholarships, university exam and registration fees collected for the university, optional hostel and transport.',
    categories: ['ACAD', 'EXAM', 'TRANS', 'HOSTEL', 'DEP'],
    heads: [
      ...COMMON_COLLEGE_HEADS,
      head('UNIEXAM', 'University Examination Fee', 'EXAM', { description: 'Collected and passed on to the university' }),
      head('UNIREG', 'University Registration / Affiliation Fee', 'EXAM', { description: 'Collected and passed on to the university' }),
    ],
    schemes: [
      scheme('POSTMATRIC', 'Post-Matric Scholarship (Govt)', 'SCHOLARSHIP', 'PERCENT', 100, 'SC / ST / OBC / minority government scholarship'),
      scheme('FIRSTGRAD', 'First Graduate Concession', 'CONCESSION', 'PERCENT', 100, 'First in the family to attend college (tuition)'),
      scheme('MERIT', 'Merit Scholarship', 'SCHOLARSHIP', 'PERCENT', 25, 'For top performers'),
      scheme('SPORTS', 'Sports Quota Concession', 'CONCESSION', 'PERCENT', 25, 'Admitted under the sports quota'),
    ],
    policy: {
      partialPayment: 'ALLOWED', lateFeeOrder: 'SEPARATE', holds: [],
      remindersEnabled: true, reminderBeforeDays: 5, reminderOnDueDate: true, reminderAfterEveryDays: 7, reminderAfterMaxTimes: 3, reminderRecipients: 'BOTH',
      autoAssignOnAdmission: true, autoAssignOnPromotion: true, midYearChange: 'FULL', onLeaving: 'KEEP',
      previousYearDues: 'ALLOW', carryForward: 'KEEP', promotionWithDues: 'WARN',
    },
  },
  AUTONOMOUS_COLLEGE: {
    label: 'Autonomous college',
    description: 'Like a college, plus its own examination fees (per paper, arrear / supplementary, revaluation, transcripts). Hall ticket held while fees are overdue.',
    categories: ['ACAD', 'EXAM', 'TRANS', 'HOSTEL', 'DEP'],
    heads: [
      ...COMMON_COLLEGE_HEADS,
      ...OWN_EXAM_HEADS,
      head('UNIREG', 'University Registration Fee', 'EXAM', { description: 'Collected and passed on to the university' }),
    ],
    schemes: [
      scheme('POSTMATRIC', 'Post-Matric Scholarship (Govt)', 'SCHOLARSHIP', 'PERCENT', 100, 'SC / ST / OBC / minority government scholarship'),
      scheme('FIRSTGRAD', 'First Graduate Concession', 'CONCESSION', 'PERCENT', 100, 'First in the family to attend college (tuition)'),
      scheme('MERIT', 'Merit Scholarship', 'SCHOLARSHIP', 'PERCENT', 25, 'For top performers'),
      scheme('SPORTS', 'Sports Quota Concession', 'CONCESSION', 'PERCENT', 25, 'Admitted under the sports quota'),
    ],
    policy: {
      partialPayment: 'ALLOWED', lateFeeOrder: 'SEPARATE', holds: ['HALL_TICKET'], holdTrigger: 'ANY_OVERDUE', holdIncludeLateFee: true,
      remindersEnabled: true, reminderBeforeDays: 5, reminderOnDueDate: true, reminderAfterEveryDays: 7, reminderAfterMaxTimes: 3, reminderRecipients: 'BOTH',
      autoAssignOnAdmission: true, autoAssignOnPromotion: true, midYearChange: 'FULL', onLeaving: 'KEEP',
      previousYearDues: 'ALLOW', carryForward: 'KEEP', promotionWithDues: 'WARN',
    },
  },
  UNIVERSITY: {
    label: 'University',
    description: 'Programme and batch-wise fees, own examinations, convocation, hostel room types. Results and certificates held while fees are overdue; previous-year dues cleared first.',
    categories: ['ACAD', 'EXAM', 'TRANS', 'HOSTEL', 'DEP'],
    heads: [
      ...COMMON_COLLEGE_HEADS,
      head('DEV', 'Development Fee', 'ACAD'),
      head('CREDIT', 'Credit-based Course Fee', 'ACAD', { optional: true, description: 'Per credit, for credit-based programmes' }),
      ...OWN_EXAM_HEADS,
      head('CONVOCATION', 'Convocation Fee', 'EXAM', { optional: true }),
    ],
    schemes: [
      scheme('POSTMATRIC', 'Post-Matric Scholarship (Govt)', 'SCHOLARSHIP', 'PERCENT', 100, 'SC / ST / OBC / minority government scholarship'),
      scheme('MERIT', 'Merit Scholarship', 'SCHOLARSHIP', 'PERCENT', 25, 'For top performers'),
      scheme('NEEDBASED', 'Need-based Fee Waiver', 'WAIVER', 'PERCENT', 50, 'Low family income, on documents'),
      scheme('SPORTS', 'Sports Quota Concession', 'CONCESSION', 'PERCENT', 25, 'Admitted under the sports quota'),
    ],
    policy: {
      partialPayment: 'ALLOWED', lateFeeOrder: 'SEPARATE', holds: ['RESULTS', 'CERTIFICATES'], holdTrigger: 'ANY_OVERDUE', holdIncludeLateFee: true,
      remindersEnabled: true, reminderBeforeDays: 7, reminderOnDueDate: true, reminderAfterEveryDays: 7, reminderAfterMaxTimes: 4, reminderRecipients: 'BOTH',
      autoAssignOnAdmission: true, autoAssignOnPromotion: true, midYearChange: 'FULL', onLeaving: 'KEEP',
      previousYearDues: 'AUTO_ADJUST', carryForward: 'KEEP', promotionWithDues: 'WARN',
    },
  },
};

// every template's policy must be valid — fail at load, not when someone applies it
Object.values(TEMPLATES).forEach((t) => parsePolicyInput(t.policy));

const POLICY_LABELS = {
  partialPayment: 'Part payments', lateFeeOrder: 'Late fee', holds: 'Holds while fees are overdue', holdTrigger: 'Hold starts',
  holdIncludeLateFee: 'Late fee counts for holds', remindersEnabled: 'Automatic reminders', reminderBeforeDays: 'Reminder days before due',
  reminderOnDueDate: 'Reminder on the due date', reminderAfterEveryDays: 'Reminder every N days overdue', reminderAfterMaxTimes: 'Most overdue reminders',
  reminderRecipients: 'Reminders go to', autoAssignOnAdmission: 'Assign fees on admission', autoAssignOnPromotion: 'Assign fees on promotion',
  midYearChange: 'Mid-year change', onLeaving: 'When a student leaves', previousYearDues: 'Previous year dues',
  carryForward: 'Unpaid fees at year end', promotionWithDues: 'Promotion with unpaid fees',
};
const show = (key, v) => (key === 'holds' ? (v && v.length ? v.map((h) => HOLD_TYPES[h] || h).join(', ') : 'none') : typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v));

const listTemplates = () => Object.entries(TEMPLATES).map(([type, t]) => ({ type, label: t.label, description: t.description, heads: t.heads.length, schemes: t.schemes.length }));

/** What applying would do, without changing anything. */
const planTemplate = async (db, institutionId, type) => {
  const { ValidationError } = require('../errors/customErrors');
  const { getFeePolicy } = require('./feePolicy');
  const t = TEMPLATES[type];
  if (!t) throw new ValidationError(`Unknown template ${type} (choose ${Object.keys(TEMPLATES).join(', ')})`);
  const [cats, heads, schemes, policy] = await Promise.all([
    db.feeCategory.findMany({ where: { institutionId }, select: { code: true } }),
    db.feeHead.findMany({ where: { institutionId }, select: { code: true } }),
    db.concessionScheme.findMany({ where: { institutionId }, select: { code: true } }),
    getFeePolicy(db, institutionId),
  ]);
  const has = (rows) => new Set(rows.map((r) => String(r.code).toUpperCase()));
  const [c, h, s] = [has(cats), has(heads), has(schemes)];
  const policyChanges = Object.entries(t.policy)
    .filter(([k, v]) => JSON.stringify(policy[k]) !== JSON.stringify(v))
    .map(([k, v]) => ({ key: k, label: POLICY_LABELS[k] || k, from: show(k, policy[k]), to: show(k, v) }));
  return {
    type, label: t.label, description: t.description,
    categories: t.categories.map((code) => ({ ...CATEGORIES[code], exists: c.has(code) })),
    heads: t.heads.map((x) => ({ ...x, exists: h.has(x.code) })),
    schemes: t.schemes.map((x) => ({ ...x, exists: s.has(x.code) })),
    policyChanges,
  };
};

/**
 * Adds the template's missing categories, heads and schemes; with includePolicy also sets its policy keys.
 * `db` may be a transaction (onboarding). → { created: { categories, heads, schemes }, policyChanged: [...keys] }
 */
const applyTemplate = async (db, institutionId, type, { includePolicy = false, userId = null } = {}) => {
  const plan = await planTemplate(db, institutionId, type);
  const t = TEMPLATES[type];
  const created = { categories: 0, heads: 0, schemes: 0 };

  for (const cdef of plan.categories.filter((x) => !x.exists)) {
    await db.feeCategory.upsert({ where: { institutionId_code: { institutionId, code: cdef.code } }, update: {}, create: { institutionId, code: cdef.code, name: cdef.name, description: cdef.description, sortOrder: cdef.sortOrder } });
    created.categories += 1;
  }
  const catIds = new Map((await db.feeCategory.findMany({ where: { institutionId, code: { in: t.categories } }, select: { id: true, code: true } })).map((r) => [r.code, r.id]));
  for (const hdef of plan.heads.filter((x) => !x.exists)) {
    await db.feeHead.upsert({
      where: { institutionId_code: { institutionId, code: hdef.code } },
      update: {},
      create: {
        institutionId, code: hdef.code, name: hdef.name, description: hdef.description, categoryId: catIds.get(hdef.category) || null,
        mandatory: hdef.mandatory, lateFeeApplicable: hdef.lateFeeApplicable, taxApplicable: hdef.taxApplicable, createdById: userId,
      },
    });
    created.heads += 1;
  }
  for (const sdef of plan.schemes.filter((x) => !x.exists)) {
    await db.concessionScheme.upsert({
      where: { institutionId_code: { institutionId, code: sdef.code } },
      update: {},
      create: { institutionId, code: sdef.code, name: sdef.name, type: sdef.type, valueType: sdef.valueType, value: sdef.value, maxAmount: sdef.maxAmount, description: sdef.description, isActive: true },
    });
    created.schemes += 1;
  }

  let policyChanged = [];
  if (includePolicy && plan.policyChanges.length) {
    const data = parsePolicyInput(t.policy);
    await db.feePolicy.upsert({ where: { institutionId }, create: { institutionId, ...data, updatedById: userId }, update: { ...data, updatedById: userId } });
    policyChanged = plan.policyChanges.map((p) => p.key);
  }

  await db.auditLog.create({
    data: { institutionId, userId, action: 'FEE_TEMPLATE_APPLIED', module: 'FEES', entity: 'Institution', entityId: institutionId, newValues: { type, created, policyChanged } },
  }).catch(() => {});
  return { type, label: t.label, created, policyChanged };
};

module.exports = { TEMPLATES, listTemplates, planTemplate, applyTemplate };
