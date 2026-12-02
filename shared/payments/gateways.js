/**
 * Each institution's own payment gateway (InstitutionPaymentGateway) — set up ONLY by the Super Admin;
 * the Institute Admin sees the status. Secrets are encrypted at rest and never leave the server: every
 * view below says only whether one is saved.
 *
 * Rules:
 *   - one ACTIVE gateway per institution — the one new payments use;
 *   - a gateway is switched on only after "Test connection" passes; saving new keys re-tests at once
 *     and switches the gateway off if the test fails (so a typo never breaks live payments silently);
 *   - production refuses to save keys while field encryption is off (FIELD_ENCRYPTION_KEY);
 *   - no active gateway → test payments on a development / demo server, otherwise "pay at the office".
 */
const { ValidationError, NotFoundError, BusinessRuleError } = require('../errors/customErrors');
const fe = require('../security/fieldEncryption');

const PROVIDERS = {
  RAZORPAY: require('./providers/razorpay'),
  PHONEPE: require('./providers/phonepe'),
  PAYTM: require('./providers/paytm'),
  SIMULATED: require('./providers/simulated'),
};
const REAL = ['RAZORPAY', 'PHONEPE', 'PAYTM'];
const MODE_OF = { RAZORPAY: 'RAZORPAY', PHONEPE: 'PHONEPE', PAYTM: 'PAYTM', SIMULATED: 'RAZORPAY' }; // FeePayment.paymentMode

const providerImpl = (p) => PROVIDERS[p];
const simulationAllowed = () => process.env.NODE_ENV !== 'production' || process.env.PAYMENT_SIMULATION_ALLOWED === 'true';

const activeGateway = (db, institutionId) => db.institutionPaymentGateway.findFirst({ where: { institutionId, isActive: true } });
const gatewayFor = (db, institutionId, provider) => db.institutionPaymentGateway.findUnique({ where: { institutionId_provider: { institutionId, provider } } });

const maskId = (s) => (!s ? null : s.length <= 6 ? '••••' : `${s.slice(0, Math.min(9, s.length - 4))}••••${s.slice(-2)}`);

/** what a screen may see — never the secret. full = Super Admin (whole merchant id). */
const view = (g, { full = false } = {}) => g && ({
  provider: g.provider,
  label: PROVIDERS[g.provider]?.label || g.provider,
  environment: g.environment,
  isActive: g.isActive,
  merchantId: full ? g.merchantId : maskId(g.merchantId),
  secretSaved: Boolean(g.secret),
  config: full ? (g.config || {}) : undefined,
  lastTestAt: g.lastTestAt,
  lastTestOk: g.lastTestOk,
  lastTestMessage: g.lastTestMessage,
  updatedAt: g.updatedAt,
});

/** keeps only the extras each provider uses (nothing secret goes in config) */
const cleanConfig = (provider, c = {}) => {
  if (provider === 'PHONEPE') {
    return c.apiVersion === 'v1'
      ? { apiVersion: 'v1', saltIndex: String(c.saltIndex ?? '1').trim() }
      : { apiVersion: 'v2', clientVersion: String(c.clientVersion ?? '1').trim() };
  }
  if (provider === 'PAYTM') {
    const out = {};
    if (c.websiteName && String(c.websiteName).trim()) out.websiteName = String(c.websiteName).trim();
    if (c.host && String(c.host).trim()) out.host = String(c.host).trim().replace(/\/+$/, '');
    return out;
  }
  return {};
};

const audit = (db, { institutionId, userId, action, details }) => db.auditLog.create({
  data: { institutionId, userId, action, module: 'PAYMENTS', entity: 'InstitutionPaymentGateway', newValues: JSON.stringify(details) },
}).catch(() => {});

/** Runs the provider's own "are these keys right?" call and stores the answer. */
const testGateway = async (db, institutionId, provider) => {
  const g = await gatewayFor(db, institutionId, provider);
  if (!g) throw new NotFoundError('This payment gateway is not set up');
  const r = await PROVIDERS[provider].testConnection(g);
  const saved = await db.institutionPaymentGateway.update({
    where: { id: g.id },
    data: { lastTestAt: new Date(), lastTestOk: r.ok, lastTestMessage: String(r.message).slice(0, 500), ...(!r.ok && g.isActive && { isActive: false }) },
  });
  return { ok: r.ok, message: r.message, switchedOff: !r.ok && g.isActive, gateway: view(saved, { full: true }) };
};

/**
 * Super Admin: save (create / change) one provider's keys. `secret` blank = keep the saved one.
 * The keys are tested straight away; a failing test switches an active gateway off.
 */
const saveGateway = async (db, { institutionId, provider, environment, merchantId, secret, config, userId }) => {
  if (!REAL.includes(provider)) throw new ValidationError('Choose Razorpay, PhonePe or Paytm');
  if (!['TEST', 'LIVE'].includes(environment)) throw new ValidationError('Choose Test (sandbox) or Live');
  if (process.env.NODE_ENV === 'production' && !fe.isEnabled()) {
    throw new BusinessRuleError('Data encryption is off on this server (FIELD_ENCRYPTION_KEY) — payment keys cannot be saved until it is on.');
  }
  const inst = await db.institution.findUnique({ where: { id: institutionId }, select: { id: true } });
  if (!inst) throw new NotFoundError('Institution not found');
  const existing = await gatewayFor(db, institutionId, provider);
  const id = String(merchantId || '').trim();
  const newSecret = typeof secret === 'string' && secret.trim() ? secret.trim() : null;
  const useSecret = newSecret || existing?.secret || '';
  const cfg = cleanConfig(provider, config || {});
  const errors = PROVIDERS[provider].validate({ merchantId: id, secret: useSecret, environment, config: cfg });
  if (errors.length) throw new ValidationError(errors.join('. '));

  const changed = !existing || existing.merchantId !== id || Boolean(newSecret) || existing.environment !== environment
    || JSON.stringify(existing.config || {}) !== JSON.stringify(cfg);
  const data = {
    merchantId: id, secret: useSecret, environment, config: cfg, updatedById: userId,
    ...(changed && { lastTestAt: null, lastTestOk: null, lastTestMessage: null }),
  };
  await (existing
    ? db.institutionPaymentGateway.update({ where: { id: existing.id }, data })
    : db.institutionPaymentGateway.create({ data: { institutionId, provider, ...data } }));
  await audit(db, { institutionId, userId, action: existing ? 'PAYMENT_GATEWAY_UPDATED' : 'PAYMENT_GATEWAY_ADDED', details: { provider, environment, merchantId: maskId(id), secretChanged: Boolean(newSecret) } });
  if (!changed) return { saved: true, tested: false, gateway: view(await gatewayFor(db, institutionId, provider), { full: true }) };
  const test = await testGateway(db, institutionId, provider);
  return { saved: true, tested: true, ...test };
};

/** Super Admin: which provider takes new payments (null = none). Needs a passed test. */
const activateGateway = async (db, { institutionId, provider, userId }) => {
  if (provider) {
    const g = await gatewayFor(db, institutionId, provider);
    if (!g) throw new NotFoundError('Set up this payment gateway first');
    if (!g.lastTestOk) throw new BusinessRuleError('Run "Test connection" successfully before switching this gateway on');
  }
  await db.$transaction(async (tx) => {
    await tx.institutionPaymentGateway.updateMany({ where: { institutionId, isActive: true }, data: { isActive: false } });
    if (provider) await tx.institutionPaymentGateway.update({ where: { institutionId_provider: { institutionId, provider } }, data: { isActive: true } });
  });
  await audit(db, { institutionId, userId, action: provider ? 'PAYMENT_GATEWAY_ACTIVATED' : 'PAYMENT_GATEWAY_DEACTIVATED', details: { provider } });
  return listGateways(db, institutionId, { full: true });
};

/** Super Admin: remove a provider's keys — not while it is on, or has payments still being checked. */
const removeGateway = async (db, { institutionId, provider, userId }) => {
  const g = await gatewayFor(db, institutionId, provider);
  if (!g) throw new NotFoundError('This payment gateway is not set up');
  if (g.isActive) throw new BusinessRuleError('Switch this gateway off before removing it');
  const open = await db.paymentOrder.count({ where: { institutionId, provider, status: 'CREATED', createdAt: { gt: new Date(Date.now() - 48 * 3600 * 1000) } } });
  if (open) throw new BusinessRuleError(`${open} payment(s) through this gateway are still being confirmed — remove it after 48 hours`);
  await db.institutionPaymentGateway.delete({ where: { id: g.id } });
  await audit(db, { institutionId, userId, action: 'PAYMENT_GATEWAY_REMOVED', details: { provider } });
  return listGateways(db, institutionId, { full: true });
};

const listGateways = async (db, institutionId, { full = false } = {}) => {
  const rows = await db.institutionPaymentGateway.findMany({ where: { institutionId }, orderBy: { createdAt: 'asc' } });
  return rows.map((g) => view(g, { full }));
};

/** Can this institution take online payments now, and through what? */
const readiness = async (db, institutionId) => {
  const g = await activeGateway(db, institutionId);
  if (g) return { ready: true, provider: g.provider, label: PROVIDERS[g.provider].label, environment: g.environment, simulated: false };
  if (simulationAllowed()) return { ready: true, provider: 'SIMULATED', label: PROVIDERS.SIMULATED.label, environment: 'TEST', simulated: true };
  return { ready: false, provider: null, label: null, environment: null, simulated: false, message: 'Online payment is not set up for this institution yet. Please pay at the fee office.' };
};

module.exports = {
  PROVIDERS, REAL, MODE_OF, providerImpl, simulationAllowed,
  activeGateway, gatewayFor, view, maskId, listGateways, readiness,
  saveGateway, testGateway, activateGateway, removeGateway,
};
