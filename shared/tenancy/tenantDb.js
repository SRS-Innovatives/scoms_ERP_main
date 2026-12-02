/**
 * tenantDb(institutionId) — a database client that only ever sees and writes ONE institution's rows.
 *
 *   const db = tenantDb(req.institutionId);          // or tenantDbFor(req)
 *   const marks = await db.studentMark.findMany({ where: { examScheduleId } });   // this school's only
 *   await db.feeInstallment.updateMany({ where: { status: 'PENDING' }, data: { … } });
 *   await db.notice.create({ data: { title } });     // institutionId filled in
 *
 * For every table with an `institutionId` column (all per-school tables — shared/tenancy/tenantTables.js):
 *   - reads, counts, aggregates, updates and deletes get `institutionId = <this school>` added to `where`
 *     (an `institutionId` already in `where` is overridden — it can never point at another school);
 *   - creates get it filled in; a create naming another school is refused;
 *   - platform tables (plans, platform settings, …) pass through untouched.
 * Built on the normal client, so field encryption and the other safeguards still apply. Use it in new
 * code; existing code keeps its own explicit institution checks.
 */
const { Prisma } = require('@prisma/client');
const prisma = require('../database/client');

const MODELS = Object.fromEntries(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const TENANT = new Set(Object.values(MODELS)
  .filter((m) => m.fields.some((f) => f.name === 'institutionId' && f.kind === 'scalar'))
  .map((m) => m.name));
const RELATIONS = Object.fromEntries(Object.values(MODELS).map((m) => [m.name, new Set(m.fields.filter((f) => f.kind === 'object').map((f) => f.name))]));
const HAS_INSTITUTION_RELATION = new Set(Object.values(MODELS).filter((m) => m.fields.some((f) => f.kind === 'object' && f.name === 'institution' && f.type === 'Institution')).map((m) => m.name));

const WHERE_OPS = new Set([
  'findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany', 'count', 'aggregate', 'groupBy',
  'update', 'updateMany', 'delete', 'deleteMany',
]);

class TenantMismatchError extends Error {
  constructor(model) {
    super(`Refused: a ${model} for another institution cannot be written through this institution's database client`);
    this.name = 'TenantMismatchError';
    this.statusCode = 403;
  }
}

/** one create `data` object, stamped — `institution: { connect }` when the data uses relation style */
const stampData = (model, data, institutionId) => {
  const d = { ...(data || {}) };
  if (d.institutionId !== undefined && d.institutionId !== institutionId) throw new TenantMismatchError(model);
  if (d.institution?.connect?.id !== undefined && d.institution.connect.id !== institutionId) throw new TenantMismatchError(model);
  if (d.institutionId !== undefined || d.institution) return d;
  const usesRelations = Object.keys(d).some((k) => RELATIONS[model].has(k));
  if (usesRelations && HAS_INSTITUTION_RELATION.has(model)) d.institution = { connect: { id: institutionId } };
  else d.institutionId = institutionId;
  return d;
};

const tenantDb = (institutionId) => {
  if (!institutionId || typeof institutionId !== 'string') throw new Error('tenantDb needs the institution id');
  return prisma.$extends({
    name: `tenant:${institutionId}`,
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!TENANT.has(model)) return query(args);
          const a = { ...(args || {}) };
          if (WHERE_OPS.has(operation)) {
            a.where = { ...(a.where || {}), institutionId };
          } else if (operation === 'create') {
            a.data = stampData(model, a.data, institutionId);
          } else if (operation === 'createMany' || operation === 'createManyAndReturn') {
            a.data = [].concat(a.data || []).map((d) => stampData(model, d, institutionId));
          } else if (operation === 'upsert') {
            a.where = { ...(a.where || {}), institutionId };
            a.create = stampData(model, a.create, institutionId);
          }
          return query(a);
        },
      },
    },
  });
};

/** the signed-in user's institution (req.institutionId, set by the auth middleware) */
const tenantDbFor = (req) => tenantDb(req.institutionId);

module.exports = { tenantDb, tenantDbFor, TENANT_MODELS: TENANT, TenantMismatchError };
