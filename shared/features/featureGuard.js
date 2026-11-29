/**
 * Server-side enforcement of sub-modules (shared/constants/featureCatalog.js).
 *
 *   router.use(requireFeatures('admin'))   — once per portal router, after auth + tenant
 *
 * Every request path is matched against the catalog's api[portal] patterns (":x" = any one
 * segment, a pattern also covers everything below it, the most specific match wins). When
 * that feature is off for the caller's institution the request is refused with
 * 403 FEATURE_DISABLED — the same thing the portals show when a page is opened by URL.
 * Paths no feature claims are untouched (core).
 *
 * pagesForPortal() gives a portal its page → feature map (for /auth/me), so the browser can
 * hide menu items and guard pages with the same longest-prefix rule.
 */
const { FEATURE_CATALOG, FEATURES_BY_KEY } = require('../constants/featureCatalog');
const { getDisabledFeatures } = require('./resolveFeatures');

const segs = (p) => String(p || '').split('?')[0].split('/').filter(Boolean);

/** [{ parts, featureKey, literal }] per portal, most specific first. */
const compile = (portal) => FEATURE_CATALOG
  .flatMap((f) => (f.api?.[portal] || []).map((pattern) => {
    const parts = segs(pattern);
    return { parts, featureKey: f.key, literal: parts.filter((s) => !s.startsWith(':')).length };
  }))
  .sort((a, b) => b.parts.length - a.parts.length || b.literal - a.literal);

const compiled = {};
const routesFor = (portal) => { if (!compiled[portal]) compiled[portal] = compile(portal); return compiled[portal]; };

/** The feature an API path belongs to in this portal, or null (core). */
const featureForApiPath = (portal, path) => {
  const p = segs(path);
  const hit = routesFor(portal).find(({ parts }) => parts.length <= p.length && parts.every((s, i) => s.startsWith(':') || s === p[i]));
  return hit ? hit.featureKey : null;
};

const requireFeatures = (portal) => async (req, res, next) => {
  try {
    if (!req.institutionId || req.method === 'OPTIONS') return next();
    const featureKey = featureForApiPath(portal, req.path);
    if (!featureKey) return next();
    const off = await getDisabledFeatures(req.institutionId);
    if (!off.includes(featureKey)) return next();
    const label = FEATURES_BY_KEY[featureKey]?.label || featureKey;
    return res.status(403).json({
      success: false,
      code: 'FEATURE_DISABLED',
      feature: featureKey,
      message: `"${label}" is not enabled for your institution. Contact your Super Admin to activate it.`,
      errors: [],
    });
  } catch (err) {
    return next(err);
  }
};

/** { "fee/policy": "fee.policy", ... } — this portal's pages that belong to a feature. */
const pagesForPortal = (portal) => {
  const map = {};
  FEATURE_CATALOG.forEach((f) => (f.web?.[portal] || []).forEach((p) => { map[p] = f.key; }));
  return map;
};

module.exports = { requireFeatures, featureForApiPath, pagesForPortal };
