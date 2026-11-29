import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

/** GET /events?window=recent — the last 120 days onward, with how many students registered. */
export interface CampusEvent {
  id: string;
  title: string;
  description: string | null;
  eventDate: string;
  venue: string | null;
  _count: { registrations: number };
}

export async function fetchEvents(): Promise<CampusEvent[]> {
  const { data } = await apiClient.get<ApiEnvelope<CampusEvent[]>>('/events', { params: { window: 'recent' } });
  return data.data ?? [];
}

export interface EventRegistration {
  id: string;
  attended: boolean;
  attendedAt: string | null;
  registeredAt: string;
  student: { firstName: string; lastName: string; rollNumber: string; section: { name: string } | null };
}

export interface EventRegistrations {
  event: Omit<CampusEvent, '_count'>;
  registrations: EventRegistration[];
}

export async function fetchEventRegistrations(eventId: string): Promise<EventRegistrations> {
  const { data } = await apiClient.get<ApiEnvelope<EventRegistrations>>(`/events/${eventId}/registrations`);
  return data.data;
}

/** POST /events/:id/attendance — only the students whose mark changed need to be sent. */
export async function markEventAttendance(eventId: string, records: { registrationId: string; attended: boolean }[]): Promise<void> {
  await apiClient.post(`/events/${eventId}/attendance`, { records });
}

/** GET /clubs */
export interface Club {
  id: string;
  name: string;
  description: string | null;
  inchargeName: string | null;
  _count: { members: number };
}

export async function fetchClubs(): Promise<Club[]> {
  const { data } = await apiClient.get<ApiEnvelope<Club[]>>('/clubs');
  return data.data ?? [];
}
