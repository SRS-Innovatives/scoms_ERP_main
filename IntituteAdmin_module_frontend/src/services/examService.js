// Examination Service — /api/v1/admin/exams, /exam-schedules
import apiCall from './api';

const getExams = () => apiCall('/exams');

// Class Marks Upload — one sheet with every subject of an exam for a class
const getClassMarksOptions = (examId) => apiCall(`/exams/${examId}/class-marks/options`);
const downloadClassMarksTemplate = (examId, courseId, sectionId) => apiCall(`/exams/${examId}/class-marks/template?${new URLSearchParams({ courseId, ...(sectionId && { sectionId }) })}`, { responseType: 'blob' });
const previewClassMarks = (examId, file, courseId, sectionId) => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('courseId', courseId);
  if (sectionId) formData.append('sectionId', sectionId);
  return apiCall(`/exams/${examId}/class-marks/preview`, { method: 'POST', body: formData });
};
const saveClassMarks = (examId, payload) => apiCall(`/exams/${examId}/class-marks`, { method: 'POST', body: payload });
const createExam = (payload) => apiCall('/exams', { method: 'POST', body: payload });
const updateExamStatus = (id, status) => apiCall(`/exams/${id}/status`, { method: 'PATCH', body: { status } });
const setHallTicketRelease = (id, released) => apiCall(`/exams/${id}/hall-tickets`, { method: 'PATCH', body: { released } });
const setExamAssessment = (id, payload) => apiCall(`/exams/${id}/assessment`, { method: 'PATCH', body: payload });
const getRankList = (examId) => apiCall(`/exams/${examId}/rank-list`);
/** Reports → Exam Result Report (sectionId optional). */
const getResultReport = (examId, sectionId) => apiCall(`/exams/${examId}/result-report${sectionId ? `?sectionId=${encodeURIComponent(sectionId)}` : ''}`);
const getConsolidatedReport = (examId, sectionId) =>
  apiCall(`/exams/${examId}/consolidated-report${sectionId ? `?sectionId=${sectionId}` : ''}`);

const getSchedules = (examId) => apiCall(`/exam-schedules${examId ? `?examId=${examId}` : ''}`);
// Read-only insights built from real exam records
const getSubjectAnalysis = (examId) => apiCall(`/exams/${examId}/subject-analysis`);
const getHallTickets = (examId, sectionId) => apiCall(`/exams/${examId}/hall-tickets?sectionId=${sectionId}`);
const getProgressReport = (studentId, examId) => apiCall(`/students/${studentId}/progress-report${examId ? `?examId=${examId}` : ''}`);
const createSchedule = (payload) => apiCall('/exam-schedules', { method: 'POST', body: payload });
const deleteSchedule = (id) => apiCall(`/exam-schedules/${id}`, { method: 'DELETE' });
const getMarksRoster = (scheduleId) => apiCall(`/exam-schedules/${scheduleId}/marks`);
const saveMarks = (scheduleId, marks) => apiCall(`/exam-schedules/${scheduleId}/marks`, { method: 'POST', body: { marks } });
const publishResults = (scheduleId) => apiCall(`/exam-schedules/${scheduleId}/publish`, { method: 'POST' });
const unlockSchedule = (scheduleId, reason) => apiCall(`/exam-schedules/${scheduleId}/unlock`, { method: 'POST', body: { reason } });
// Excel sheet of this subject's students (+ marks already saved) to fill in and upload back
const downloadMarksTemplate = (scheduleId) => apiCall(`/exam-schedules/${scheduleId}/marks-template`, { responseType: 'blob' });

const importMarksCsv = (scheduleId, file) => {
  const formData = new FormData();
  formData.append('file', file);
  return apiCall(`/exam-schedules/${scheduleId}/import`, { method: 'POST', body: formData });
};

const submitMarks = (scheduleId) => apiCall(`/exam-schedules/${scheduleId}/submit`, { method: 'POST' });
const verifyMarks = (scheduleId) => apiCall(`/exam-schedules/${scheduleId}/verify`, { method: 'POST' });
const approveMarks = (scheduleId) => apiCall(`/exam-schedules/${scheduleId}/approve`, { method: 'POST' });
const returnMarks = (scheduleId, remarks) => apiCall(`/exam-schedules/${scheduleId}/return`, { method: 'POST', body: { remarks } });
const getReviewQueue = () => apiCall('/exam-review/queue');
const createCorrectionRequest = (scheduleId, payload) =>
  apiCall(`/exam-schedules/${scheduleId}/corrections`, { method: 'POST', body: payload });
const getCorrectionRequests = (status) => apiCall(`/exam-corrections${status ? `?status=${status}` : ''}`);
// Exam Duty Allotment — per exam: papers with their duties + the staff to pick from
const getExamDuties = (examId) => apiCall(`/exams/${examId}/duties`);
const assignDuty = (payload) => apiCall('/exam-duties', { method: 'POST', body: payload });
const removeDuty = (id) => apiCall(`/exam-duties/${id}`, { method: 'DELETE' });

const reviewCorrectionRequest = (id, decision, remarks) =>
  apiCall(`/exam-corrections/${id}/review`, { method: 'POST', body: { decision, remarks } });

export const examService = {
  getExams, getClassMarksOptions, downloadClassMarksTemplate, previewClassMarks, saveClassMarks, createExam, updateExamStatus, setHallTicketRelease, setExamAssessment, getRankList, getResultReport, getConsolidatedReport,
  getSchedules, createSchedule, deleteSchedule, getMarksRoster, saveMarks, publishResults,
  getSubjectAnalysis, getHallTickets, getProgressReport,
  unlockSchedule, importMarksCsv, downloadMarksTemplate,
  submitMarks, verifyMarks, approveMarks, returnMarks, getReviewQueue,
  createCorrectionRequest, getCorrectionRequests, reviewCorrectionRequest,
  getExamDuties, assignDuty, removeDuty,
};
export default examService;
