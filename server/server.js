/**
 * SCOMS Combined API — HTTP entry point (see ./app.js). Production start command:
 *   node server/server.js
 */

require('dotenv').config();
const app = require('./app');
const { logger, prisma } = require('../shared');
const { startNotificationSchedulerJob } = require('../IntituteAdmin_Backend/src/jobs/notificationSchedulerJob');
const { startAutomationScheduler } = require('../shared/automation/scheduler');
const { startPlanChangeJob } = require('../shared/plans/planJob');
const { ensureDefaultReports } = require('../shared/reportEngine/seedDefaultReports');
const { startBusTrackingJob } = require('../shared/transport/trackingJob');
const { startEarlyWarningJob } = require('../shared/students/earlyWarningJob');
const { startRetentionJob } = require('../shared/privacy/retentionJob');

const PORT = process.env.PORT || process.env.COMBINED_PORT || 5000;

const server = app.listen(PORT, () => {
  logger.info(`🚀 SCOMS Combined API (super-admin, admin, public, staff, student) running on port ${PORT}`);
  startNotificationSchedulerJob();
  // fee reminders, weekly digest, admission follow-ups and scheduled absence SMS — each school's own times
  startAutomationScheduler();
  startPlanChangeJob();
  startBusTrackingJob();
  startEarlyWarningJob();
  startRetentionJob();
  // online payments still waiting for the gateway's confirmation (shared/payments/reconcileJob.js)
  require('../shared/payments/reconcileJob').startPaymentReconcileJob();
  // the Super Admin's Integrations list: missing rows added, statuses worked out from the real keys
  require('../shared/integrations/seedIntegrationProviders').syncIntegrationProviders().catch((err) => logger.warn(`Integration list check failed: ${err.message}`));
  // the built-in ready-made SMS templates (school / class / platform) — missing ones added
  require('../shared/messaging/systemSmsTemplates').syncSystemSmsTemplates().catch((err) => logger.warn(`SMS template check failed: ${err.message}`));
  // online meetings: the 15-minutes-before alert (each meeting claimed once, even with several servers)
  require('../shared/meetings/meetingService').startMeetingReminderJob(logger);
  // every student / staff account has its 6-digit SCOMS ID (existing ones are given theirs now, then hourly)
  require('../shared/identity/scomsId').startScomsIdJob();
  // the platform team's own Super Admin logins (shared/auth/platformAdmins.js) — created if missing, never changed
  require('../shared/auth/platformAdmins').ensureTeamAdminsOnStart(prisma, logger);
  // an unseeded database has an empty report catalog — add the built-in reports that are missing (never overwrites)
  ensureDefaultReports()
    .then((r) => r && logger.info(`📊 Added ${r.missing.length} missing built-in report(s) to the catalog: ${r.missing.join(', ')}`))
    .catch((err) => logger.warn(`Could not check the built-in reports: ${err.message}`));
});

// Render sends SIGTERM on every deploy/restart: finish in-flight requests and release the
// database connections cleanly instead of leaving them for the pooler to time out.
const shutdown = (signal) => {
  logger.info(`${signal} received — shutting down`);
  server.close(() => {
    prisma.$disconnect().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 10000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
