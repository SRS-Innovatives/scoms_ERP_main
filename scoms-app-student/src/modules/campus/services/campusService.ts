import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

/** GET /library — the student's loans, newest first (current and returned). */
export interface BookLoan {
  id: string;
  issuedAt: string;
  dueDate: string;
  returnedAt: string | null;
  fineAmount: number;
  finePaid: boolean;
  status: 'ISSUED' | 'RETURNED' | string;
  book: { title: string; author: string } | null;
}

export async function fetchLibrary(): Promise<BookLoan[]> {
  const { data } = await apiClient.get<ApiEnvelope<BookLoan[]>>('/library');
  return data.data ?? [];
}

/** POST /library/renew — extends the due date; overdue books must go back to the desk. */
export async function renewLoan(issueId: string): Promise<string> {
  const { data } = await apiClient.post<ApiEnvelope<unknown>>('/library/renew', { issueId });
  return data.message;
}

/** GET /hostel — null when no bed is allocated. */
export interface HostelBedInfo {
  id: string;
  roomNumber: string;
  bedNumber: string;
  monthlyFee: number;
  hostel: { id: string; name: string; type: string; warden: string | null; messType: string | null } | null;
}

export async function fetchHostel(): Promise<HostelBedInfo | null> {
  const { data } = await apiClient.get<ApiEnvelope<HostelBedInfo | null>>('/hostel');
  return data.data ?? null;
}

/** GET /events */
export interface CampusEvent {
  id: string;
  title: string;
  description: string | null;
  eventDate: string;
  venue: string | null;
  isRegistered: boolean;
}

export async function fetchEvents(): Promise<CampusEvent[]> {
  const { data } = await apiClient.get<ApiEnvelope<CampusEvent[]>>('/events');
  return data.data ?? [];
}

export async function registerForEvent(eventId: string): Promise<string> {
  const { data } = await apiClient.post<ApiEnvelope<unknown>>('/events/register', { eventId });
  return data.message;
}

/** GET /clubs */
export interface Club {
  id: string;
  name: string;
  description: string | null;
  inchargeName: string | null;
  isMember: boolean;
  _count: { members: number };
}

export async function fetchClubs(): Promise<Club[]> {
  const { data } = await apiClient.get<ApiEnvelope<Club[]>>('/clubs');
  return data.data ?? [];
}

export async function joinClub(clubId: string): Promise<string> {
  const { data } = await apiClient.post<ApiEnvelope<unknown>>('/clubs/join', { clubId });
  return data.message;
}
