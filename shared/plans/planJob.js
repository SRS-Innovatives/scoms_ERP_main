/**
 * Plan changes scheduled for the renewal date (usually a downgrade) — checked hourly and a few
 * minutes after start-up; each due change is applied once (pendingPlanChange is cleared when it is).
 * PLAN_CHANGES_JOB=off disables it (e.g. on a second instance).
 */
const logger = require('../utils/logger');
const { runDuePlanChanges } = require('./planEngine');

const STATE_KEY = '__scomsPlanChangeJob';
const EVERY_MS = 60 * 60 * 1000;
const FIRST_RUN_MS = 4 * 60 * 1000;

const tick = async () => {
  const state = global[STATE_KEY];
  if (state.running) return;
  state.running = true;
  try {
    const applied = await runDuePlanChanges(require('../database/client'));
    if (applied) logger.info(`Scheduled plan changes applied: ${applied}`);
  } catch (err) {
    logger.error(`Plan change job failed: ${err.message}`);
  } finally {
    state.running = false;
  }
};

const startPlanChangeJob = () => {
  if (String(process.env.PLAN_CHANGES_JOB || '').toLowerCase() === 'off') return;
  if (global[STATE_KEY]?.started) return;
  global[STATE_KEY] = { started: true, running: false };
  setTimeout(() => { void tick(); }, FIRST_RUN_MS).unref?.();
  setInterval(() => { void tick(); }, EVERY_MS).unref?.();
};

module.exports = { startPlanChangeJob };
