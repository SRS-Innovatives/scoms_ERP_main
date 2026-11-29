import { apiCall } from './api';

export const institutionService = {
  getInstitutions: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return apiCall(`/api/v1/super-admin/institutions${query ? '?' + query : ''}`);
  },

  getInstitutionById: async (id) => {
    return apiCall(`/api/v1/super-admin/institutions/${id}`);
  },

  createInstitution: async (data) => {
    return apiCall('/api/v1/super-admin/institutions', { method: 'POST', body: data });
  },

  updateInstitutionStatus: async (id, status) => {
    return apiCall(`/api/v1/super-admin/institutions/${id}/status`, { method: 'PATCH', body: { status } });
  },

  updateInstitution: async (id, data) => {
    return apiCall(`/api/v1/super-admin/institutions/${id}`, { method: 'PUT', body: data });
  },

  getModuleCatalog: async () => {
    return apiCall('/api/v1/super-admin/institutions/modules-catalog');
  },

  // Per-type academic structure defaults + allowed option values (single source: shared/academic)
  getAcademicStructureCatalog: async () => {
    return apiCall('/api/v1/super-admin/institutions/academic-structure-catalog');
  },

  // Sub-modules per module: { [moduleKey]: { core, features: [{ key, label, description }] } }
  getFeatureCatalog: async () => {
    return apiCall('/api/v1/super-admin/institutions/feature-catalog');
  },

  // disabledFeatures (optional): sub-module keys switched OFF — left out = unchanged
  updateInstitutionModules: async (id, modules, disabledFeatures) => {
    return apiCall(`/api/v1/super-admin/institutions/${id}/modules`, { method: 'PATCH', body: { modules, ...(disabledFeatures && { disabledFeatures }) } });
  },

  // App Module Access — per-role module visibility in the mobile apps (shared/appModules)
  getInstitutionAppModules: async (id, app = 'STUDENT_APP') => {
    return apiCall(`/api/v1/super-admin/institutions/${id}/app-modules?app=${encodeURIComponent(app)}`);
  },

  updateInstitutionAppModules: async (id, app, hidden) => {
    return apiCall(`/api/v1/super-admin/institutions/${id}/app-modules`, { method: 'PUT', body: { app, hidden } });
  },

  deleteInstitution: async (id) => {
    return apiCall(`/api/v1/super-admin/institutions/${id}`, { method: 'DELETE' });
  }
};

export default institutionService;
