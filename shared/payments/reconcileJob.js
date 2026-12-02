/**
 * Payments still waiting (the payer paid but closed the page before coming back, the webhook was lost,
 * the bank was slow, …): every 5 minutes, ask the gateway again about orders started more than
 * 3 minutes ago — checked less often the longer they wait (5 min, 10, 15 … up to hourly) and given up
 * (EXPIRED) after 48 hours. PAYMENT_RECONCILE_JOB=off disables it (e.g. on a second instance —
 * running it twice is harmless anyway: settle() is idempotent).
 */
const logger = require('../utils/logger');

const STATE_KEY = '__scomsPaymentReconcileJob';
const MIN = 60 * 1000;

const runOnce = async (now = new Date()) => {
  const prisma = require('../database/client');
  const { settle } = require('./settle');
  const waiting = await prisma.paymentOrder.findMany({
    where: { status: 'CREATED', gatewayOrderId: { not: null }, provider: { not: 'SIMULATED' }, createdAt: { lt: new Date(now.getTime() - 3 * MIN) } },
    select: { id: true, lastCheckedAt: true, checkCount: true },
    orderBy: { createdAt: 'asc' },
    take: 200,
  });
  let checked = 0;
  let paid = 0;
  for (const o of waiting) {
    const gap = Math.min(60, 5 * Math.max(1, o.checkCount)) * MIN;
    if (o.lastCheckedAt && now.getTime() - new Date(o.lastCheckedAt).getTime() < gap) continue;
    if (checked >= 50) break;
    checked += 1;
    try {
      // eslint-disable-next-line no-await-in-loop
      const r = await settle(prisma, o.id);
      if (r.status === 'PAID') { paid += 1; logger.info(`Payment ${o.id} confirmed by the reconcile job`); }
    } catch (err) {
      logger.error(`Payment reconcile ${o.id}: ${err.message}`);
    }
  }
  return { checked, paid };
};

const tick = async () => {
  const state = global[STATE_KEY];
  if (state.running) return;
  state.running = true;
  try { await runOnce(); } catch (err) { logger.error(`Payment reconcile job failed: ${err.message}`); } finally { state.running = false; }
};

const startPaymentReconcileJob = () => {
  if (String(process.env.PAYMENT_RECONCILE_JOB || '').toLowerCase() === 'off') return;
  if (global[STATE_KEY]?.started) return;
  global[STATE_KEY] = { started: true, running: false };
  setTimeout(() => { void tick(); }, 2 * MIN).unref?.();
  setInterval(() => { void tick(); }, 5 * MIN).unref?.();
};

module.exports = { startPaymentReconcileJob, runOnce };
