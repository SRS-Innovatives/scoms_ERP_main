// Leave Service — /api/v1/student/leave
import apiCall from './api';

export const leaveService = {
  getMyLeaves: async () => apiCall('/leave'),
  getLeaveTypes: async () => apiCall('/leave/types'),
  apply: async (payload) => apiCall('/leave', { method: 'POST', body: payload }),
  /** Sundays and the school's holidays between from and to (YYYY-MM-DD) → [{ date, label }] */
  getOffDays: async (from, to) => apiCall(`/leave/off-days?from=${from}&to=${to}`),
};

export default leaveService;
