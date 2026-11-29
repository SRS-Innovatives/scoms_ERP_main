import { apiCall } from './api';

const BASE = '/api/v1/super-admin';

export const subscriptionService = {
  // Plans & packages: main (Basic / Standard / Premium) + custom plans
  getPlans: async () => apiCall(`${BASE}/plans`),
  getPlan: async (id) => apiCall(`${BASE}/plans/${id}`),
  createPlan: async (payload) => apiCall(`${BASE}/plans`, { method: 'POST', body: payload }),
  // → { plan, accessChanged, follow } — follow = institutions that would get the plan's new modules
  updatePlan: async (id, payload) => apiCall(`${BASE}/plans/${id}`, { method: 'PATCH', body: payload }),
  createDefaultPlans: async () => apiCall(`${BASE}/plans/defaults`, { method: 'POST' }),
  propagatePlan: async (id, dryRun = true) => apiCall(`${BASE}/plans/${id}/propagate`, { method: 'POST', body: { dryRun } }),

  // Add-ons (Hostel, Transport … on top of a plan)
  getAddOns: async () => apiCall(`${BASE}/plan-addons`),
  createAddOn: async (payload) => apiCall(`${BASE}/plan-addons`, { method: 'POST', body: payload }),
  updateAddOn: async (id, payload) => apiCall(`${BASE}/plan-addons/${id}`, { method: 'PATCH', body: payload }),

  // One institution's plan
  getInstitutionPlan: async (institutionId) => apiCall(`${BASE}/institutions/${institutionId}/plan`),
  previewInstitutionPlan: async (institutionId, payload) => apiCall(`${BASE}/institutions/${institutionId}/plan/preview`, { method: 'POST', body: payload }),
  changeInstitutionPlan: async (institutionId, payload) => apiCall(`${BASE}/institutions/${institutionId}/plan`, { method: 'POST', body: payload }),
  resetInstitutionPlan: async (institutionId) => apiCall(`${BASE}/institutions/${institutionId}/plan/reset`, { method: 'POST' }),
  cancelPendingPlan: async (institutionId) => apiCall(`${BASE}/institutions/${institutionId}/plan/pending`, { method: 'DELETE' }),

  // Invoices worked out from the plan
  previewPlanInvoice: async (payload) => apiCall(`${BASE}/invoices/from-plan/preview`, { method: 'POST', body: payload }),
  generatePlanInvoice: async (payload) => apiCall(`${BASE}/invoices/from-plan`, { method: 'POST', body: payload }),

  getSubscriptions: async (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return apiCall(`${BASE}/subscriptions${query ? `?${query}` : ''}`);
  },
  getRenewals: async () => apiCall(`${BASE}/subscriptions/renewals`),
  sendRenewalReminder: async (id) => apiCall(`${BASE}/subscriptions/${id}/remind`, { method: 'POST' }),
};

export default subscriptionService;
