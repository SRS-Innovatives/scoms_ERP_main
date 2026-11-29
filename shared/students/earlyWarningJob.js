/**
 * Student early warning — recompute every institution once a day, after 1 AM IST (checked every hour;
 * an institution whose lastRunAt is already today is skipped, so restarts never run it twice).
 * EARLY_WARNING_JOB=off disables it (e.g. on a second instance).
 */
const logger = require('../utils/logger');

const STATE_KEY = '__scomsEarlyWarningJob';
const IST = 5.5 * 60 * 60 * 1000;
const istDate = (d) => new Date(new Date(d).getTime() + IST).toISOString().slice(0, 10);

const runDue = async (now = new Date()) => {
  const prisma = require('../database/client');
  const { computeInstitution, settingsOf } = require('./earlyWarning');
  if (new Date(now.getTime() + IST).getUTCHours() < 1) return 0;
  const institutions = await prisma.institution.findMany({ where: { status: 'ACTIVE' }, select: { id: true } }).catch(() => []);
  let done = 0;
  for (const { id } of institutions) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const s = await settingsOf(prisma, id);
      if (s.lastRunAt && istDate(s.lastRunAt) === istDate(now)) continue;
      // eslint-disable-next-line no-await-in-loop
      const r = await computeInstitution(prisma, id, { now });
      done += 1;
      if (r.newlyAtRisk) logger.info(`Early warning ${id}: ${r.AT_RISK} at risk (${r.newlyAtRisk} new), ${r.WATCH} watch`);
    } catch (err) {
      logger.error(`Early warning failed for institution ${id}: ${err.message}`);
    }
  }
  return done;
};

const tick = async () => {
  const state = global[STATE_KEY];
  if (state.running) return;
  state.running = true;
  try { await runDue(); } catch (err) { logger.error(`Early warning job failed: ${err.message}`); } finally { state.running = false; }
};

const startEarlyWarningJob = () => {
  if (String(process.env.EARLY_WARNING_JOB || '').toLowerCase() === 'off') return;
  if (global[STATE_KEY]?.started) return;
  global[STATE_KEY] = { started: true, running: false };
  setTimeout(() => { void tick(); }, 5 * 60 * 1000).unref?.();
  setInterval(() => { void tick(); }, 60 * 60 * 1000).unref?.();
};

module.exports = { startEarlyWarningJob, runDue };
