// My Approvals — steps of the school's approval chains waiting for my role
// /api/v1/staff/approvals (rules: shared/workflow/engine.js)
import apiCall from './api';
import studentLeaveService from './studentLeaveService';

export const approvalsService = {
  getMine: async () => apiCall('/approvals'),
  getHistory: async (id) => apiCall(`/approvals/${id}`),
  decide: async (id, decision, comment) => {
    studentLeaveService.forget(); // a student-leave decision changes that list
    return apiCall(`/approvals/${id}/decide`, { method: 'POST', body: { decision, comment } });
  },
};

export default approvalsService;
