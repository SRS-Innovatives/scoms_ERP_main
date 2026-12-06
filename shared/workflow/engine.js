/**
 * Workflow Engine — connects the Institute Admin's approval chains to real requests.
 *
 * A school sets up a chain per request type (Institute Admin → Workflow Engine), e.g.
 * Staff leave: HOD → Principal. While that chain is ACTIVE (and the workflow_engine module
 * is on), every new request of that type goes through it:
 *   - each step's approvers (users with that role) are told, and decide it in
 *     Staff portal → My Approvals (or Admin → Workflow Engine → My Approvals);
 *   - APPROVE moves it to the next step; the last approval applies the real outcome with
 *     the same code the single-step approval uses (leave approved, expense approved,
 *     concession applied to the fee…);
 *   - REJECT at any step ends it, and the requester is told;
 *   - the Institute Admin may decide any step directly (override) — the chain ends there.
 * With no active chain the request is decided exactly as before (single step).
 *
 * A running request keeps the steps it started with (WorkflowInstance.steps), so editing
 * a chain never moves a request that is already on its way. Nobody approves their own
 * request — the Institute Admin decides those.
 */
const prisma = require('../database/client');
const logger = require('../utils/logger');
const { pushNotification, pushNotificationToMany } = require('../utils/notificationCenter');
const { ROLES } = require('../constants/roles');
const { NotFoundError, ValidationError, BusinessRuleError, AuthorizationError } = require('../errors/customErrors');
const { getInstitutionEnabledModules } = require('../appModules/resolveAppModules');

const MODULE_KEY = 'workflow_engine';
const MAX_COMMENT = 500;

const ROLE_LABELS = {
  INSTITUTE_ADMIN: 'Institute Admin', PRINCIPAL: 'Principal', VICE_PRINCIPAL: 'Vice Principal', HOD: 'HOD',
  TEACHER: 'Teacher', STAFF: 'Staff', ACCOUNTANT: 'Accountant', LIBRARIAN: 'Librarian',
  TRANSPORT_MANAGER: 'Transport Manager', HOSTEL_WARDEN: 'Hostel Warden', EXAM_ADMIN: 'Exam Admin',
  PLACEMENT_OFFICER: 'Placement Officer',
};
const roleLabel = (r) => ROLE_LABELS[r] || String(r || '').replace(/_/g, ' ');
/** Roles a chain step may name — the institution's own people (not students/parents/platform). */
const APPROVER_ROLES = Object.keys(ROLE_LABELS);

const fmtDay = (d) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const days = (l) => `${fmtDay(l.startDate)} – ${fmtDay(l.endDate)}`;
const fullName = (p) => [p?.firstName, p?.lastName].filter(Boolean).join(' ').trim();
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

// ----------------------------------------------------------------------------------
// The request types a chain can be linked to. Each knows how to load its record, who
// asked for it, how to describe it to an approver, and how to apply the final decision.
// ----------------------------------------------------------------------------------
const leaveDecision = async (db, leave, decision, user) =>
  db.leaveRequest.update({
    where: { id: leave.id },
    data: { status: decision, approvedBy: user.email || leave.approvedBy || null },
    omit: { attachmentUrl: true },
  });

/** The school's Institute Admins — told the outcome of the requests only they can raise (exit, purchase order). */
const tellAdmins = async (institutionId, title, message, link) => {
  const admins = await prisma.user.findMany({ where: { institutionId, role: ROLES.INSTITUTE_ADMIN, status: 'ACTIVE' }, select: { id: true } });
  if (admins.length) await pushNotificationToMany({ userIds: admins.map((a) => a.id), institutionId, title, message, type: 'APPROVAL', link }).catch(() => {});
};

const REQUEST_TYPES = {
  STAFF_LEAVE: {
    label: 'Staff leave',
    load: (id, institutionId) => prisma.leaveRequest.findFirst({
      where: { id, institutionId, staffId: { not: null } },
      omit: { attachmentUrl: true },
      include: { staff: { select: { firstName: true, lastName: true, designation: true, userId: true } } },
    }),
    isOpen: (r) => r.status === 'PENDING',
    requesterUserId: (r) => r.staff?.userId || null,
    describe: (r) => ({ title: `${fullName(r.staff) || 'Staff member'} — ${r.type} leave`, detail: `${days(r)} · ${r.reason}` }),
    finalize: async (r, decision, user) => {
      const updated = await leaveDecision(prisma, r, decision, user);
      // best-effort: a failed notification never undoes the decision
      await pushNotification({
        userId: r.staff?.userId, institutionId: r.institutionId,
        title: `Leave ${decision === 'APPROVED' ? 'Approved' : 'Rejected'}`,
        message: `Your leave request for ${days(r)} was ${decision.toLowerCase()}.`,
        type: 'LEAVE', link: '/staff/leave/apply',
      }).catch(() => {});
      return updated;
    },
  },

  STUDENT_LEAVE: {
    label: 'Student leave',
    load: (id, institutionId) => prisma.leaveRequest.findFirst({
      where: { id, institutionId, studentId: { not: null } },
      omit: { attachmentUrl: true },
      include: {
        student: {
          select: {
            firstName: true, lastName: true, userId: true, rollNumber: true,
            section: { select: { name: true, semester: { select: { course: { select: { name: true } } } } } },
            parents: { select: { parent: { select: { userId: true } } } },
          },
        },
      },
    }),
    isOpen: (r) => r.status === 'PENDING',
    requesterUserId: (r) => r.student?.userId || null,
    describe: (r) => {
      const cls = [r.student?.section?.semester?.course?.name, r.student?.section?.name].filter(Boolean).join(' - ');
      return { title: `${fullName(r.student) || 'Student'}${cls ? ` (${cls})` : ''} — ${r.type} leave`, detail: `${days(r)} · ${r.reason}` };
    },
    finalize: async (r, decision, user) => {
      const updated = await leaveDecision(prisma, r, decision, user);
      const title = `Leave ${decision === 'APPROVED' ? 'Approved' : 'Rejected'}`;
      const parentIds = [...new Set((r.student?.parents || []).map((p) => p.parent?.userId).filter(Boolean))];
      await Promise.all([
        pushNotification({ userId: r.student?.userId, institutionId: r.institutionId, title, message: `Your leave request for ${days(r)} was ${decision.toLowerCase()}.`, type: 'LEAVE', link: '/student/leave' }),
        parentIds.length
          ? pushNotificationToMany({ userIds: parentIds, institutionId: r.institutionId, title, message: `${r.student?.firstName || 'Your child'}'s leave request for ${days(r)} was ${decision.toLowerCase()}.`, type: 'LEAVE', link: '/student/leave' })
          : null,
      ]).catch(() => {});
      return updated;
    },
  },

  EXPENSE: {
    label: 'Expense',
    load: (id, institutionId) => prisma.expense.findFirst({ where: { id, institutionId } }),
    isOpen: (r) => r.status === 'PENDING',
    requesterUserId: (r) => r.requestedById || null,
    describe: (r) => ({ title: `${r.title} — ${rupees(r.amount)}`, detail: `${String(r.category).replace(/_/g, ' ')} · ${fmtDay(r.expenseDate)}${r.description ? ` · ${r.description}` : ''}` }),
    finalize: async (r, decision, user, comment) => {
      const updated = await prisma.expense.update({
        where: { id: r.id },
        data: decision === 'APPROVED'
          ? { status: 'APPROVED', approvedById: user.id, approvedAt: new Date(), rejectionReason: null }
          : { status: 'REJECTED', approvedById: user.id, approvedAt: new Date(), rejectionReason: comment },
      });
      if (r.requestedById) {
        await prisma.user.findUnique({ where: { id: r.requestedById }, select: { role: true } }).then((u) => pushNotification({
          userId: r.requestedById, institutionId: r.institutionId,
          title: `Expense ${decision === 'APPROVED' ? 'Approved' : 'Rejected'}`,
          message: `"${r.title}" (${rupees(r.amount)}) was ${decision.toLowerCase()}${decision === 'REJECTED' && comment ? `: ${comment}` : '.'}`,
          type: 'EXPENSE', link: u?.role === ROLES.INSTITUTE_ADMIN ? '/admin/finance/expenses' : '/staff/finance/expenses',
        })).catch(() => {});
      }
      return updated;
    },
  },

  FEE_CONCESSION: {
    label: 'Fee concession / scholarship',
    load: (id, institutionId) => prisma.concessionApplication.findFirst({
      where: { id, institutionId },
      include: {
        scheme: { select: { name: true } },
        student: { select: { firstName: true, lastName: true, admissionNumber: true, section: { select: { name: true } } } },
        feeAssignment: { select: { feeStructure: { select: { name: true } } } },
      },
    }),
    isOpen: (r) => r.status === 'PENDING',
    requesterUserId: (r) => r.requestedById || null,
    describe: (r) => ({
      title: `${fullName(r.student) || 'Student'} — ${r.scheme?.name || 'Concession'} ${rupees(r.amount)}`,
      detail: `${r.feeAssignment?.feeStructure?.name || 'Fee'}${r.student?.admissionNumber ? ` · ${r.student.admissionNumber}` : ''} · ${r.reason}`,
    }),
    finalize: async (r, decision, user, comment) => {
      // required lazily: shared/fees/concession.js pulls in the fee item helpers
      const { decideConcession } = require('../fees/concession');
      return decideConcession({
        applicationId: r.id, institutionId: r.institutionId, reviewerId: user.id,
        decision: decision === 'APPROVED' ? 'APPROVE' : 'REJECT', remarks: comment, decidedBy: 'the approval chain',
      });
    },
  },

  // Raised by the Institute Admin once library, fees and hostel are all cleared ("Send for approval").
  // Approved → APPROVED (the admin then completes it as before); rejected → back to CLEARANCE_PENDING
  // so the office can sort it out and send it again (the reason stays in the chain's history).
  STUDENT_EXIT: {
    label: 'Student exit / TC',
    load: (id, institutionId) => prisma.studentExitRecord.findFirst({
      where: { id, institutionId },
      include: {
        student: {
          select: {
            firstName: true, lastName: true, admissionNumber: true,
            section: { select: { name: true, semester: { select: { course: { select: { name: true } } } } } },
          },
        },
      },
    }),
    isOpen: (r) => ['REQUESTED', 'CLEARANCE_PENDING'].includes(r.status) && r.libraryCleared && r.feesCleared && r.hostelCleared,
    requesterUserId: () => null, // the school office raises it
    describe: (r) => {
      const cls = [r.student?.section?.semester?.course?.name, r.student?.section?.name].filter(Boolean).join(' - ');
      const kind = r.exitType === 'TRANSFER' ? `Transfer${r.transferToInstitution ? ` to ${r.transferToInstitution}` : ''}` : 'Withdrawal';
      return {
        title: `${fullName(r.student) || 'Student'}${cls ? ` (${cls})` : ''} — ${kind}`,
        detail: `${r.student?.admissionNumber ? `${r.student.admissionNumber} · ` : ''}${r.reason} · clearance done`,
      };
    },
    finalize: async (r, decision, user, comment) => {
      const updated = await prisma.studentExitRecord.update({
        where: { id: r.id },
        data: decision === 'APPROVED' ? { status: 'APPROVED', processedById: user.id } : { status: 'CLEARANCE_PENDING' },
      });
      await tellAdmins(
        r.institutionId,
        decision === 'APPROVED' ? 'Student exit approved' : 'Student exit not approved',
        decision === 'APPROVED'
          ? `${fullName(r.student) || 'The student'}'s exit is approved — complete it to issue the TC.`
          : `${fullName(r.student) || 'The student'}'s exit was sent back: ${comment || 'no reason given'}.`,
        '/admin/student/exit',
      );
      return updated;
    },
  },

  // A new purchase order waits as AWAITING_APPROVAL while its chain runs (inventoryController).
  // Approved → ORDERED; rejected → REJECTED.
  PURCHASE_ORDER: {
    label: 'Purchase order',
    load: (id, institutionId) => prisma.purchaseOrder.findFirst({ where: { id, institutionId }, include: { vendor: { select: { name: true } } } }),
    isOpen: (r) => r.status === 'AWAITING_APPROVAL',
    requesterUserId: () => null, // the school office raises it
    describe: (r) => ({ title: `${r.poNumber} — ${r.vendor?.name || 'Vendor'} ${rupees(r.totalAmount)}`, detail: `${r.items} · ordered ${fmtDay(r.orderDate)}` }),
    finalize: async (r, decision, user, comment) => {
      const updated = await prisma.purchaseOrder.update({
        where: { id: r.id },
        data: { status: decision === 'APPROVED' ? 'ORDERED' : 'REJECTED' },
        include: { vendor: { select: { name: true } } },
      });
      await tellAdmins(
        r.institutionId,
        decision === 'APPROVED' ? 'Purchase order approved' : 'Purchase order rejected',
        decision === 'APPROVED'
          ? `${r.poNumber} (${rupees(r.totalAmount)}, ${r.vendor?.name || 'vendor'}) is approved and now ordered.`
          : `${r.poNumber} (${rupees(r.totalAmount)}) was rejected: ${comment || 'no reason given'}.`,
        '/admin/inventory/purchase',
      );
      return updated;
    },
  },
};

/** Request types whose chain may start only from an amount upwards (WorkflowDefinition.minAmount). */
const AMOUNT_TYPES = ['EXPENSE', 'PURCHASE_ORDER'];

const TYPE_KEYS = Object.keys(REQUEST_TYPES);
const typeLabel = (t) => REQUEST_TYPES[t]?.label || t;
const handlerFor = (type) => {
  const h = REQUEST_TYPES[type];
  if (!h) throw new ValidationError(`"${type}" is not a request type a chain can be linked to`);
  return h;
};

/** The steps a running request follows: the ones it started with (older rows: the chain's). */
const stepsOf = (instance) => (Array.isArray(instance.steps) ? instance.steps : instance.workflowDefinition?.steps) || [];

const isEnabled = async (institutionId) => {
  try {
    return (await getInstitutionEnabledModules(institutionId)).includes(MODULE_KEY);
  } catch {
    return false;
  }
};

// ----------------------------------------------------------------------------------
// Notifications
// ----------------------------------------------------------------------------------
const activeUserIdsWithRole = async (institutionId, role) =>
  (await prisma.user.findMany({ where: { institutionId, role, status: 'ACTIVE' }, select: { id: true } })).map((u) => u.id);

const notifyStep = async (instance, record) => {
  const steps = stepsOf(instance);
  const step = steps[instance.currentStepIndex];
  if (!step) return;
  const handler = REQUEST_TYPES[instance.entityType];
  const requester = handler.requesterUserId(record);
  const userIds = (await activeUserIdsWithRole(instance.institutionId, step.approverRole)).filter((id) => id !== requester);
  if (!userIds.length) return;
  const { title } = handler.describe(record);
  await pushNotificationToMany({
    userIds,
    institutionId: instance.institutionId,
    title: `${typeLabel(instance.entityType)} waiting for your approval`,
    message: `${title} — step ${instance.currentStepIndex + 1} of ${steps.length}.`,
    type: 'APPROVAL',
    link: step.approverRole === ROLES.INSTITUTE_ADMIN ? '/admin/workflows' : '/staff/approvals',
  });
};

// ----------------------------------------------------------------------------------
// Starting a chain (called right after a request is created)
// ----------------------------------------------------------------------------------
/**
 * Starts the school's active chain for this request type, if there is one. Returns the
 * running instance, or null when the request should be decided the usual single-step way.
 * Never throws — a chain that can't start leaves the request with its normal approval.
 */
/**
 * The school's chain that a new request of this type (and amount) would go through, or null —
 * none, switched off, the Workflow Engine module is off, or the amount is below the chain's limit.
 */
const chainFor = async (type, institutionId, amount = null) => {
  handlerFor(type);
  if (!institutionId || !(await isEnabled(institutionId))) return null;
  const definition = await prisma.workflowDefinition.findUnique({
    where: { institutionId_workflowType: { institutionId, workflowType: type } },
  });
  if (!definition || !definition.isActive || !Array.isArray(definition.steps) || !definition.steps.length) return null;
  if (AMOUNT_TYPES.includes(type) && definition.minAmount != null && Number(amount) < definition.minAmount) return null;
  return definition;
};

const startIfConfigured = async ({ type, entityId, institutionId, startedById = null, amount = null }) => {
  try {
    const definition = await chainFor(type, institutionId, amount);
    if (!definition) return null;

    const instance = await prisma.workflowInstance.create({
      data: {
        institutionId, workflowDefinitionId: definition.id, entityType: type, entityId,
        steps: definition.steps, startedById,
      },
    });
    const record = await REQUEST_TYPES[type].load(entityId, institutionId);
    if (record) notifyStep(instance, record).catch((err) => logger.warn('[Workflow] approver notification failed', { error: err.message }));
    return instance;
  } catch (err) {
    logger.error('[Workflow] could not start the approval chain — the request keeps its normal approval', { type, entityId, error: err.message });
    return null;
  }
};

// ----------------------------------------------------------------------------------
// Reading chain state
// ----------------------------------------------------------------------------------
const runningInstance = (type, entityId, institutionId) =>
  prisma.workflowInstance.findFirst({
    where: { institutionId, entityType: type, entityId, status: 'IN_PROGRESS' },
    include: { workflowDefinition: { select: { name: true, steps: true } } },
  });

const progressOf = (instance) => {
  const steps = stepsOf(instance);
  const step = steps[instance.currentStepIndex];
  return {
    instanceId: instance.id,
    chainName: instance.workflowDefinition?.name || null,
    status: instance.status,
    step: instance.currentStepIndex + 1,
    totalSteps: steps.length,
    waitingFor: step?.approverRole || null,
    waitingForLabel: step ? roleLabel(step.approverRole) : null,
    steps: steps.map((s) => ({ approverRole: s.approverRole, label: roleLabel(s.approverRole) })),
  };
};

/** { [entityId]: progress } for the rows of a list that are in a running chain. */
const chainInfoFor = async (type, entityIds, institutionId) => {
  const ids = [...new Set((entityIds || []).filter(Boolean))];
  if (!ids.length) return {};
  const running = await prisma.workflowInstance.findMany({
    where: { institutionId, entityType: type, entityId: { in: ids }, status: 'IN_PROGRESS' },
    include: { workflowDefinition: { select: { name: true, steps: true } } },
  });
  return Object.fromEntries(running.map((i) => [i.entityId, progressOf(i)]));
};

/** Adds `approvalChain` (or null) to every row of a list — for the badges on the request pages. */
const withChainInfo = async (type, rows, institutionId) => {
  const info = await chainInfoFor(type, rows.map((r) => r.id), institutionId);
  return rows.map((r) => ({ ...r, approvalChain: info[r.id] || null }));
};

const waitingMessage = (progress) =>
  `This request is in the "${progress.chainName || 'approval'}" chain — step ${progress.step} of ${progress.totalSteps}, waiting for ${progress.waitingForLabel}. It is decided in My Approvals.`;

/** For the single-step decision routes of everyone but the Institute Admin: refuse while a chain runs. */
const assertNotInChain = async (type, entityId, institutionId) => {
  const running = await runningInstance(type, entityId, institutionId);
  if (running) throw new BusinessRuleError(waitingMessage(progressOf(running)));
};

// ----------------------------------------------------------------------------------
// Deciding a step
// ----------------------------------------------------------------------------------
const isAdmin = (user) => user?.role === ROLES.INSTITUTE_ADMIN;

/**
 * Records one decision. The approver must hold the current step's role (the Institute
 * Admin may decide any step — that ends the chain with the admin's decision). The last
 * approval, or any rejection, applies the outcome to the real request.
 * Returns { instance, record, final, message }.
 */
const decide = async ({ instanceId, institutionId, user, decision, comment }) => {
  if (!['APPROVED', 'REJECTED'].includes(decision)) throw new ValidationError('decision must be APPROVED or REJECTED');
  const note = typeof comment === 'string' ? comment.trim() : '';
  if (note.length > MAX_COMMENT) throw new ValidationError(`The comment can be at most ${MAX_COMMENT} characters`);
  if (decision === 'REJECTED' && !note) throw new ValidationError('Please give a reason for rejecting');

  const instance = await prisma.workflowInstance.findFirst({
    where: { id: instanceId, institutionId },
    include: { workflowDefinition: { select: { name: true, steps: true } } },
  });
  if (!instance) throw new NotFoundError('Approval request not found');
  if (instance.status !== 'IN_PROGRESS') throw new BusinessRuleError(`This request was already ${instance.status.toLowerCase().replace('_', ' ')}`);

  const handler = REQUEST_TYPES[instance.entityType];
  if (!handler) throw new BusinessRuleError('This chain is not linked to a request type — it can only be decided from its own page');
  const steps = stepsOf(instance);
  const index = instance.currentStepIndex;
  const step = steps[index];
  if (!step) throw new BusinessRuleError('This chain has no step left to decide');

  const admin = isAdmin(user);
  if (!admin && step.approverRole !== user.role) {
    throw new AuthorizationError(`This step is waiting for ${roleLabel(step.approverRole)}, not ${roleLabel(user.role)}`);
  }

  const record = await handler.load(instance.entityId, institutionId);
  if (!record || !handler.isOpen(record)) {
    // the request was withdrawn / deleted / decided elsewhere — nothing left to approve
    await prisma.workflowInstance.updateMany({ where: { id: instance.id, status: 'IN_PROGRESS' }, data: { status: 'CANCELLED' } });
    throw new BusinessRuleError('This request is no longer pending — it was withdrawn or already decided');
  }
  if (!admin && handler.requesterUserId(record) === user.id) {
    throw new AuthorizationError("You can't approve your own request — the Institute Admin will decide it");
  }

  const isLast = index === steps.length - 1;
  // the admin deciding someone else's step is an override — it ends the chain; on the
  // admin's own step it is an ordinary decision and an approval moves on
  const override = admin && step.approverRole !== user.role;
  const final = decision === 'REJECTED' || isLast || override;
  const nextStatus = final ? decision : 'IN_PROGRESS';

  // claim this step first, so two approvers clicking at once can't both decide it
  const claimed = await prisma.workflowInstance.updateMany({
    where: { id: instance.id, status: 'IN_PROGRESS', currentStepIndex: index },
    data: final ? { status: nextStatus } : { currentStepIndex: index + 1 },
  });
  if (claimed.count === 0) throw new BusinessRuleError('Someone else just decided this step — refresh to see where it is now');

  let updatedRecord = record;
  if (final) {
    try {
      updatedRecord = await handler.finalize(record, decision, user, note || null);
    } catch (err) {
      // the outcome could not be applied (e.g. the fee has no room left for the concession) — reopen the step
      await prisma.workflowInstance.update({ where: { id: instance.id }, data: { status: 'IN_PROGRESS', currentStepIndex: index } });
      throw err;
    }
  }

  await prisma.workflowStepLog.create({
    data: {
      workflowInstanceId: instance.id,
      stepIndex: index,
      approverRole: override ? `${step.approverRole} (decided by Institute Admin)` : step.approverRole,
      decision,
      decidedById: user.id,
      comment: note || null,
    },
  });

  const after = await prisma.workflowInstance.findUnique({ where: { id: instance.id }, include: { workflowDefinition: { select: { name: true, steps: true } } } });
  if (!final) notifyStep(after, record).catch((err) => logger.warn('[Workflow] approver notification failed', { error: err.message }));

  const message = !final
    ? `Approved — sent on to ${roleLabel(steps[index + 1].approverRole)} (step ${index + 2} of ${steps.length})`
    : decision === 'APPROVED' ? 'Approved — the request is now fully approved' : 'Rejected — the requester has been told';
  return { instance: after, record: updatedRecord, final, message };
};

/** The Institute Admin decided a request from its own page while a chain was running: that decision ends the chain. */
const decideRunningAsAdmin = async ({ type, entityId, institutionId, user, decision, comment }) => {
  const running = await runningInstance(type, entityId, institutionId);
  if (!running) return null;
  return decide({ instanceId: running.id, institutionId, user, decision, comment });
};

/** The request was withdrawn/deleted: end any running chain quietly. */
const cancelRunning = async (type, entityId, institutionId) => {
  try {
    await prisma.workflowInstance.updateMany({ where: { institutionId, entityType: type, entityId, status: 'IN_PROGRESS' }, data: { status: 'CANCELLED' } });
  } catch (err) {
    logger.warn('[Workflow] could not cancel the chain of a withdrawn request', { type, entityId, error: err.message });
  }
};

// ----------------------------------------------------------------------------------
// My Approvals
// ----------------------------------------------------------------------------------
/**
 * Requests waiting for this user: the current step names their role (and it isn't their
 * own request). The Institute Admin sees every running request — they may decide any.
 */
const pendingFor = async (user, institutionId) => {
  const running = await prisma.workflowInstance.findMany({
    where: { institutionId, status: 'IN_PROGRESS', entityType: { in: TYPE_KEYS } },
    include: { workflowDefinition: { select: { name: true, steps: true } } },
    orderBy: { createdAt: 'asc' },
    take: 500,
  });
  const admin = isAdmin(user);
  const mine = running.filter((i) => admin || stepsOf(i)[i.currentStepIndex]?.approverRole === user.role);

  const rows = [];
  for (const type of TYPE_KEYS) {
    const ofType = mine.filter((i) => i.entityType === type);
    if (!ofType.length) continue;
    const handler = REQUEST_TYPES[type];
    // eslint-disable-next-line no-await-in-loop
    const records = await Promise.all(ofType.map((i) => handler.load(i.entityId, institutionId)));
    ofType.forEach((inst, k) => {
      const record = records[k];
      if (!record || !handler.isOpen(record)) return; // withdrawn — closed on the next decision attempt
      const own = handler.requesterUserId(record) === user.id;
      if (own && !admin) return;
      const progress = progressOf(inst);
      rows.push({
        id: inst.id,
        type,
        typeLabel: handler.label,
        entityId: inst.entityId,
        ...handler.describe(record),
        ...progress,
        yourTurn: progress.waitingFor === user.role,
        startedAt: inst.createdAt,
      });
    });
  }
  return rows.sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
};

/** One request's chain with every decision so far — the history panel. */
const historyOf = async (instanceId, institutionId) => {
  const instance = await prisma.workflowInstance.findFirst({
    where: { id: instanceId, institutionId },
    include: { workflowDefinition: { select: { name: true, steps: true } }, stepLogs: { orderBy: { decidedAt: 'asc' } } },
  });
  if (!instance) throw new NotFoundError('Approval request not found');
  const deciders = await prisma.user.findMany({
    where: { id: { in: instance.stepLogs.map((l) => l.decidedById).filter(Boolean) } },
    select: { id: true, email: true, role: true, staff: { select: { firstName: true, lastName: true } } },
  });
  const nameOf = Object.fromEntries(deciders.map((u) => [u.id, fullName(u.staff) || u.email || roleLabel(u.role)]));
  return {
    ...progressOf(instance),
    type: instance.entityType,
    typeLabel: typeLabel(instance.entityType),
    log: instance.stepLogs.map((l) => ({
      step: l.stepIndex + 1, role: l.approverRole, decision: l.decision, comment: l.comment, decidedAt: l.decidedAt,
      decidedBy: nameOf[l.decidedById] || null,
    })),
  };
};

// ----------------------------------------------------------------------------------
// Chain setup checks (Institute Admin → Workflow Engine)
// ----------------------------------------------------------------------------------
const normalizeSteps = (steps) => {
  if (!Array.isArray(steps) || steps.length === 0) throw new ValidationError('Add at least one approval step');
  if (steps.length > 6) throw new ValidationError('A chain can have at most 6 steps');
  return steps.map((s, i) => {
    if (!s || !APPROVER_ROLES.includes(s.approverRole)) throw new ValidationError(`Step ${i + 1}: choose who approves it`);
    if (i > 0 && steps[i - 1].approverRole === s.approverRole) throw new ValidationError(`Steps ${i} and ${i + 1} are both ${roleLabel(s.approverRole)} — remove one`);
    return { stepOrder: i, approverRole: s.approverRole };
  });
};

/** Roles in the chain that nobody active in the school holds — requests would wait there forever. */
const rolesWithoutPeople = async (institutionId, steps) => {
  const roles = [...new Set(steps.map((s) => s.approverRole))];
  const counts = await prisma.user.groupBy({ by: ['role'], where: { institutionId, role: { in: roles }, status: 'ACTIVE' }, _count: { _all: true } });
  const held = new Set(counts.filter((c) => c._count._all > 0).map((c) => c.role));
  return roles.filter((r) => !held.has(r)).map((r) => ({ role: r, label: roleLabel(r) }));
};

module.exports = {
  MODULE_KEY,
  REQUEST_TYPES,
  TYPE_KEYS,
  AMOUNT_TYPES,
  chainFor,
  APPROVER_ROLES,
  ROLE_LABELS,
  roleLabel,
  typeLabel,
  isEnabled,
  startIfConfigured,
  runningInstance,
  progressOf,
  chainInfoFor,
  withChainInfo,
  assertNotInChain,
  decide,
  decideRunningAsAdmin,
  cancelRunning,
  pendingFor,
  historyOf,
  normalizeSteps,
  rolesWithoutPeople,
};
