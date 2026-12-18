// Bulk SMS & Email Broadcast Service — /api/v1/admin/broadcast/*
import apiCall from './api';

const broadcastSms = (payload) => apiCall('/broadcast/sms', { method: 'POST', body: payload });
// a ready-made template in each family's language → people per language + credits, before sending
const estimateSms = (payload) => apiCall('/broadcast/sms/estimate', { method: 'POST', body: payload });
const q = (params) => { const s = new URLSearchParams(params || {}).toString(); return s ? `?${s}` : ''; };
// params { page, limit, status, q, from, to } → the server pages the full history
const getSmsLogs = (params) => apiCall(`/broadcast/sms/logs${q(params)}`);
const broadcastEmail = (payload) => apiCall('/broadcast/email', { method: 'POST', body: payload });
const getEmailLogs = (params) => apiCall(`/broadcast/email/logs${q(params)}`);
const broadcastWhatsapp = (payload) => apiCall('/broadcast/whatsapp', { method: 'POST', body: payload });
const getWhatsappLogs = (params) => apiCall(`/broadcast/whatsapp/logs${q(params)}`);

export const broadcastService = { broadcastSms, estimateSms, getSmsLogs, broadcastEmail, getEmailLogs, broadcastWhatsapp, getWhatsappLogs };
export default broadcastService;
