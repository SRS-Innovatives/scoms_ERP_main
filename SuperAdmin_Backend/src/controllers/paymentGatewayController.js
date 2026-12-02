/**
 * Super Admin → Institution → Payment Gateway: each institution's OWN Razorpay / PhonePe / Paytm keys.
 * Only the Super Admin can change them (Platform Admins can look); the secret is never sent back —
 * screens see only "saved". Every change is audit-logged (shared/payments/gateways.js).
 */
const { prisma, sendSuccess, NotFoundError } = require('../../../shared');
const gateways = require('../../../shared/payments/gateways');
const { apiBaseOf } = require('../../../shared/payments/orders');

const ensureInstitution = async (id) => {
  const inst = await prisma.institution.findUnique({ where: { id }, select: { id: true, name: true, code: true } });
  if (!inst) throw new NotFoundError('Institution not found');
  return inst;
};

/** last 30 days of online payments for this institution */
const stats = async (institutionId) => {
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
  const rows = await prisma.paymentOrder.groupBy({
    by: ['status'], where: { institutionId, createdAt: { gte: since }, provider: { not: 'SIMULATED' } }, _count: { _all: true }, _sum: { amount: true },
  });
  const out = { PAID: { count: 0, amount: 0 }, CREATED: { count: 0, amount: 0 }, FAILED: { count: 0, amount: 0 }, EXPIRED: { count: 0, amount: 0 } };
  for (const r of rows) out[r.status] = { count: r._count._all, amount: Math.round((r._sum.amount || 0) * 100) / 100 };
  return out;
};

const overview = async (req, institutionId) => ({
  gateways: await gateways.listGateways(prisma, institutionId, { full: true }),
  readiness: await gateways.readiness(prisma, institutionId),
  last30Days: await stats(institutionId),
  // what to paste into each gateway's dashboard (webhook / server notification URL)
  webhookUrls: Object.fromEntries(gateways.REAL.map((p) => [p, `${apiBaseOf(req)}/api/v1/payments/webhook/${p.toLowerCase()}`])),
  canEdit: ['SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(req.user.role),
});

const getInstitutionGateways = async (req, res, next) => {
  try {
    await ensureInstitution(req.params.id);
    return sendSuccess(res, await overview(req, req.params.id), 'Payment gateways');
  } catch (err) { next(err); }
};

const saveInstitutionGateway = async (req, res, next) => {
  try {
    await ensureInstitution(req.params.id);
    const { environment, merchantId, secret, config } = req.body || {};
    const r = await gateways.saveGateway(prisma, {
      institutionId: req.params.id, provider: String(req.params.provider || '').toUpperCase(),
      environment, merchantId, secret, config, userId: req.user.id,
    });
    const message = !r.tested ? 'Saved' : r.ok ? `Saved and tested — ${r.message}` : `Saved, but the test failed: ${r.message}${r.switchedOff ? ' The gateway was switched off.' : ''}`;
    return sendSuccess(res, { result: { tested: r.tested, ok: r.ok ?? null, message: r.message || null, switchedOff: Boolean(r.switchedOff) }, ...(await overview(req, req.params.id)) }, message);
  } catch (err) { next(err); }
};

const testInstitutionGateway = async (req, res, next) => {
  try {
    await ensureInstitution(req.params.id);
    const r = await gateways.testGateway(prisma, req.params.id, String(req.params.provider || '').toUpperCase());
    return sendSuccess(res, { result: { ok: r.ok, message: r.message, switchedOff: r.switchedOff }, ...(await overview(req, req.params.id)) }, r.ok ? 'Connection works' : 'Connection failed');
  } catch (err) { next(err); }
};

const activateInstitutionGateway = async (req, res, next) => {
  try {
    await ensureInstitution(req.params.id);
    const provider = req.body?.provider ? String(req.body.provider).toUpperCase() : null;
    await gateways.activateGateway(prisma, { institutionId: req.params.id, provider, userId: req.user.id });
    return sendSuccess(res, await overview(req, req.params.id), provider ? `${gateways.PROVIDERS[provider]?.label || provider} is now used for online payments` : 'Online payments switched off for this institution');
  } catch (err) { next(err); }
};

const removeInstitutionGateway = async (req, res, next) => {
  try {
    await ensureInstitution(req.params.id);
    await gateways.removeGateway(prisma, { institutionId: req.params.id, provider: String(req.params.provider || '').toUpperCase(), userId: req.user.id });
    return sendSuccess(res, await overview(req, req.params.id), 'Removed');
  } catch (err) { next(err); }
};

/** all institutions: which gateway each uses (Integrations / Institutions list) */
const listAllGateways = async (req, res, next) => {
  try {
    const rows = await prisma.institutionPaymentGateway.findMany({
      select: { institutionId: true, provider: true, environment: true, isActive: true, lastTestOk: true, institution: { select: { name: true, code: true } } },
      orderBy: { institutionId: 'asc' },
    });
    return sendSuccess(res, rows.map((r) => ({ institutionId: r.institutionId, institution: r.institution.name, code: r.institution.code, provider: r.provider, environment: r.environment, isActive: r.isActive, lastTestOk: r.lastTestOk })), 'Payment gateways');
  } catch (err) { next(err); }
};

module.exports = {
  getInstitutionGateways, saveInstitutionGateway, testInstitutionGateway, activateInstitutionGateway, removeInstitutionGateway, listAllGateways,
};
