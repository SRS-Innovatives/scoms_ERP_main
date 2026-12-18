// SMS Broadcast Center & History Service — /api/v1/staff/sms/*
import apiCall from './api';

export const smsService = {
  broadcastToSection: async (sectionId, message) => apiCall('/sms/broadcast', { method: 'POST', body: { sectionId, message } }),
  /** a ready-made class template in each family's language: template = { category, blanks, language } */
  broadcastTemplate: async (sectionId, template) => apiCall('/sms/broadcast', { method: 'POST', body: { sectionId, template } }),
  /** people per language + credits, before sending */
  estimateTemplate: async (sectionId, template) => apiCall('/sms/estimate', { method: 'POST', body: { sectionId, template } }),
  sendToParent: async (studentId, phone, message) => apiCall('/sms/send-to-parent', { method: 'POST', body: { studentId, phone, message } }),
  getMyHistory: async () => apiCall('/sms/history'),
  getParentContacts: async () => apiCall('/sms/parent-contacts'),
  /** ready-made class messages + the school's own SMS templates */
  getTemplates: async () => apiCall('/sms/templates'),
};

export default smsService;
