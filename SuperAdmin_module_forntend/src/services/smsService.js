import { apiCall } from './api';

export const smsService = {
  getSmsStats: async () => {
    return apiCall('/api/v1/super-admin/sms-stats');
  },
  getWalletOverview: async () => {
    return apiCall('/api/v1/super-admin/sms/wallet');
  },
  purchaseCredits: async (data) => {
    return apiCall('/api/v1/super-admin/sms/purchase', { method: 'POST', body: data });
  },
  allocateCredits: async (data) => {
    return apiCall('/api/v1/super-admin/sms/allocate', { method: 'POST', body: data });
  },
  // SMS Gateway — which gateway sends every SMS, and its keys (shown masked only)
  getGateway: async () => apiCall('/api/v1/super-admin/sms/gateway'),
  saveGateway: async (data) => apiCall('/api/v1/super-admin/sms/gateway', { method: 'PUT', body: data }),
  testGateway: async (phone) => apiCall('/api/v1/super-admin/sms/gateway/test', { method: 'POST', body: { phone } }),
};

export default smsService;
