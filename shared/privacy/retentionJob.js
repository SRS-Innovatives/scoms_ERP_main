/**
 * Data retention, once a day after 2 AM IST (shared/privacy/retention.js). Only previews (counts) unless Super Admin
 * switched "Apply automatically" on. RETENTION_JOB=off disables it (e.g. on a second instance).
 */
const logger = require('../utils/logger');

const STATE_KEY = '__scomsRetentionJob';
const IST = 5.5 * 3600000;
const istDay = (d) => new Date(new Date(d).getTime() + IST).toISOString().slice(0, 10);

const tick = async () => {
  const state = global[STATE_KEY];
  if (state.running) return;
  state.running = true;
  try {
    const now = new Date();
    if (new Date(now.getTime() + IST).getUTCHours() < 2) return;
    const prisma = require('../database/client');
    const R = require('./retention');
    const s = await R.settingsOf(prisma);
    if (s.lastRun?.at && istDay(s.lastRun.at) === istDay(now)) return;
    const r = await R.run(prisma, { now });
    if (r.applied) logger.info(`Data retention applied: ${JSON.stringify(r.done)}`);
  } catch (err) {
    logger.error(`Data retention job failed: ${err.message}`);
  } finally {
    state.running = false;
  }
};

const startRetentionJob = () => {
  if (String(process.env.RETENTION_JOB || '').toLowerCase() === 'off') return;
  if (global[STATE_KEY]?.started) return;
  global[STATE_KEY] = { started: true, running: false };
  setTimeout(() => { void tick(); }, 10 * 60 * 1000).unref?.();
  setInterval(() => { void tick(); }, 60 * 60 * 1000).unref?.();
};

module.exports = { startRetentionJob };
