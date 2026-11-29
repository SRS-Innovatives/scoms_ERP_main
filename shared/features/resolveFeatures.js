/**
 * Which sub-modules (shared/constants/featureCatalog.js) are OFF for an institution.
 *
 * A feature is off when
 *   - its module is off for the institution (same module set requireModule() uses), or
 *   - Super Admin switched it off (Institution.disabledFeatures).
 * Everything else is on — including features added to the catalog later.
 *
 * Cached per institution (shared/utils/hotCache.js); the entry is dropped whenever the
 * Institution row (or the module registry) is written, so a Super Admin change applies on
 * the next request in the same process (other processes: within HOT_CACHE_TTL_MS).
 */
const prisma = require('../database/client');
const { cached } = require('../utils/hotCache');
const { CORE_MODULE_KEYS } = require('../constants/institutionModules');
const { FEATURE_CATALOG, FEATURES_BY_KEY, sanitizeFeatureKeys } = require('../constants/featureCatalog');
const { getInstitutionEnabledModules } = require('../appModules/resolveAppModules');

/** Sorted list of feature keys that are off for this institution ([] = everything on). */
const getDisabledFeatures = (institutionId) => {
  if (!institutionId) return Promise.resolve([]);
  return cached('institutionFeatures', institutionId, async () => {
    const [enabledModules, inst] = await Promise.all([
      getInstitutionEnabledModules(institutionId),
      prisma.institution.findUnique({ where: { id: institutionId }, select: { disabledFeatures: true } }),
    ]);
    const moduleOn = (m) => CORE_MODULE_KEYS.includes(m) || enabledModules.includes(m);
    const off = new Set(sanitizeFeatureKeys(inst?.disabledFeatures));
    FEATURE_CATALOG.forEach((f) => { if (!moduleOn(f.module)) off.add(f.key); });
    return [...off].sort();
  });
};

const isFeatureEnabled = async (institutionId, featureKey) => {
  if (!FEATURES_BY_KEY[featureKey]) return true; // not a switchable feature
  return !(await getDisabledFeatures(institutionId)).includes(featureKey);
};

module.exports = { getDisabledFeatures, isFeatureEnabled };
