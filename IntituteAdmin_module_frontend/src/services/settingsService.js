// Settings Service — /api/v1/admin/settings/*
import apiCall from './api';

// params: { module, page, limit } — with page, the result carries meta.total for paging
const getAuditLogs = (params = {}) => {
  const q = new URLSearchParams(typeof params === 'string' ? { module: params } : Object.fromEntries(Object.entries(params).filter(([, v]) => v))).toString();
  return apiCall(`/settings/audit-logs${q ? `?${q}` : ''}`);
};
const getUserRoles = () => apiCall('/settings/roles');
const getPermissionMatrix = () => apiCall('/settings/permissions');
const getSettings = () => apiCall('/settings');
const updateSettings = (payload) => apiCall('/settings', { method: 'PATCH', body: payload });
const requestBackup = () => apiCall('/settings/backup', { method: 'POST' });

export const settingsService = { getAuditLogs, getUserRoles, getPermissionMatrix, getSettings, updateSettings, requestBackup };
export default settingsService;
