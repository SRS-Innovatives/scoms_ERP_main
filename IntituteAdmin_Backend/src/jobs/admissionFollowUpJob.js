/**
 * Admission follow-up reminders — checked hourly; from 9 am India time each day every counsellor (or the
 * admins, for unassigned families) gets one message about the follow-ups due today / overdue
 * (services/admissionPipeline.js). Once a day per person. ADMISSION_FOLLOWUP_JOB=off disables it.
 */
const logger = require('../../../shared/utils/logger');
const prisma = require('../../../shared/database/client');
const { sendFollowUpReminders } = require('../services/admissionPipeline');

const STATE_KEY = '__scomsAdmissionFollowUpJob';
const isReminderTime = (now = new Date()) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23' }).format(now)) >= 9;

const tick = async () => {
  const state = global[STATE_KEY];
  if (state.running || !isReminderTime()) return;
  state.running = true;
  try {
    const sent = await sendFollowUpReminders(prisma);
    if (sent) logger.info(`Admission follow-up reminders: ${sent} sent`);
  } catch (err) {
    logger.error(`Admission follow-up job failed: ${err.message}`);
  } finally {
    state.running = false;
  }
};

const startAdmissionFollowUpJob = () => {
  if (String(process.env.ADMISSION_FOLLOWUP_JOB || '').toLowerCase() === 'off') return;
  if (global[STATE_KEY]?.started) return;
  global[STATE_KEY] = { started: true, running: false };
  setTimeout(() => { void tick(); }, 5 * 60 * 1000).unref?.();
  setInterval(() => { void tick(); }, 60 * 60 * 1000).unref?.();
};

module.exports = { startAdmissionFollowUpJob, isReminderTime };
