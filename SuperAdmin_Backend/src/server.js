/**
 * Super Admin HTTP Server Entry Point
 */

require('dotenv').config();
const app = require('./app');
const { logger } = require('../../shared');
const { startPlanChangeJob } = require('../../shared/plans/planJob');
const { ensureDefaultReports } = require('../../shared/reportEngine/seedDefaultReports');

// PORT is injected by the host (Render etc.); the named var is for running all backends locally
const PORT = process.env.PORT || process.env.SUPER_ADMIN_PORT || 5001;

app.listen(PORT, () => {
  logger.info(`🚀 SCOMS Super Admin Backend running on port ${PORT}`);
  startPlanChangeJob(); // plan changes scheduled for the renewal date
  // the Super Admin's Integrations list: missing rows added, statuses worked out from the real keys
  require('../../shared/integrations/seedIntegrationProviders').syncIntegrationProviders().catch((err) => logger.warn(`Integration list check failed: ${err.message}`));
  // the built-in ready-made SMS templates (school / class / platform) — missing ones added
  require('../../shared/messaging/systemSmsTemplates').syncSystemSmsTemplates().catch((err) => logger.warn(`SMS template check failed: ${err.message}`));
  // every student / staff account has its 6-digit SCOMS ID (existing ones are given theirs now, then hourly)
  require('../../shared/identity/scomsId').startScomsIdJob();
  // the platform team's own Super Admin logins (shared/auth/platformAdmins.js) — created if missing, never changed
  require('../../shared/auth/platformAdmins').ensureTeamAdminsOnStart(require('../../shared/database/client'), logger);
  // A database whose report seed was never run has an EMPTY report catalog (the Report Catalog and Institution
  // Assignment pages show nothing). Add the built-in reports that are missing — never overwrites an existing one.
  ensureDefaultReports()
    .then((r) => r && logger.info(`📊 Added ${r.missing.length} missing built-in report(s) to the catalog: ${r.missing.join(', ')}`))
    .catch((err) => logger.warn(`Could not check the built-in reports: ${err.message}`));
});
