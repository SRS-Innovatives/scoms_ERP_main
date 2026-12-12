// Live REST API Service Wrapper for SCOMS Institute Admin Portal
// Connects to Institute Admin Backend (Port 5002)
// NOTE: the backend mounts all tenant routes under /api/v1/admin (see
// IntituteAdmin_Backend/src/app.js) — this prefix must match that mount exactly.

import { renewAccessToken } from '../../../shared/components/sessionKeeper';
import { shareInFlight } from '../../../shared/components/shareInFlight';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5002';
const API_PREFIX = '/api/v1/admin';

const request = async (endpoint, options = {}) => {
  const token = localStorage.getItem('scoms_admin_token');
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  const headers = {
    // Let the browser set the multipart boundary itself for FormData bodies
    ...(!isFormData && { 'Content-Type': 'application/json' }),
    ...(token && { Authorization: `Bearer ${token}` }),
    ...options.headers,
  };

  try {
    const res = await fetch(`${BASE_URL}${API_PREFIX}${endpoint}`, {
      method: options.method || 'GET',
      headers,
      body: options.body ? (isFormData ? options.body : JSON.stringify(options.body)) : undefined,
    });

    // the short-lived login token expired: renew it quietly and repeat the request once
    // (shared/components/sessionKeeper.js) — only when that fails is the person signed out
    if (res.status === 401 && !options._renewed && !String(endpoint).includes('/auth/')) {
      const fresh = await renewAccessToken({ baseUrl: BASE_URL, prefix: API_PREFIX, tokenKey: 'scoms_admin_token' });
      if (fresh) return apiCall(endpoint, { ...options, _renewed: true });
    }
    if (res.status === 401) {
      localStorage.removeItem('scoms_admin_token');
      window.location.href = '/admin/login';
      throw new Error('Session expired. Please log in again.');
    }

    // Binary responses (e.g. generated Excel templates) — return the raw blob, not parsed JSON
    if (options.responseType === 'blob') {
      if (!res.ok) {
        // the server explains why in JSON (e.g. "No marks have been entered for this class yet")
        const why = await res.json().then((j) => j?.message).catch(() => null);
        throw new Error(why || `Download failed with status ${res.status}`);
      }
      return { status: res.status, blob: await res.blob() };
    }

    const result = await res.json();
    // Platform Maintenance Mode (Super Admin) — show the full-screen notice (components/common/MaintenanceOverlay)
    if (res.status === 503 && result?.code === 'MAINTENANCE_MODE') window.dispatchEvent(new CustomEvent('scoms:maintenance', { detail: result.message }));

    if (res.ok) {
      // meta: { page, limit, total, totalPages } when called with ?page=, or
      // { truncated, limit } when a history list hit the server's row ceiling
      // message: the server's own words ("Moved", "A new temporary password was sent to …") for the screen's notice
      return { status: res.status, data: result.data ?? result, meta: result.meta, message: result.message };
    }
    const apiError = new Error(result.message || 'API Error');
    apiError.errors = result.errors;
    apiError.code = result.code;
    apiError.status = res.status;
    throw apiError;
  } catch (err) {
    console.error(`[SCOMS API Error] ${endpoint}:`, err.message);
    throw err;
  }
};

// identical reads made at the same moment share one call (shared/components/shareInFlight.js)
export const apiCall = shareInFlight(request, () => localStorage.getItem('scoms_admin_token') || '');

export default apiCall;
