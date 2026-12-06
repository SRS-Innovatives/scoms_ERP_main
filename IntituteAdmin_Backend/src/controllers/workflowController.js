/**
 * Institute Admin — Workflow Engine
 *
 * The school's multi-step approval chains, linked to real request types (Staff leave,
 * Student leave, Expense, Fee concession). While a type's chain is active, every new
 * request of that type goes through it — the rules live in shared/workflow/engine.js.
 * With no active chain, requests are decided the usual single-step way.
 *
 * Older chains saved with a free-text type keep working as records but are "not linked":
 * the admin picks a request type for them to make them do anything.
 */
const { prisma, sendSuccess, NotFoundError, ValidationError, ConflictError } = require('../../../shared');
const engine = require('../../../shared/workflow/engine');

const MAX_NAME = 120;

const cleanName = (name) => {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n) throw new ValidationError('Give the chain a name');
  if (n.length > MAX_NAME) throw new ValidationError(`The name can be at most ${MAX_NAME} characters`);
  return n;
};

/** Expense / Purchase order chains may start only from an amount upwards; '' / null = every amount. */
const cleanMinAmount = (value, type) => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (!engine.AMOUNT_TYPES.includes(type)) throw new ValidationError('An amount limit only applies to Expense and Purchase order chains');
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new ValidationError('The amount limit must be a number of 0 or more');
  return Math.round(n * 100) / 100;
};

const linkedType = (workflowType) => {
  if (!engine.TYPE_KEYS.includes(workflowType)) {
    throw new ValidationError(`Choose what this chain approves: ${engine.TYPE_KEYS.map(engine.typeLabel).join(', ')}`);
  }
  return workflowType;
};

/** A chain as the page shows it: linked or not, how many requests are on their way, roles nobody holds. */
const present = async (definition, institutionId, runningCounts) => ({
  ...definition,
  linked: engine.TYPE_KEYS.includes(definition.workflowType),
  typeLabel: engine.TYPE_KEYS.includes(definition.workflowType) ? engine.typeLabel(definition.workflowType) : null,
  steps: (definition.steps || []).map((s) => ({ ...s, label: engine.roleLabel(s.approverRole) })),
  running: runningCounts[definition.id] || 0,
  rolesWithoutPeople: await engine.rolesWithoutPeople(institutionId, definition.steps || []),
});

const runningCountsFor = async (institutionId) => {
  const rows = await prisma.workflowInstance.groupBy({ by: ['workflowDefinitionId'], where: { institutionId, status: 'IN_PROGRESS' }, _count: { _all: true } });
  return Object.fromEntries(rows.map((r) => [r.workflowDefinitionId, r._count._all]));
};

/** GET /workflows/meta — what a chain can approve, and who can be a step. */
const getMeta = async (req, res, next) => {
  try {
    return sendSuccess(res, {
      requestTypes: engine.TYPE_KEYS.map((key) => ({ key, label: engine.typeLabel(key), amountLimit: engine.AMOUNT_TYPES.includes(key) })),
      // request types with an active chain right now — e.g. Student exit's Approve button reads "Send for approval"
      activeTypes: (await prisma.workflowDefinition.findMany({ where: { institutionId: req.institutionId, isActive: true, workflowType: { in: engine.TYPE_KEYS } }, select: { workflowType: true } })).map((d) => d.workflowType),
      roles: engine.APPROVER_ROLES.map((key) => ({ key, label: engine.roleLabel(key) })),
      moduleEnabled: await engine.isEnabled(req.institutionId),
    }, 'Workflow options');
  } catch (err) {
    next(err);
  }
};

const getDefinitions = async (req, res, next) => {
  try {
    const [definitions, counts] = await Promise.all([
      prisma.workflowDefinition.findMany({ where: { institutionId: req.institutionId }, orderBy: { createdAt: 'desc' } }),
      runningCountsFor(req.institutionId),
    ]);
    const rows = await Promise.all(definitions.map((d) => present(d, req.institutionId, counts)));
    return sendSuccess(res, rows, 'Workflow definitions retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const createDefinition = async (req, res, next) => {
  try {
    const workflowType = linkedType(req.body.workflowType);
    const name = cleanName(req.body.name);
    const steps = engine.normalizeSteps(req.body.steps);
    const minAmount = cleanMinAmount(req.body.minAmount, workflowType);

    const existing = await prisma.workflowDefinition.findUnique({
      where: { institutionId_workflowType: { institutionId: req.institutionId, workflowType } },
    });
    if (existing) throw new ConflictError(`There is already a chain for ${engine.typeLabel(workflowType)} ("${existing.name}") — edit that one instead`);

    const definition = await prisma.workflowDefinition.create({
      data: { institutionId: req.institutionId, workflowType, name, steps, isActive: req.body.isActive !== false, minAmount: minAmount ?? null, createdById: req.user.id },
    });
    return sendSuccess(res, await present(definition, req.institutionId, {}), 'Approval chain created', 201);
  } catch (err) {
    next(err);
  }
};

/** PATCH /workflows/definitions/:id { name?, steps?, isActive?, workflowType? (only to link an old, unlinked chain) } */
const updateDefinition = async (req, res, next) => {
  try {
    const existing = await prisma.workflowDefinition.findFirst({ where: { id: req.params.id, institutionId: req.institutionId } });
    if (!existing) throw new NotFoundError('Approval chain not found');

    const data = {};
    if (req.body.name !== undefined) data.name = cleanName(req.body.name);
    if (req.body.steps !== undefined) data.steps = engine.normalizeSteps(req.body.steps);
    if (req.body.isActive !== undefined) data.isActive = !!req.body.isActive;
    if (req.body.workflowType !== undefined && req.body.workflowType !== existing.workflowType) {
      const type = linkedType(req.body.workflowType);
      const running = await prisma.workflowInstance.count({ where: { workflowDefinitionId: existing.id, status: 'IN_PROGRESS' } });
      if (running) throw new ValidationError('Requests are still on their way through this chain — its request type can\'t change until they are decided');
      const taken = await prisma.workflowDefinition.findUnique({ where: { institutionId_workflowType: { institutionId: req.institutionId, workflowType: type } } });
      if (taken) throw new ConflictError(`There is already a chain for ${engine.typeLabel(type)} ("${taken.name}")`);
      data.workflowType = type;
    }
    const minAmount = cleanMinAmount(req.body.minAmount, data.workflowType || existing.workflowType);
    if (minAmount !== undefined) data.minAmount = minAmount;

    // requests already on their way keep the steps they started with (WorkflowInstance.steps)
    const definition = await prisma.workflowDefinition.update({ where: { id: existing.id }, data });
    return sendSuccess(res, await present(definition, req.institutionId, await runningCountsFor(req.institutionId)), 'Approval chain updated');
  } catch (err) {
    next(err);
  }
};

/** GET /workflows/instances/my-approvals — the admin sees every running request (and may decide any step). */
const getMyPendingApprovals = async (req, res, next) => {
  try {
    return sendSuccess(res, await engine.pendingFor(req.user, req.institutionId), 'Pending approvals retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const getInstance = async (req, res, next) => {
  try {
    return sendSuccess(res, await engine.historyOf(req.params.id, req.institutionId), 'Approval history');
  } catch (err) {
    next(err);
  }
};

/** GET /workflows/instances/for-entity?entityType=STAFF_LEAVE&entityId=… — a request's chain history. */
const getInstancesForEntity = async (req, res, next) => {
  try {
    const { entityType, entityId } = req.query;
    if (!entityType || !entityId) throw new ValidationError('entityType and entityId are required');
    const instances = await prisma.workflowInstance.findMany({
      where: { institutionId: req.institutionId, entityType, entityId },
      select: { id: true },
      orderBy: { createdAt: 'desc' },
    });
    const rows = await Promise.all(instances.map((i) => engine.historyOf(i.id, req.institutionId)));
    return sendSuccess(res, rows, 'Approval history');
  } catch (err) {
    next(err);
  }
};

/** POST /workflows/instances/:id/decide { decision: APPROVED | REJECTED, comment } */
const decideStep = async (req, res, next) => {
  try {
    const result = await engine.decide({
      instanceId: req.params.id, institutionId: req.institutionId, user: req.user, decision: req.body.decision, comment: req.body.comment,
    });
    return sendSuccess(res, engine.progressOf(result.instance), result.message);
  } catch (err) {
    next(err);
  }
};

module.exports = { getMeta, getDefinitions, createDefinition, updateDefinition, getInstance, getInstancesForEntity, getMyPendingApprovals, decideStep };
