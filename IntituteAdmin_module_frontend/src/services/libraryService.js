// Library Service — /api/v1/admin/library/*
import apiCall from './api';

const getBooks = () => apiCall('/library/books');
const createBook = (payload) => apiCall('/library/books', { method: 'POST', body: payload });

const issueBook = (payload) => apiCall('/library/issue', { method: 'POST', body: payload });
const getActiveIssues = () => apiCall('/library/issues');
const returnBook = (issueId) => apiCall('/library/return', { method: 'POST', body: { issueId } });

const getFines = () => apiCall('/library/fines');
const collectFine = (id) => apiCall(`/library/fines/${id}/collect`, { method: 'PATCH' });

const getReports = () => apiCall('/library/reports');

/** Library Members & Cards — the membership number is the student's admission number */
const getMembers = (params = {}) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return apiCall(`/library/members${q ? `?${q}` : ''}`);
};
const registerMember = (studentId, customFields) => apiCall('/library/members', { method: 'POST', body: { studentId, customFields } });
const registerClass = (sectionId) => apiCall('/library/members/class', { method: 'POST', body: { sectionId } });
const setMemberStatus = (id, status) => apiCall(`/library/members/${id}/status`, { method: 'PATCH', body: { status } });
const getCards = ({ sectionId, studentId }) => apiCall(`/library/cards?${sectionId ? `sectionId=${sectionId}` : `studentId=${studentId}`}`);
const lookupCard = (code) => apiCall(`/library/lookup?code=${encodeURIComponent(code)}`);

export const libraryService = {
  getMembers, registerMember, registerClass, setMemberStatus, getCards, lookupCard,
  getBooks, createBook,
  issueBook, getActiveIssues, returnBook,
  getFines, collectFine,
  getReports,
};
export default libraryService;
