/**
 * Institute Admin HTTP Server Entry Point
 */

require('dotenv').config();
const app = require('./app');
const { logger } = require('../../shared');
const { startNotificationSchedulerJob } = require('./jobs/notificationSchedulerJob');
const { startFeeReminderJob } = require('./jobs/feeReminderJob');
const { startWeeklyDigestJob } = require('./jobs/weeklyDigestJob');
const { startAdmissionFollowUpJob } = require('./jobs/admissionFollowUpJob');
const { startBusTrackingJob } = require('../../shared/transport/trackingJob');
const { startEarlyWarningJob } = require('../../shared/students/earlyWarningJob');
const { startRetentionJob } = require('../../shared/privacy/retentionJob');

// PORT is injected by the host (Render etc.); the named var is for running all backends locally
const PORT = process.env.PORT || process.env.INSTITUTE_ADMIN_PORT || 5002;

app.listen(PORT, () => {
  logger.info(`🚀 SCOMS Institute Admin Backend running on port ${PORT}`);
  startNotificationSchedulerJob();
  startFeeReminderJob();
  startWeeklyDigestJob();
  startAdmissionFollowUpJob();
  startBusTrackingJob();
  startEarlyWarningJob();
  startRetentionJob();
});
