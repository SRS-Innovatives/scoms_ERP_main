import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

/** One online parent-teacher meeting this teacher holds (shared/meetings on the server). */
export interface Meeting {
  id: string;
  kind: 'CLASS' | 'PARENT';
  title: string;
  agenda: string | null;
  scheduledAt: string;
  endsAt: string;
  durationMins: number;
  provider: 'JITSI' | 'LINK';
  state: 'UPCOMING' | 'LIVE' | 'ENDED' | 'CANCELLED';
  cancelReason: string | null;
  class: { id: string; name: string };
  student: { id: string; name: string } | null;
  invitedFamilies: number;
  joinedParents: number;
}
export interface MeetingList { upcoming: Meeting[]; past: Meeting[] }
export interface MeetingClass { id: string; name: string; students: number }
export interface MeetingStudent { id: string; name: string; rollNumber: string | null; hasParentLogin: boolean }
export interface NewMeeting {
  kind: 'CLASS' | 'PARENT';
  sectionId: string;
  studentId?: string;
  title: string;
  agenda?: string;
  scheduledAt: string;
  durationMins: number;
  provider: 'JITSI' | 'LINK';
  externalUrl?: string;
  sendSms: boolean;
}

export async function fetchMeetings(): Promise<MeetingList> {
  const { data } = await apiClient.get<ApiEnvelope<MeetingList>>('/meetings');
  return data.data ?? { upcoming: [], past: [] };
}
export async function fetchMeetingClasses(): Promise<MeetingClass[]> {
  const { data } = await apiClient.get<ApiEnvelope<{ classes: MeetingClass[] }>>('/meetings/options');
  return data.data?.classes ?? [];
}
export async function fetchMeetingStudents(sectionId: string): Promise<MeetingStudent[]> {
  const { data } = await apiClient.get<ApiEnvelope<MeetingStudent[]>>('/meetings/students', { params: { sectionId } });
  return data.data ?? [];
}
export async function scheduleMeeting(body: NewMeeting): Promise<string> {
  const { data } = await apiClient.post<ApiEnvelope<unknown>>('/meetings', body);
  return (data as { message?: string }).message || 'Meeting scheduled';
}
export async function cancelMeeting(id: string, reason?: string) {
  await apiClient.post(`/meetings/${id}/cancel`, { reason });
}
export async function startMeeting(id: string): Promise<{ url: string }> {
  const { data } = await apiClient.post<ApiEnvelope<{ url: string }>>(`/meetings/${id}/join`);
  return data.data;
}

/** the host can open the room from 30 minutes before the start until 30 minutes after the end */
export const startOpen = (m: Meeting, now = Date.now()) =>
  m.state !== 'CANCELLED' && now >= new Date(m.scheduledAt).getTime() - 30 * 60_000 && now <= new Date(m.endsAt).getTime() + 30 * 60_000;
