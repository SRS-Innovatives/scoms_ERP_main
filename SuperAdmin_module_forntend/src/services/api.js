// Live REST API Service Wrapper for SCOMS Super Admin Portal
// Connects to Super Admin Backend (Port 5001)

import { renewAccessToken } from '../../../shared/components/sessionKeeper';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5001';

export const apiCall = async (endpoint, options = {}) => {
  const token = localStorage.getItem('scoms_superadmin_token');
  const headers = {
    'Content-Type': 'application/json',
    ...(token && { Authorization: `Bearer ${token}` }),
    ...options.headers,
  };

  try {
    const res = await fetch(`${BASE_URL}${endpoint}`, {
      method: options.method || 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      // the short-lived login token expired: renew it quietly and repeat the request once
      // (shared/components/sessionKeeper.js) — only when that fails is the person signed out
      if (res.status === 401 && !options._renewed && !String(endpoint).includes('/auth/')) {
        const fresh = await renewAccessToken({ baseUrl: BASE_URL, prefix: '/api/v1/super-admin', tokenKey: 'scoms_superadmin_token' });
        if (fresh) return apiCall(endpoint, { ...options, _renewed: true });
      }
      if (res.status === 401) {
        localStorage.removeItem('scoms_superadmin_user');
        localStorage.removeItem('scoms_superadmin_token');
        window.location.href = '/super-admin/login';
      }
      throw new Error(errorData.message || `API Error: ${res.status}`);
    }

    const result = await res.json();
    // meta: paging info ({ page, limit, total, totalPages }) or { truncated, limit }
    // message: the server's own words for the screen's notice
    return { status: res.status, data: result.data || result, meta: result.meta, message: result.message };
  } catch (err) {
    console.error(`[SCOMS API] Backend connection to ${BASE_URL}${endpoint} failed:`, err);
    throw err;
  }
};

export default apiCall;
