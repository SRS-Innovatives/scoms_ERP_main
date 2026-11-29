// Examination Service — /api/v1/staff/exams/*, /exam-schedules/*
import apiCall from './api';

export const examService = {
  getMySchedules: async () => apiCall('/exams/my-schedules'),
  // duties the Institute Admin allotted to me, grouped by exam — the Duty Allotment Letter
  getMyDuties: async () => apiCall('/exam-duties/mine'),
  getRoster: async (scheduleId) => apiCall(`/exam-schedules/${scheduleId}/roster`),
  saveMarks: async (scheduleId, marks) => apiCall(`/exam-schedules/${scheduleId}/marks`, { method: 'POST', body: { marks } }),
  publishMarks: async (scheduleId) => apiCall(`/exam-schedules/${scheduleId}/publish`, { method: 'POST' }),
  submitMarks: async (scheduleId) => apiCall(`/exam-schedules/${scheduleId}/submit`, { method: 'POST' }),
  createCorrectionRequest: async (scheduleId, payload) =>
    apiCall(`/exam-schedules/${scheduleId}/corrections`, { method: 'POST', body: payload }),
  getMyCorrectionRequests: async () => apiCall('/exams/my-corrections'),
  // Excel sheet of the students you teach in this subject (+ marks already saved), to fill and upload back
  downloadMarksTemplate: async (scheduleId) => apiCall(`/exam-schedules/${scheduleId}/marks-template`, { responseType: 'blob' }),
  importMarksCsv: async (scheduleId, file) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiCall(`/exam-schedules/${scheduleId}/import`, { method: 'POST', body: formData });
  },
  getSubjectPerformance: async () => apiCall('/exams/subject-performance'),
  getStudentPerformance: async () => apiCall('/exams/student-performance'),
  getMySubjects: async () => apiCall('/questions/my-subjects'),
  getQuestions: async (filters = {}) => {
    const params = new URLSearchParams(filters).toString();
    return apiCall(`/questions${params ? `?${params}` : ''}`);
  },
  createQuestion: async (payload) => apiCall('/questions', { method: 'POST', body: payload }),
  generateQuestionPaper: async (payload) => apiCall('/questions/generate-paper', { method: 'POST', body: payload }),
};

export default examService;
