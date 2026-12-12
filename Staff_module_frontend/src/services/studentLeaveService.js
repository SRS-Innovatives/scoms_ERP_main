// Student Leave Approval Service — /api/v1/staff/student-leave
import apiCall from './api';

// The top bar's pending-leave badge and the dashboard both need this list and load a moment
// apart (the dashboard's code arrives separately), so the second one reuses the first answer
// for up to 30 seconds instead of asking again. Any decision clears it at once, and the
// approvals and report pages always ask fresh.
const REUSE_MS = 30 * 1000;
let recent = null; // { key, at, promise }
const whoFor = () => localStorage.getItem('scoms_staff_token') || '';

export const studentLeaveService = {
  getStudentLeaves: async ({ fresh = false } = {}) => {
    const key = whoFor();
    if (!fresh && recent && recent.key === key && Date.now() - recent.at < REUSE_MS) {
      const res = await recent.promise;
      return { ...res, data: Array.isArray(res.data) ? res.data.map((l) => ({ ...l })) : res.data };
    }
    const promise = apiCall('/student-leave');
    recent = { key, at: Date.now(), promise };
    promise.catch(() => { if (recent?.promise === promise) recent = null; });
    return promise;
  },
  /** a decision made elsewhere (My Approvals) changed the list */
  forget: () => { recent = null; },
  updateStatus: async (id, status) => {
    recent = null; // a decision changes the list — never show the old one
    return apiCall(`/student-leave/${id}`, { method: 'PATCH', body: { status } });
  },
};

export default studentLeaveService;
