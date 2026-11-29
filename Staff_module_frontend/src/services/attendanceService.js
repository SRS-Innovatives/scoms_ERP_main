// Attendance Service — /api/v1/staff/attendance/*
import apiCall from './api';

const refreshBadges = (res) => { window.dispatchEvent(new Event('scoms:refresh-badges')); return res; }; // sidebar badge (Sidebar.jsx)
export const attendanceService = {
  getSmsStatus: async () => apiCall('/attendance/sms-status'),
  // menu badge: classes not yet marked today + corrections waiting (approvers only)
  getPendingSummary: async () => apiCall('/attendance/pending-summary'),
  getMyClasses: async () => apiCall('/attendance/my-classes'),
  // Sections this staff member is class teacher of — offered for daily attendance
  getClassTeacherSections: async () => apiCall('/attendance/class-teacher-sections'),
  // subjectId (optional): for an elective subject the roster lists only the students who chose it
  getRoster: async (sectionId, subjectId) => apiCall(`/attendance/roster?sectionId=${sectionId}${subjectId ? `&subjectId=${subjectId}` : ''}`),
  getSession: async (sectionId, date, periodNumber = 1) =>
    apiCall(`/attendance/session?sectionId=${sectionId}&date=${date}&periodNumber=${periodNumber}`),
  // limit: how many recent sessions (server default 30, max 2000) — pass a large one when
  // totalling attendance per class/subject, or the totals only cover the last ~week
  getHistory: async (sectionId, limit) => {
    const q = new URLSearchParams({ ...(sectionId && { sectionId }), ...(limit && { limit: String(limit) }) }).toString();
    return apiCall(`/attendance/history${q ? `?${q}` : ''}`);
  },
  getMonthlyGrid: async (sectionId, month, year) => apiCall(`/attendance/monthly-grid?sectionId=${sectionId}&month=${month}&year=${year}`),
  markAttendance: async (payload) => apiCall('/attendance/mark', { method: 'POST', body: payload }).then(refreshBadges),
  updateAttendance: async (sessionId, records) => apiCall(`/attendance/${sessionId}`, { method: 'PATCH', body: { records } }).then(refreshBadges),
  requestCorrection: async (sessionId, payload) => apiCall(`/attendance/${sessionId}/corrections`, { method: 'POST', body: payload }),
  getMyCorrections: async () => apiCall('/attendance-corrections/mine'),
  getPendingCorrections: async () => apiCall('/attendance-corrections'),
  reviewCorrection: async (id, decision, remarks) =>
    apiCall(`/attendance-corrections/${id}/review`, { method: 'POST', body: { decision, remarks } }).then(refreshBadges),
};

export default attendanceService;
