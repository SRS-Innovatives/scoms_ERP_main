import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { apiClient, getFreshAccessToken } from '../../../services/api/client';
import { API_BASE_URL } from '../../../constants/config';
import { ApiEnvelope } from '../../../types/api';

export type TripSession = 'MORNING' | 'EVENING';

export interface RouteStop {
  id: string;
  name: string;
  seq: number;
  morningTime: string | null;
  eveningTime: string | null;
}

export interface DriverVehicle {
  id: string;
  vehicleNumber: string;
  vehicleType: string | null;
  routes: { id: string; routeName: string; startPoint: string | null; endPoint: string | null; stops: RouteStop[] }[];
}

export interface BusTrip {
  id: string;
  vehicleId: string;
  routeId: string | null;
  session: TripSession;
  status: 'RUNNING' | 'ENDED';
  startedAt: string;
  lastAt: string | null;
  distanceM: number;
}

export interface DriverToday {
  isDriver: boolean;
  vehicles: DriverVehicle[];
  runningTrip: BusTrip | null;
  suggestedSession: TripSession;
  trackEverySec: number;
  campusSet: boolean;
}

export async function fetchDriverToday(): Promise<DriverToday> {
  const { data } = await apiClient.get<ApiEnvelope<DriverToday>>('/driver/today');
  return data.data;
}

export async function startTripRequest(body: { vehicleId: string; routeId?: string; session: TripSession }) {
  const { data } = await apiClient.post<ApiEnvelope<{ trip: BusTrip; trackEverySec: number }>>('/driver/trips', body);
  return { ...data.data, message: (data as { message?: string }).message };
}

export async function endTripRequest(tripId: string) {
  const { data } = await apiClient.post<ApiEnvelope<{ status: string; endReason: string }>>(`/driver/trips/${tripId}/end`);
  return data.data;
}

// ---- the phone side: native foreground service (android/.../bustracker/BusTrackerService.kt)

export interface TrackerStatus {
  running: boolean;
  tripId: string | null;
  status: 'IDLE' | 'RUNNING' | 'ENDED' | 'ERROR';
  endReason: string | null;
  lastFixAt: number;
  lastSentAt: number;
  lastError: string | null; // GPS_OFF | OFFLINE | LOGIN_EXPIRED | SERVER_BUSY | NO_PERMISSION | a server message
  queued: number;
}

const Native: {
  start(o: { tripId: string; baseUrl: string; token: string; everySec: number; title: string }): Promise<boolean>;
  stop(): Promise<boolean>;
  setToken(token: string): Promise<boolean>;
  getStatus(): Promise<TrackerStatus>;
} | undefined = NativeModules.BusTracker;

export const trackerAvailable = Platform.OS === 'android' && !!Native;

const IDLE: TrackerStatus = { running: false, tripId: null, status: 'IDLE', endReason: null, lastFixAt: 0, lastSentAt: 0, lastError: null, queued: 0 };

/**
 * Location (precise) is required; notifications are asked for so the driver sees the
 * "sharing location" notice on Android 13+ (sharing still works if they say no).
 */
export async function askPermissions(): Promise<'ok' | 'denied' | 'blocked'> {
  if (Platform.OS !== 'android') return 'denied';
  const fine = PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION;
  const res = await PermissionsAndroid.requestMultiple([fine, PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION]);
  if (Number(Platform.Version) >= 33) {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => null);
  }
  if (res[fine] === PermissionsAndroid.RESULTS.GRANTED) return 'ok';
  return res[fine] === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied';
}

export async function startSharing(tripId: string, everySec: number, title: string) {
  if (!Native) throw new Error('Location sharing works in the Android app only.');
  const token = await getFreshAccessToken();
  if (!token) throw new Error('Please sign in again.');
  await Native.start({ tripId, baseUrl: API_BASE_URL, token, everySec, title });
}

export const stopSharing = async () => { if (Native) await Native.stop().catch(() => false); };

export const trackerStatus = async (): Promise<TrackerStatus> => (Native ? Native.getStatus() : IDLE);

/** The service said the login expired: hand it a fresh token. */
export async function renewTrackerToken() {
  if (!Native) return;
  const token = await getFreshAccessToken();
  if (token) await Native.setToken(token);
}
