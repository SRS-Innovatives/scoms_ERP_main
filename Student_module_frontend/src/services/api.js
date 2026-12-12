// Live REST API Service Wrapper for SCOMS Student Portal
// Connects to Student Backend (Port 5004)
// NOTE: the backend mounts all routes under /api/v1/student (see Student_Backend/src/app.js)
// — this prefix must match that mount exactly.

import { renewAccessToken } from '../../../shared/components/sessionKeeper';
import { shareInFlight } from '../../../shared/components/shareInFlight';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5004';
const API_PREFIX = '/api/v1/student';

const request = async (endpoint, options = {}) => {
  const token = localStorage.getItem('scoms_student_token');
  // A Parent has no studentId of their own — this tells the backend's resolveActiveChild
  // middleware which real, verified child to scope the request to. A Student never sets
  // this (their own studentId already comes from their own JWT), so it's a no-op for them.
  const activeChildId = localStorage.getItem('scoms_active_child_id');
  const headers = {
    'Content-Type': 'application/json',
    ...(token && { Authorization: `Bearer ${token}` }),
    ...(activeChildId && { 'X-Active-Student-Id': activeChildId }),
    ...options.headers,
  };

  try {
    const res = await fetch(`${BASE_URL}${API_PREFIX}${endpoint}`, {
      method: options.method || 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });

    // the short-lived login token expired: renew it quietly and repeat the request once
    // (shared/components/sessionKeeper.js) — only when that fails is the person signed out
    if (res.status === 401 && !options._renewed && !String(endpoint).includes('/auth/')) {
      const fresh = await renewAccessToken({ baseUrl: BASE_URL, prefix: API_PREFIX, tokenKey: 'scoms_student_token' });
      if (fresh) return apiCall(endpoint, { ...options, _renewed: true });
    }
    if (res.status === 401) {
      // Token missing/expired/invalid — clear it and send the user back to login instead
      // of letting every widget on the page fail silently with its own error toast.
      localStorage.removeItem('scoms_student_token');
      localStorage.removeItem('scoms_student_user');
      if (!window.location.pathname.includes('/login')) {
        window.location.href = '/student/login';
      }
      throw new Error('Session expired. Please log in again.');
    }

    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorData.message || `API Error: ${res.status}`);
    }

    const result = await res.json();
    // Platform Maintenance Mode (Super Admin) — show the full-screen notice (components/common/MaintenanceOverlay)
    if (res.status === 503 && result?.code === 'MAINTENANCE_MODE') window.dispatchEvent(new CustomEvent('scoms:maintenance', { detail: result.message }));
    return { status: res.status, data: result.data || result };
  } catch (err) {
    console.error(`[SCOMS API] Backend connection to ${BASE_URL}${API_PREFIX}${endpoint} failed:`, err);
    throw err;
  }
};

// identical reads made at the same moment share one call (shared/components/shareInFlight.js)
export const apiCall = shareInFlight(request, () => `${localStorage.getItem('scoms_student_token') || ''}|${localStorage.getItem('scoms_active_child_id') || ''}`);

export default apiCall;
