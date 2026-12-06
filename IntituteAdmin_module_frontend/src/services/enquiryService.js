// Front Office / Admission Enquiry Service — /api/v1/admin/enquiries/*
import apiCall from './api';

const getAll = (params = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiCall(`/enquiries${query ? `?${query}` : ''}`);
};
const create = (payload) => apiCall('/enquiries', { method: 'POST', body: payload });
const update = (id, payload) => apiCall(`/enquiries/${id}`, { method: 'PATCH', body: payload });
const remove = (id) => apiCall(`/enquiries/${id}`, { method: 'DELETE' });
// Enquiry → admission application (needs the Pre-Admission module): /api/v1/admin/admissions/enquiries/:id/*
const convert = (id) => apiCall(`/admissions/enquiries/${id}/convert`, { method: 'POST' });
const duplicates = (id) => apiCall(`/admissions/enquiries/${id}/duplicates`);

export const enquiryService = { getAll, create, update, remove, convert, duplicates };
export default enquiryService;
