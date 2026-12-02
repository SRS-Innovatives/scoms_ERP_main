/**
 * Offline attendance — classrooms often have no network.
 *
 *   Waiting list   every attendance the teacher submits goes here first (on the phone, per account) with
 *                  its own id (clientRef) and the time it was taken; it is sent at once when there is
 *                  internet, otherwise automatically as soon as the network is back (see
 *                  useOfflineAttendanceSync). The server never makes two copies of one clientRef.
 *   Saved lists    the teacher's classes and each class's students are kept on the phone whenever the app
 *                  is online, so marking works with no network.
 *
 * Results of a send: SENT (with any students skipped because they left the class), CONFLICT (someone
 * already took that class/period — nothing is overwritten) or FAILED (e.g. the date is locked). Nothing is
 * dropped silently: SENT items are shown for a day, CONFLICT / FAILED until the teacher dismisses them.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AbsenceAlerts, ClassAssignment, MarkAttendancePayload, RosterStudent } from '../services/attendanceService';

export type QueueState = 'WAITING' | 'SENT' | 'CONFLICT' | 'FAILED';

export interface QueuedAttendance {
  clientRef: string;
  payload: MarkAttendancePayload;
  classTitle: string;
  subjectName: string;
  takenAt: string;
  counts: { present: number; absent: number; onDuty: number };
  state: QueueState;
  attempts: number;
  message?: string;
  sentAt?: string;
  skipped?: string[];
  absenceAlerts?: AbsenceAlerts;
  absenceAlertsAt?: string | null;
}

/** What the server answered for one send (the API call is passed in, so this file has no network code). */
export type Sender = (payload: MarkAttendancePayload & { clientRef: string; takenAt: string }) => Promise<{ skipped?: { name: string }[]; absenceAlerts?: AbsenceAlerts; absenceAlertsAt?: string | null }>;

const QUEUE_KEY = (userId: string) => `scoms.staff.attendanceQueue.${userId}`;
const CACHE_KEY = (userId: string) => `scoms.staff.attendanceCache.${userId}`;
const SENT_KEEP_MS = 24 * 60 * 60 * 1000;
export const OLD_WAITING_MS = 2 * 24 * 60 * 60 * 1000;

/** No answer from the server at all (no network, timeout) or a server error — try again later. */
export const isRetryable = (err: any) => !err?.response || err.response.status >= 500 || err.response.status === 408 || err.response.status === 429 || err.response.status === 401;

export const newClientRef = () => `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 6)}`;

// ------------------------------------------------------------------ waiting list
const listeners = new Set<() => void>();
export const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const emit = () => listeners.forEach((fn) => fn());

export async function loadQueue(userId: string): Promise<QueuedAttendance[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY(userId));
    const list: QueuedAttendance[] = raw ? JSON.parse(raw) : [];
    const now = Date.now();
    // sent ones are shown for a day, then forgotten
    return list.filter((q) => q.state !== 'SENT' || (q.sentAt && now - new Date(q.sentAt).getTime() < SENT_KEEP_MS));
  } catch {
    return [];
  }
}

async function saveQueue(userId: string, list: QueuedAttendance[]) {
  await AsyncStorage.setItem(QUEUE_KEY(userId), JSON.stringify(list));
  emit();
}

export async function enqueue(userId: string, item: Omit<QueuedAttendance, 'state' | 'attempts'>) {
  const list = await loadQueue(userId);
  list.push({ ...item, state: 'WAITING', attempts: 0 });
  await saveQueue(userId, list);
}

export async function removeItem(userId: string, clientRef: string) {
  await saveQueue(userId, (await loadQueue(userId)).filter((q) => q.clientRef !== clientRef));
}

export const waitingCount = (list: QueuedAttendance[]) => list.filter((q) => q.state === 'WAITING').length;
export const oldestWaiting = (list: QueuedAttendance[]) => list.filter((q) => q.state === 'WAITING').reduce<string | null>((o, q) => (!o || q.takenAt < o ? q.takenAt : o), null);

const running = new Map<string, Promise<QueuedAttendance[]>>();

/**
 * Send what is waiting, oldest first. Stops at the first "no network" so the order is kept; one send at a
 * time per account (a second call joins the running one).
 */
export function flush(userId: string, send: Sender): Promise<QueuedAttendance[]> {
  const busy = running.get(userId);
  if (busy) return busy;
  const job = (async () => {
    const list = await loadQueue(userId);
    const waiting = list.filter((q) => q.state === 'WAITING').sort((a, b) => a.takenAt.localeCompare(b.takenAt));
    for (const item of waiting) {
      try {
         
        const r = await send({ ...item.payload, clientRef: item.clientRef, takenAt: item.takenAt });
        item.state = 'SENT';
        item.sentAt = new Date().toISOString();
        item.skipped = (r.skipped || []).map((s) => s.name);
        item.absenceAlerts = r.absenceAlerts;
        item.absenceAlertsAt = r.absenceAlertsAt ?? null;
        item.message = undefined;
      } catch (err: any) {
        item.attempts += 1;
        if (isRetryable(err)) {
          item.message = err?.response ? 'Server busy — will try again' : 'No internet — will send automatically';
           
          await saveQueue(userId, list);
          break;
        }
        item.state = err.response.status === 409 ? 'CONFLICT' : 'FAILED';
        item.message = err.response.data?.message || 'The server did not accept this attendance';
      }
       
      await saveQueue(userId, list);
    }
    return list;
  })().finally(() => running.delete(userId));
  running.set(userId, job);
  return job;
}

// ------------------------------------------------------------------ saved class lists
interface Cache {
  classes?: { at: string; list: ClassAssignment[] };
  rosters?: Record<string, { at: string; students: RosterStudent[] }>;
}
const rosterKey = (sectionId: string, subjectId: string) => `${sectionId}|${subjectId}`;

async function loadCache(userId: string): Promise<Cache> {
  try { const raw = await AsyncStorage.getItem(CACHE_KEY(userId)); return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}
async function saveCache(userId: string, c: Cache) {
  try { await AsyncStorage.setItem(CACHE_KEY(userId), JSON.stringify(c)); } catch { /* storage full: offline lists are a convenience */ }
}

export async function saveClasses(userId: string, list: ClassAssignment[]) {
  const c = await loadCache(userId);
  // forget rosters of classes no longer taught
  const keep = new Set(list.map((x) => rosterKey(x.sectionId, x.subjectId)));
  const rosters = Object.fromEntries(Object.entries(c.rosters || {}).filter(([k]) => keep.has(k)));
  await saveCache(userId, { classes: { at: new Date().toISOString(), list }, rosters });
}
export async function savedClasses(userId: string) { return (await loadCache(userId)).classes || null; }

export async function saveRoster(userId: string, sectionId: string, subjectId: string, students: RosterStudent[]) {
  const c = await loadCache(userId);
  c.rosters = { ...(c.rosters || {}), [rosterKey(sectionId, subjectId)]: { at: new Date().toISOString(), students } };
  await saveCache(userId, c);
}
export async function savedRoster(userId: string, sectionId: string, subjectId: string) {
  return (await loadCache(userId)).rosters?.[rosterKey(sectionId, subjectId)] || null;
}

/** Sign-out: student names are not left on a shared phone. The waiting list stays (only ids + marks) and is
 * sent when the same teacher signs in again. */
export async function clearSavedLists(userId: string) {
  try { await AsyncStorage.removeItem(CACHE_KEY(userId)); } catch { /* nothing to clear */ }
}
