import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { useAuth } from '../../../store/AuthContext';
import { markAttendance } from '../services/attendanceService';
import { QueuedAttendance, Sender, flush, loadQueue, oldestWaiting, removeItem, subscribe, waitingCount } from './offlineAttendance';

export const sendToServer: Sender = (payload) => markAttendance(payload);

/** The signed-in teacher's waiting list, kept up to date. */
export function useOfflineAttendanceQueue() {
  const { user } = useAuth();
  const userId = user?.id;
  const [list, setList] = useState<QueuedAttendance[]>([]);
  useEffect(() => {
    if (!userId) return undefined;
    let alive = true;
    const load = () => { loadQueue(userId).then((l) => { if (alive) setList(l); }); };
    load();
    const off = subscribe(load);
    return () => { alive = false; off(); };
  }, [userId]);
  const sendNow = useCallback(() => (userId ? flush(userId, sendToServer) : Promise.resolve([])), [userId]);
  const remove = useCallback((clientRef: string) => (userId ? removeItem(userId, clientRef) : Promise.resolve()), [userId]);
  return { list, waiting: waitingCount(list), oldest: oldestWaiting(list), sendNow, remove };
}

/**
 * Mount once while signed in (MainTabNavigator): sends the waiting attendance when the network comes back,
 * when the app returns to the foreground, and every minute while something is waiting.
 */
export function useOfflineAttendanceSync() {
  const { user } = useAuth();
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return undefined;
    const go = () => { flush(userId, sendToServer).catch(() => {}); };
    go();
    const offNet = NetInfo.addEventListener((s) => { if (s.isConnected && s.isInternetReachable !== false) go(); });
    const offApp = AppState.addEventListener('change', (st) => { if (st === 'active') go(); });
    const timer = setInterval(() => { loadQueue(userId).then((l) => { if (waitingCount(l)) go(); }); }, 60_000);
    return () => { offNet(); offApp.remove(); clearInterval(timer); };
  }, [userId]);
}
