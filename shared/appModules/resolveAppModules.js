/**
 * Resolves which mobile-app modules a given role sees for a given institution — two layers.
 *
 * A module is visible only when ALL of these hold:
 *   1. the role is one the module is meant for (catalog `roles`),
 *   2. the institution has the module it depends on (catalog `requires`; null = always),
 *   3. the SUPER ADMIN has not locked it off for this institution (InstitutionAppModuleSetting row with
 *      visible = false, per setting column: the role in the student app, ALL_STAFF in the staff app),
 *   4. the SCHOOL shows it to this role (InstitutionAppPreference — Institute Admin → Mobile App Access):
 *      `hidden` → off, `shown` → on, otherwise the default — the catalog default, or on when the Super Admin
 *      had turned it on (a visible = true row, from before schools chose themselves).
 *
 * Every lookup goes through shared/utils/hotCache.js and is dropped the moment its table is written, so a
 * change takes effect on the next request.
 */
const prisma = require('../database/client');
const { cached } = require('../utils/hotCache');
const { resolveEnabledModulesForInstitution } = require('../moduleRegistry/resolveModules');
const { getApp, isDefaultVisible, columnForRole, DEFAULT_TABS, MAX_TABS } = require('./catalog');

/** The institution's enabled optional-module keys — same cache entry requireModule() uses. */
const getInstitutionEnabledModules = (institutionId) =>
  cached('institutionModules', institutionId, async () => {
    const institution = await prisma.institution.findUnique({
      where: { id: institutionId },
      select: { modules: true },
    });
    return resolveEnabledModulesForInstitution({ id: institutionId, modules: institution?.modules });
  });

/** Super Admin layer: Map `${column}:${moduleKey}` → visible (false = locked off). */
const getOverrides = (institutionId, appKey) =>
  cached('appModuleSettings', `${institutionId}:${appKey}`, async () => {
    const rows = await prisma.institutionAppModuleSetting.findMany({
      where: { institutionId, app: appKey },
      select: { role: true, moduleKey: true, visible: true },
    });
    return new Map(rows.map((r) => [`${r.role}:${r.moduleKey}`, r.visible]));
  });

const asKeys = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

/** School layer: Map role → { hidden: Set, shown: Set, tabs: [] }. */
const getPreferences = (institutionId, appKey) =>
  cached('appModulePrefs', `${institutionId}:${appKey}`, async () => {
    const rows = await prisma.institutionAppPreference.findMany({
      where: { institutionId, app: appKey },
      select: { role: true, hidden: true, shown: true, tabs: true },
    });
    return new Map(rows.map((r) => [r.role, { hidden: new Set(asKeys(r.hidden)), shown: new Set(asKeys(r.shown)), tabs: asKeys(r.tabs) }]));
  });

const EMPTY_PREF = { hidden: new Set(), shown: new Set(), tabs: [] };

/** Super Admin layer only: locked off for this setting column? */
const isLocked = (mod, columnKey, overrides) => overrides.get(`${columnKey}:${mod.key}`) === false;

/** What the school sees as the starting value for a module (before its own choice). */
const schoolDefault = (mod, columnKey, overrides) => overrides.get(`${columnKey}:${mod.key}`) === true || isDefaultVisible(mod, columnKey);

/** Kept for older callers: whether the Super Admin layer (or the default) shows the module. */
const isShownBySetting = (mod, columnKey, overrides) => {
  const override = overrides.get(`${columnKey}:${mod.key}`);
  return override === undefined ? isDefaultVisible(mod, columnKey) : override;
};

/** Why a module is not visible to a role, or null when it is. */
const visibilityReason = (app, mod, role, enabledModules, overrides, prefs) => {
  const column = columnForRole(app, role);
  if (!column || !mod.roles.includes(role)) return 'NOT_FOR_ROLE';
  if (mod.requires && !enabledModules.includes(mod.requires)) return 'INSTITUTION_MODULE_DISABLED';
  if (isLocked(mod, column.key, overrides)) return 'HIDDEN_BY_SUPER_ADMIN';
  const pref = prefs.get(role) || EMPTY_PREF;
  if (pref.hidden.has(mod.key)) return 'HIDDEN_BY_SCHOOL';
  if (pref.shown.has(mod.key)) return null;
  return schoolDefault(mod, column.key, overrides) ? null : 'HIDDEN_BY_SCHOOL';
};

const layers = (institutionId, appKey) => Promise.all([
  getInstitutionEnabledModules(institutionId),
  getOverrides(institutionId, appKey),
  getPreferences(institutionId, appKey),
]);

/**
 * Every module in the app's catalog with its visibility for this role:
 *   [{ key, label, group, visible, reason }]
 */
const resolveAppModules = async ({ institutionId, appKey, role }) => {
  const app = getApp(appKey);
  if (!app) return [];
  if (!institutionId) {
    return app.modules.map((m) => ({ key: m.key, label: m.label, group: m.group, visible: false, reason: 'NO_INSTITUTION' }));
  }
  const [enabledModules, overrides, prefs] = await layers(institutionId, appKey);
  return app.modules.map((m) => {
    const reason = visibilityReason(app, m, role, enabledModules, overrides, prefs);
    return { key: m.key, label: m.label, group: m.group, visible: reason === null, reason };
  });
};

/**
 * The bottom-bar modules for this role, in order (at most MAX_TABS): the school's choice, or the default —
 * only modules the role can see. The app fills any free place from its own order.
 */
const resolveAppTabs = async ({ institutionId, appKey, role }) => {
  const app = getApp(appKey);
  if (!app || !institutionId) return [];
  const [enabledModules, overrides, prefs] = await layers(institutionId, appKey);
  const chosen = (prefs.get(role)?.tabs?.length ? prefs.get(role).tabs : DEFAULT_TABS[appKey]?.[role]) || [];
  return chosen.filter((key) => {
    const mod = app.modules.find((m) => m.key === key);
    return mod && visibilityReason(app, mod, role, enabledModules, overrides, prefs) === null;
  }).slice(0, MAX_TABS);
};

/** Whether one module is visible — used per request by requireAppModule(). */
const isAppModuleVisible = async ({ institutionId, appKey, role, moduleKey }) => {
  const app = getApp(appKey);
  const mod = app?.modules.find((m) => m.key === moduleKey);
  if (!mod || !institutionId) return false;
  const [enabledModules, overrides, prefs] = await layers(institutionId, appKey);
  return visibilityReason(app, mod, role, enabledModules, overrides, prefs) === null;
};

module.exports = {
  resolveAppModules,
  resolveAppTabs,
  isAppModuleVisible,
  getInstitutionEnabledModules,
  getOverrides,
  getPreferences,
  isShownBySetting,
  isLocked,
  schoolDefault,
};
