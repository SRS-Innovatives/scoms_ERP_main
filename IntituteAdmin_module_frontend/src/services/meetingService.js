// Online Meetings — /meetings · shared/meetings (the rules) · shared/components/meetings/MeetingsBoard.jsx (the screen)
import apiCall from './api';

export const meetingService = {
  list: async (before) => apiCall(`/meetings${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  options: async () => apiCall('/meetings/options'),
  students: async (sectionId) => apiCall(`/meetings/students?sectionId=${encodeURIComponent(sectionId)}`),
  create: async (body) => apiCall('/meetings', { method: 'POST', body }),
  update: async (id, body) => apiCall(`/meetings/${id}`, { method: 'PATCH', body }),
  cancel: async (id, reason) => apiCall(`/meetings/${id}/cancel`, { method: 'POST', body: { reason } }),
  join: async (id) => apiCall(`/meetings/${id}/join`, { method: 'POST' }),
  attendance: async (id) => apiCall(`/meetings/${id}/attendance`),
  // parents' meeting requests (shared/meetings/meetingRequestService.js)
  requests: async (staffId) => apiCall(`/meetings/requests${staffId ? `?staffId=${encodeURIComponent(staffId)}` : ''}`),
  requestCount: async () => apiCall('/meetings/requests/count'),
  acceptRequest: async (id, body) => apiCall(`/meetings/requests/${id}/accept`, { method: 'POST', body }),
  declineRequest: async (id, reason) => apiCall(`/meetings/requests/${id}/decline`, { method: 'POST', body: { reason } }),
  requestSettings: async () => apiCall('/meetings/request-settings'),
  saveRequestSettings: async (parentMeetingRequests) => apiCall('/meetings/request-settings', { method: 'PUT', body: { parentMeetingRequests } }),
};

export default meetingService;
