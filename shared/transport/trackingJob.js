/**
 * Live bus tracking housekeeping — every 5 minutes: end trips running over 3 hours, warn the school about
 * morning buses not started 10 minutes after their first stop, delete positions older than 30 days.
 * BUS_TRACKING_JOB=off disables it (e.g. on a second instance).
 */
const logger = require('../utils/logger');
const { housekeeping } = require('./liveTracking');

const STATE_KEY = '__scomsBusTrackingJob';
const tick = async () => {
  const state = global[STATE_KEY];
  if (state.running) return;
  state.running = true;
  try {
    const r = await housekeeping(require('../database/client'));
    if (r.timedOut || r.lateAlerts) logger.info(`Bus tracking: ${r.timedOut} trip(s) timed out, ${r.lateAlerts} late-start alert(s)`);
  } catch (err) {
    logger.error(`Bus tracking job failed: ${err.message}`);
  } finally {
    state.running = false;
  }
};
const startBusTrackingJob = () => {
  if (String(process.env.BUS_TRACKING_JOB || '').toLowerCase() === 'off') return;
  if (global[STATE_KEY]?.started) return;
  global[STATE_KEY] = { started: true, running: false };
  setTimeout(() => { void tick(); }, 2 * 60 * 1000).unref?.();
  setInterval(() => { void tick(); }, 5 * 60 * 1000).unref?.();
};
module.exports = { startBusTrackingJob };
