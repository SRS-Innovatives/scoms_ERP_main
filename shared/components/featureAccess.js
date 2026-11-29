/**
 * Browser-side page access for modules and sub-modules, shared by the Institute Admin, Staff
 * and Student portals. What is off is decided on the server (shared/features/resolveFeatures.js)
 * and delivered by /auth/me as institution.disabledFeatures + institution.featurePages; this
 * file only applies it to menus and pages, with the same longest-prefix rule the server uses.
 *
 *   createFeatureAccess({ institution, navigation, isModuleEnabled, portalRoot: '/admin' })
 *     .isFeatureEnabled('fee.refunds')
 *     .isPathAllowed('/admin/fee/refund')    → false when its module or sub-module is off
 *     .blockedReason('/admin/fee/refund')    → { kind: 'feature' | 'module', key } | null
 *
 * Before /auth/me resolves everything reads as allowed (fail-open), so menus don't flash
 * empty while loading — the server still refuses a disabled feature's API either way.
 */

const trimSlashes = (p) => String(p || '').split('?')[0].split('#')[0].replace(/^\/+|\/+$/g, '');

/** Does pattern `key` cover page `rel`? Whole segments, ":x" matches any one segment. */
const covers = (key, rel) => {
  const k = key.split('/');
  const r = rel.split('/');
  return k.length <= r.length && k.every((s, i) => s.startsWith(':') || s === r[i]);
};

/** Most specific key of `map` covering `rel` (more segments, then more literal segments). */
const longestPrefix = (map, rel) => {
  let best = null;
  let bestScore = -1;
  Object.keys(map).forEach((k) => {
    if (!covers(k, rel)) return;
    const parts = k.split('/');
    const score = parts.length * 100 + parts.filter((s) => !s.startsWith(':')).length;
    if (score > bestScore) { best = k; bestScore = score; }
  });
  return best;
};

/** Which module a menu entry belongs to. Default: the group's key (Institute Admin / Staff
 * groups are named after their module); the Student portal tags entries with `module`. */
const defaultModuleOf = (item, child) => child?.module || item.module || item.key;

export const createFeatureAccess = ({ institution, navigation = [], isModuleEnabled = () => true, portalRoot = '', moduleOf = defaultModuleOf }) => {
  const disabled = new Set(Array.isArray(institution?.disabledFeatures) ? institution.disabledFeatures : []);
  const featurePages = institution?.featurePages || {};
  const root = trimSlashes(portalRoot);

  // page → module, from the sidebar config (a group's key is its module key)
  const modulePages = {};
  navigation.forEach((item) => {
    const add = (path, moduleKey) => {
      const rel = trimSlashes(path);
      const inPortal = root && rel.startsWith(`${root}/`) ? rel.slice(root.length + 1) : rel;
      if (inPortal && moduleKey) modulePages[inPortal] = moduleKey;
    };
    if (item.path) add(item.path, moduleOf(item, null));
    (item.children || []).forEach((c) => add(c.path, moduleOf(item, c)));
  });

  const relative = (path) => {
    const rel = trimSlashes(path);
    return root && rel.startsWith(`${root}/`) ? rel.slice(root.length + 1) : rel === root ? '' : rel;
  };

  const isFeatureEnabled = (key) => !disabled.has(key);

  const blockedReason = (path) => {
    const rel = relative(path);
    if (!rel) return null;
    const fp = longestPrefix(featurePages, rel);
    if (fp && disabled.has(featurePages[fp])) return { kind: 'feature', key: featurePages[fp] };
    const mp = longestPrefix(modulePages, rel);
    if (mp && !isModuleEnabled(modulePages[mp])) return { kind: 'module', key: modulePages[mp] };
    return null;
  };

  return { isFeatureEnabled, isPathAllowed: (path) => !blockedReason(path), blockedReason };
};

export default createFeatureAccess;
