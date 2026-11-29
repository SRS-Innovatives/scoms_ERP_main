/**
 * Sends one clearly-marked TEST alert to the channels configured in the environment, so you can
 * check that error alerts really reach you — before something actually breaks.
 *
 *   ALERT_WEBHOOK_URL="https://hooks.slack.com/services/..." npm run alerts:test
 *   (or put ALERT_WEBHOOK_URL / ALERT_EMAIL_TO + the SMTP_* settings in .env)
 */
require('dotenv').config();
const { sendTestAlert } = require('../shared/monitoring/alerts');

if (!process.env.ALERT_WEBHOOK_URL && !process.env.ALERT_EMAIL_TO) {
  console.log('Nothing to test: set ALERT_WEBHOOK_URL and/or ALERT_EMAIL_TO first (see docs/monitoring.md).');
  process.exit(1);
}
sendTestAlert().then((r) => {
  console.log('Test alert →', JSON.stringify(r));
  const failed = Object.values(r).some((v) => typeof v === 'string' && v.startsWith('failed'));
  process.exit(failed ? 1 : 0);
});
