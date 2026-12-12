// Announcement Service — /api/v1/student/announcements
import apiCall from './api';

// The top bar (the bell's list) and the dashboard both show announcements and load a moment
// apart (the dashboard's code arrives separately), so the second one reuses the first answer
// for up to 30 seconds instead of asking again. Per signed-in user and chosen child; the
// Announcements page itself always asks fresh.
const REUSE_MS = 30 * 1000;
let recent = null; // { key, at, promise }
const whoFor = () => `${localStorage.getItem('scoms_student_token') || ''}|${localStorage.getItem('scoms_active_child_id') || ''}`;

export const announcementService = {
  getAll: async ({ fresh = false } = {}) => {
    const key = whoFor();
    if (!fresh && recent && recent.key === key && Date.now() - recent.at < REUSE_MS) {
      const res = await recent.promise;
      return { ...res, data: Array.isArray(res.data) ? res.data.map((a) => ({ ...a })) : res.data };
    }
    const promise = apiCall('/announcements');
    recent = { key, at: Date.now(), promise };
    promise.catch(() => { if (recent?.promise === promise) recent = null; });
    return promise;
  },
};

export default announcementService;
