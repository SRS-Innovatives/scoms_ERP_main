/**
 * Weekly digest job — checks hourly and, on Monday from 8 am India time, sends each institution's
 * "needs attention" digest (shared/digest/weeklyDigest.js). The Notification row it writes is the
 * once-a-week marker, so a restart or a second check never sends it twice and a server that was
 * asleep at 8 am still sends it later that day. WEEKLY_DIGEST_JOB=off disables it (e.g. second instance).
 */
const logger = require('../../../shared/utils/logger');
const { runWeeklyDigest } = require('../../../shared/digest/weeklyDigest');

const EVERY_MS = 60 * 60 * 1000;
const FIRST_RUN_MS = 3 * 60 * 1000;
const STATE_KEY = '__scomsWeeklyDigestJob';

/** Monday, 8:00 or later, in India. */
const isDigestTime = (now = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]));
  return p.weekday === 'Mon' && Number(p.hour) >= 8;
};

const tick = async () => {
  const state = global[STATE_KEY];
  if (state.running || !isDigestTime()) return;
  state.running = true;
  try {
    const sent = await runWeeklyDigest();
    if (sent > 0) logger.info(`Weekly digest: ${sent} notifications sent`);
  } catch (err) {
    logger.error(`Weekly digest job failed: ${err.message}`);
  } finally {
    state.running = false;
  }
};

const startWeeklyDigestJob = () => {
  if (String(process.env.WEEKLY_DIGEST_JOB || '').toLowerCase() === 'off') return;
  if (global[STATE_KEY]?.started) return;
  global[STATE_KEY] = { started: true, running: false };
  setTimeout(() => { void tick(); }, FIRST_RUN_MS).unref?.();
  setInterval(() => { void tick(); }, EVERY_MS).unref?.();
};

module.exports = { startWeeklyDigestJob, isDigestTime };
