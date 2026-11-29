/**
 * SCOMS Combined API — HTTP entry point (see ./app.js). Production start command:
 *   node server/server.js
 */

require('dotenv').config();
const app = require('./app');
const { logger, prisma } = require('../shared');
const { startNotificationSchedulerJob } = require('../IntituteAdmin_Backend/src/jobs/notificationSchedulerJob');
const { startFeeReminderJob } = require('../IntituteAdmin_Backend/src/jobs/feeReminderJob');
const { startWeeklyDigestJob } = require('../IntituteAdmin_Backend/src/jobs/weeklyDigestJob');
const { startPlanChangeJob } = require('../shared/plans/planJob');
const { ensureDefaultReports } = require('../shared/reportEngine/seedDefaultReports');
const { startBusTrackingJob } = require('../shared/transport/trackingJob');
const { startEarlyWarningJob } = require('../shared/students/earlyWarningJob');
const { startRetentionJob } = require('../shared/privacy/retentionJob');
const { startAdmissionFollowUpJob } = require('../IntituteAdmin_Backend/src/jobs/admissionFollowUpJob');

const PORT = process.env.PORT || process.env.COMBINED_PORT || 5000;

const server = app.listen(PORT, () => {
  logger.info(`🚀 SCOMS Combined API (super-admin, admin, public, staff, student) running on port ${PORT}`);
  startNotificationSchedulerJob();
  startFeeReminderJob();
  startWeeklyDigestJob();
  startPlanChangeJob();
  startBusTrackingJob();
  startEarlyWarningJob();
  startRetentionJob();
  startAdmissionFollowUpJob();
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
