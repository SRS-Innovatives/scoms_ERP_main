// My Approvals — steps of the school's approval chains waiting for my role
// /api/v1/staff/approvals (rules: shared/workflow/engine.js)
import apiCall from './api';

export const approvalsService = {
  getMine: async () => apiCall('/approvals'),
  getHistory: async (id) => apiCall(`/approvals/${id}`),
  decide: async (id, decision, comment) => apiCall(`/approvals/${id}/decide`, { method: 'POST', body: { decision, comment } }),
};

export default approvalsService;
