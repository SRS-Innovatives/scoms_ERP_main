/**
 * Offline attendance on the phone (src/modules/attendance/offline/offlineAttendance.ts): the waiting list,
 * sending it in order, what happens with no network / "already taken" / a refused date, two sends at
 * once, and what sign-out clears. AsyncStorage is the in-memory mock from jest.setup.js.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  QueuedAttendance, Sender, clearSavedLists, enqueue, flush, loadQueue, newClientRef, oldestWaiting,
  saveClasses, saveRoster, savedClasses, savedRoster, waitingCount,
} from '../src/modules/attendance/offline/offlineAttendance';

const U = 'user-1';
const item = (n: number, minutesAgo: number): Omit<QueuedAttendance, 'state' | 'attempts'> => ({
  clientRef: `ref-${n}-abcdefgh`,
  payload: { sectionId: 's1', subjectId: 'sub1', date: '2026-11-28', records: [{ studentId: 'a', status: 'PRESENT' }] },
  classTitle: `Class ${n}`,
  subjectName: 'Maths',
  takenAt: new Date(Date.now() - minutesAgo * 60000).toISOString(),
  counts: { present: 1, absent: 0, onDuty: 0 },
});
const httpError = (status: number, message: string) => Object.assign(new Error(message), { response: { status, data: { message } } });
const noNetwork = () => Object.assign(new Error('Network Error'), { response: undefined });

beforeEach(async () => { await AsyncStorage.clear(); });

test('client ids are unique and accepted by the server rule', () => {
  const a = newClientRef(); const b = newClientRef();
  expect(a).not.toBe(b);
  expect(a).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
});

test('sent oldest first; each one carries its id and the time it was taken', async () => {
  await enqueue(U, item(2, 5));
  await enqueue(U, item(1, 30));
  const seen: string[] = [];
  const send: Sender = async (p) => { seen.push(`${p.clientRef}@${p.takenAt ? 'time' : 'none'}`); return { skipped: [], absenceAlerts: 'SENT' }; };
  const list = await flush(U, send);
  expect(seen).toEqual(['ref-1-abcdefgh@time', 'ref-2-abcdefgh@time']);
  expect(list.every((q) => q.state === 'SENT' && q.sentAt)).toBe(true);
  expect(waitingCount(await loadQueue(U))).toBe(0);
});

test('no network: it stays waiting, the rest is not tried (order kept), and it goes later', async () => {
  await enqueue(U, item(1, 30));
  await enqueue(U, item(2, 5));
  const send = jest.fn<ReturnType<Sender>, Parameters<Sender>>().mockRejectedValue(noNetwork());
  await flush(U, send);
  expect(send).toHaveBeenCalledTimes(1);
  let list = await loadQueue(U);
  expect(waitingCount(list)).toBe(2);
  expect(list[0].message).toMatch(/No internet/);
  expect(oldestWaiting(list)).toBe(list[0].takenAt);
  send.mockResolvedValue({ skipped: [{ name: 'Chitra' } as any] });
  list = await flush(U, send);
  expect(waitingCount(list)).toBe(0);
  expect(list.find((q) => q.clientRef === 'ref-1-abcdefgh')?.skipped).toEqual(['Chitra']);
});

test('server busy (500) or login expired (401): try again later, not a failure', async () => {
  await enqueue(U, item(1, 3));
  await flush(U, async () => { throw httpError(500, 'boom'); });
  await flush(U, async () => { throw httpError(401, 'expired'); });
  const [q] = await loadQueue(U);
  expect(q.state).toBe('WAITING');
  expect(q.attempts).toBe(2);
});

test('already taken (409) and refused (e.g. locked date): kept with the reason, the rest still goes', async () => {
  await enqueue(U, item(1, 30));
  await enqueue(U, item(2, 20));
  await enqueue(U, item(3, 10));
  const send: Sender = async (p) => {
    if (p.clientRef.startsWith('ref-1')) throw httpError(409, 'Attendance has already been recorded … by Mrs Rao');
    if (p.clientRef.startsWith('ref-2')) throw httpError(422, 'Attendance older than 3 day(s) is locked');
    return {};
  };
  const list = await flush(U, send);
  const by = (n: number) => list.find((q) => q.clientRef.startsWith(`ref-${n}`))!;
  expect(by(1).state).toBe('CONFLICT');
  expect(by(1).message).toMatch(/Mrs Rao/);
  expect(by(2).state).toBe('FAILED');
  expect(by(2).message).toMatch(/locked/);
  expect(by(3).state).toBe('SENT');
});

test('two sends at the same time (network back + app opened): each attendance is sent once', async () => {
  await enqueue(U, item(1, 3));
  let calls = 0;
  const send: Sender = async () => { calls += 1; await new Promise<void>((r) => { setTimeout(r, 20); }); return {}; };
  await Promise.all([flush(U, send), flush(U, send), flush(U, send)]);
  expect(calls).toBe(1);
});

test('sent ones are shown for a day, then forgotten; each account has its own list', async () => {
  const old: QueuedAttendance = { ...item(1, 3000), state: 'SENT', attempts: 1, sentAt: new Date(Date.now() - 25 * 3600000).toISOString() };
  const fresh: QueuedAttendance = { ...item(2, 10), state: 'SENT', attempts: 1, sentAt: new Date().toISOString() };
  await AsyncStorage.setItem(`scoms.staff.attendanceQueue.${U}`, JSON.stringify([old, fresh]));
  expect((await loadQueue(U)).map((q) => q.clientRef)).toEqual(['ref-2-abcdefgh']);
  expect(await loadQueue('someone-else')).toEqual([]);
});

test('saved class lists: kept for offline marking, dropped for classes no longer taught, cleared at sign-out (waiting list stays)', async () => {
  const cls = (sectionId: string) => ({ id: sectionId, subjectId: 'sub1', sectionId, subject: { id: 'sub1', name: 'Maths', code: 'M' }, section: { id: sectionId, name: 'A', semester: { name: 'S1', course: { name: 'Class 5' } }, _count: { students: 1 } } });
  await saveClasses(U, [cls('s1'), cls('s2')]);
  await saveRoster(U, 's1', 'sub1', [{ id: 'a', firstName: 'Anu', lastName: 'K', rollNumber: '1', admissionNumber: 'X1', status: 'ACTIVE', attendancePercent: 90 }]);
  await saveRoster(U, 's2', 'sub1', []);
  expect((await savedRoster(U, 's1', 'sub1'))?.students[0].firstName).toBe('Anu');
  await saveClasses(U, [cls('s1')]); // s2 no longer taught
  expect(await savedRoster(U, 's2', 'sub1')).toBeNull();
  expect((await savedClasses(U))?.list).toHaveLength(1);
  await enqueue(U, item(1, 3));
  await clearSavedLists(U);
  expect(await savedClasses(U)).toBeNull();
  expect(waitingCount(await loadQueue(U))).toBe(1);
});
