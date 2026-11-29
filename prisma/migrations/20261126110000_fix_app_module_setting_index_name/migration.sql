-- Postgres cut the unique index created in 20261121150000_app_module_visibility to 63 characters
-- ("...moduleKey_ke"); Prisma expects its own shortened form ("...moduleKe_key"). Rename it so a
-- database built from the migrations matches schema.prisma exactly (the CI drift check relies on
-- that). Harmless: only the index name changes, and it is skipped if already renamed.
ALTER INDEX IF EXISTS "InstitutionAppModuleSetting_institutionId_app_role_moduleKey_ke" RENAME TO "InstitutionAppModuleSetting_institutionId_app_role_moduleKe_key";
