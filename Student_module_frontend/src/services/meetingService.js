// Online Meetings (parent) — /api/v1/student/meetings · shared/meetings
import apiCall from './api';

export const meetingService = {
  /** { upcoming, past, nextBefore } — every child's meetings together */
  getMine: async (before) => apiCall(`/meetings${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  /** → { url } to open (checked by the server: your child's meeting, and the time) */
  join: async (id) => apiCall(`/meetings/${id}/join`, { method: 'POST' }),
  // asking a teacher for a meeting (shared/meetings/meetingRequestService.js)
  /** { enabled, requests } — every child's requests */
  requests: async () => apiCall('/meetings/requests'),
  /** { enabled, child, teachers, offDays, topics, maxDaysAhead } for the active child */
  requestForm: async (studentId) => apiCall(`/meetings/request-form${studentId ? `?studentId=${encodeURIComponent(studentId)}` : ''}`),
  sendRequest: async (body) => apiCall('/meetings/requests', { method: 'POST', body }),
  cancelRequest: async (id) => apiCall(`/meetings/requests/${id}/cancel`, { method: 'POST' }),
};

export default meetingService;
