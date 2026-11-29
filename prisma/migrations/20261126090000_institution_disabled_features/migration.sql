-- Sub-modules Super Admin switched OFF per institution (shared/constants/featureCatalog.js).
-- Only off keys are stored; NULL = everything on, so existing institutions are unchanged.
ALTER TABLE "Institution" ADD COLUMN     "disabledFeatures" JSONB;
