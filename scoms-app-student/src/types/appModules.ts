/** Mirrors shared/appModules/resolveAppModules.js — GET /app-modules on the mobile gateway. */
export type AppModuleReason =
  | 'NOT_FOR_ROLE'
  | 'INSTITUTION_MODULE_DISABLED'
  | 'HIDDEN_BY_SUPER_ADMIN' // locked off by the Super Admin
  | 'HIDDEN_BY_SCHOOL' // switched off by the school (Mobile App Access)
  | 'NO_INSTITUTION'
  | null;

export interface AppModule {
  key: string;
  label: string;
  group: string;
  visible: boolean;
  reason: AppModuleReason;
}

export interface AppModulesResponse {
  app: string;
  role: string;
  modules: AppModule[];
  /** the bottom-bar modules the school chose for this role (or the defaults), in order — older gateways omit it */
  tabs?: string[];
}
