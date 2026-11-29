import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

export interface LatLng { lat: number; lng: number }

/** GET /transport/live — the child's own bus: route stops, their stop, and the running trip (if any). */
export interface LiveBus {
  enrolled: boolean;
  route?: { id: string; name: string; stops: (LatLng & { id: string; name: string; seq: number; morningTime: string | null; eveningTime: string | null })[] };
  stop?: (LatLng & { id: string; name: string }) | null;
  vehicle?: { number: string; driverName?: string | null; driverPhone?: string | null } | null;
  campus?: LatLng | null;
  trip?: {
    session: 'MORNING' | 'EVENING';
    signal: 'LIVE' | 'SIGNAL_LOST' | 'WAITING';
    lat: number | null;
    lng: number | null;
    speedKmh: number | null;
    lastAt: string | null;
    startedAt: string;
  } | null;
  trail?: LatLng[];
  eta?: { minutes: number; distanceKm: number } | null;
}

export async function fetchLiveBus(): Promise<LiveBus> {
  const { data } = await apiClient.get<ApiEnvelope<LiveBus>>('/transport/live');
  return data.data;
}
