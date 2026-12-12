// Online Meetings (parent) — /api/v1/student/meetings · shared/meetings
import apiCall from './api';

export const meetingService = {
  /** { upcoming, past, nextBefore } — every child's meetings together */
  getMine: async (before) => apiCall(`/meetings${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  /** → { url } to open (checked by the server: your child's meeting, and the time) */
  join: async (id) => apiCall(`/meetings/${id}/join`, { method: 'POST' }),
};

export default meetingService;
