/**
 * Institute Admin → Settings → Mobile App Access: which modules each role sees in the Student / Parent app and
 * the Staff app, and the 3 bottom-bar tabs per role. The school decides inside what the Super Admin allows —
 * a module the Super Admin locked off shows as locked here and cannot be turned on
 * (shared/appModules/resolveAppModules.js). Changes reach the apps the next time they are opened.
 *
 *   GET /app-access?app=STAFF_APP
 *   PUT /app-access { app, visible: { ROLE: [moduleKey…] }, tabs: { ROLE: [moduleKey…] } }
 *       `visible` per role is the complete list of modules that role should see (any role left out is unchanged).
 */
const { prisma, sendSuccess, ValidationError, appModules } = require('../../../shared');

const { APPS, getApp, columnForRole, ROLE_LABELS, DEFAULT_TABS, MAX_TABS, getInstitutionEnabledModules, getOverrides, getPreferences, isLocked, schoolDefault } = appModules;

const appOrThrow = (key) => {
  const app = getApp(key || 'STUDENT_APP');
  if (!app) throw new ValidationError(`Unknown app — expected one of ${Object.keys(APPS).join(', ')}`);
  return app;
};

const build = async (institutionId, app) => {
  const [enabled, overrides, prefs] = await Promise.all([
    getInstitutionEnabledModules(institutionId), getOverrides(institutionId, app.key), getPreferences(institutionId, app.key),
  ]);
  const roles = app.roles.map((role) => ({ role, label: ROLE_LABELS[role] || role }));
  const modules = app.modules.map((m) => ({
    key: m.key,
    label: m.label,
    group: m.group,
    institutionEnabled: !m.requires || enabled.includes(m.requires),
    perRole: Object.fromEntries(app.roles.map((role) => {
      const col = columnForRole(app, role);
      const applicable = m.roles.includes(role);
      const locked = applicable && isLocked(m, col.key, overrides);
      const pref = prefs.get(role);
      const def = applicable && schoolDefault(m, col.key, overrides);
      const chosen = !applicable || locked ? false : pref?.hidden.has(m.key) ? false : pref?.shown.has(m.key) ? true : def;
      return [role, { applicable, locked, visible: chosen, defaultVisible: def }];
    })),
  }));
  // only tabs the role can actually see (a suggested tab that is off, e.g. Messages, is left out — it comes
  // back by itself once the module is switched on, as long as the school keeps the suggestion)
  const seen = (role, key) => modules.find((m) => m.key === key)?.perRole[role]?.visible;
  const tabs = Object.fromEntries(app.roles.map((role) => [role,
    (prefs.get(role)?.tabs?.length ? prefs.get(role).tabs : (DEFAULT_TABS[app.key]?.[role] || [])).filter((k) => seen(role, k))]));
  const customTabs = Object.fromEntries(app.roles.map((role) => [role, Boolean(prefs.get(role)?.tabs?.length)]));
  return { app: app.key, label: app.label, roles, modules, tabs, customTabs, defaultTabs: DEFAULT_TABS[app.key] || {}, maxTabs: MAX_TABS };
};

const getAppAccess = async (req, res, next) => {
  try {
    const app = appOrThrow(req.query.app);
    return sendSuccess(res, await build(req.institutionId, app), `${app.label} access`);
  } catch (err) { next(err); }
};

const updateAppAccess = async (req, res, next) => {
  try {
    const app = appOrThrow(req.body?.app);
    const visibleIn = req.body?.visible || {};
    const tabsIn = req.body?.tabs || {};
    if (typeof visibleIn !== 'object' || typeof tabsIn !== 'object') throw new ValidationError('visible and tabs are { ROLE: [moduleKey] }');
    const overrides = await getOverrides(req.institutionId, app.key);
    const prefs = await getPreferences(req.institutionId, app.key);
    const errors = [];
    const writes = [];

    for (const role of app.roles) {
      if (visibleIn[role] === undefined && tabsIn[role] === undefined) continue;
      const col = columnForRole(app, role);
      const current = prefs.get(role);
      const wanted = visibleIn[role] === undefined ? null : new Set((Array.isArray(visibleIn[role]) ? visibleIn[role] : []).map(String));
      const hidden = [];
      const shown = [];
      for (const m of app.modules) {
        if (!m.roles.includes(role) || isLocked(m, col.key, overrides)) continue; // not this role's, or locked by the Super Admin
        const on = wanted ? wanted.has(m.key) : !current?.hidden.has(m.key) && (current?.shown.has(m.key) || schoolDefault(m, col.key, overrides));
        const def = schoolDefault(m, col.key, overrides);
        if (on && !def) shown.push(m.key);
        if (!on && def) hidden.push(m.key);
      }
      const isOn = (key) => {
        const m = app.modules.find((x) => x.key === key);
        return m && m.roles.includes(role) && !isLocked(m, col.key, overrides) && !hidden.includes(key) && (shown.includes(key) || schoolDefault(m, col.key, overrides));
      };
      let tabs = tabsIn[role] === undefined ? (current?.tabs || []) : tabsIn[role];
      if (!Array.isArray(tabs)) { errors.push(`${ROLE_LABELS[role]}: tabs must be a list`); continue; }
      tabs = [...new Set(tabs.map(String))];
      if (tabs.length > MAX_TABS) errors.push(`${ROLE_LABELS[role]}: choose at most ${MAX_TABS} bottom tabs`);
      const off = tabs.filter((k) => !isOn(k));
      if (off.length) errors.push(`${ROLE_LABELS[role]}: a bottom tab must be a module this role sees (${off.join(', ')})`);
      // the suggestion (minus modules that are off) counts as "keep the suggestion" — stored as nothing
      const suggestion = DEFAULT_TABS[app.key]?.[role] || [];
      const same = JSON.stringify(tabs) === JSON.stringify(suggestion) || JSON.stringify(tabs) === JSON.stringify(suggestion.filter(isOn));
      writes.push({ role, hidden, shown, tabs: same ? [] : tabs });
    }
    if (errors.length) throw new ValidationError(errors.join('. '));

    await prisma.$transaction(writes.map((w) => (w.hidden.length || w.shown.length || w.tabs.length
      ? prisma.institutionAppPreference.upsert({
        where: { institutionId_app_role: { institutionId: req.institutionId, app: app.key, role: w.role } },
        create: { institutionId: req.institutionId, app: app.key, role: w.role, hidden: w.hidden, shown: w.shown, tabs: w.tabs, updatedById: req.user.id },
        update: { hidden: w.hidden, shown: w.shown, tabs: w.tabs, updatedById: req.user.id },
      })
      : prisma.institutionAppPreference.deleteMany({ where: { institutionId: req.institutionId, app: app.key, role: w.role } }))));

    prisma.auditLog.create({
      data: {
        institutionId: req.institutionId, userId: req.user.id, action: 'APP_ACCESS_UPDATED', module: 'SETTINGS',
        entity: 'InstitutionAppPreference', entityId: `${req.institutionId}:${app.key}`, newValues: JSON.stringify({ app: app.key, roles: writes }),
        ipAddress: req.ip || '', userAgent: req.get('user-agent') || '',
      },
    }).catch(() => {});

    return sendSuccess(res, await build(req.institutionId, app), `${app.label} access saved — the apps pick it up the next time they are opened`);
  } catch (err) { next(err); }
};

module.exports = { getAppAccess, updateAppAccess };
