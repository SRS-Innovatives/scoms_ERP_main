/**
 * GET <app prefix>/app-modules — which app modules the logged-in user sees in this app, and the bottom tabs
 * (the Super Admin's locks + the school's own choices in Mobile App Access + the institution's modules + the
 * role — shared/appModules/resolveAppModules.js). The app builds its tabs, More menu and dashboard from it.
 *
 * Mounted like pushNotifications: after the reused Student/Staff router at the same
 * prefix, so req.user is already set by that router's own requireAuth.
 */
const express = require('express');
const { sendSuccess, appModules } = require('../../../../shared');

const forApp = (appKey) => {
  const router = express.Router();
  router.get('/app-modules', async (req, res, next) => {
    try {
      const who = { institutionId: req.user.institutionId, appKey, role: req.user.role };
      const [modules, tabs] = await Promise.all([appModules.resolveAppModules(who), appModules.resolveAppTabs(who)]);
      // tabs: the bottom-bar modules chosen by the school (Mobile App Access), or the defaults — in order
      return sendSuccess(res, { app: appKey, role: req.user.role, modules, tabs }, 'App modules retrieved');
    } catch (err) {
      next(err);
    }
  });
  return router;
};

module.exports = { forApp };
