import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

/** One online parent-teacher meeting (shared/meetings on the server). */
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
  host: { id: string; name: string } | null;
  youJoined?: boolean;
  /** which of my children it is about */
  forChildren?: string[];
}

export interface MeetingList {
  upcoming: Meeting[];
  past: Meeting[];
  /** the platform's own Jitsi server: the call opens inside the app */
  videoInside?: boolean;
}

/** every child's meetings together — one call */
export async function fetchMeetings(): Promise<MeetingList> {
  const { data } = await apiClient.get<ApiEnvelope<MeetingList>>('/meetings');
  return data.data ?? { upcoming: [], past: [] };
}

/** the server checks it is my child's meeting and the time, and returns the link to open */
export async function joinMeeting(id: string): Promise<{ url: string; mode: 'EXTERNAL' | 'EMBED' }> {
  const { data } = await apiClient.post<ApiEnvelope<{ url: string; mode: 'EXTERNAL' | 'EMBED' }>>(`/meetings/${id}/join`);
  return data.data;
}

/** Join works from 10 minutes before the start until 30 minutes after the planned end */
export const joinOpen = (m: Meeting, now = Date.now()) =>
  m.state !== 'CANCELLED' && now >= new Date(m.scheduledAt).getTime() - 10 * 60_000 && now <= new Date(m.endsAt).getTime() + 30 * 60_000;

// ---------------------------------------------------------------- asking a teacher for a meeting
// shared/meetings/meetingRequestService.js on the server

export type RequestStatus = 'WAITING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED';
export interface MeetingRequest {
  id: string;
  status: RequestStatus;
  topic: string;
  topicLabel: string;
  message: string | null;
  preferredTimes: string[];
  reason: string | null;
  createdAt: string;
  student: { id: string; name: string; className: string };
  teacher: { id: string; name: string };
  meeting: { id: string; title: string; scheduledAt: string; durationMins: number; status: string } | null;
}
export interface RequestTeacher { id: string; name: string; classTeacher: boolean; subjects: string[] }
export interface RequestForm {
  enabled: boolean;
  child?: { id: string; name: string };
  teachers: RequestTeacher[];
  offDays: { date: string; label: string }[];
  topics: Record<string, string>;
  maxDaysAhead: number;
}

/** every child's requests — one call; `enabled` = the school lets parents ask */
export async function fetchMeetingRequests(): Promise<{ enabled: boolean; requests: MeetingRequest[] }> {
  const { data } = await apiClient.get<ApiEnvelope<{ enabled: boolean; requests: MeetingRequest[] }>>('/meetings/requests');
  return data.data ?? { enabled: false, requests: [] };
}

/** the form for one child: teachers of the class, the off days ahead, the topics */
export async function fetchRequestForm(studentId?: string): Promise<RequestForm> {
  const { data } = await apiClient.get<ApiEnvelope<RequestForm>>('/meetings/request-form', { params: studentId ? { studentId } : undefined });
  return data.data;
}

export async function sendMeetingRequest(body: { studentId?: string; staffId: string; topic: string; message?: string; preferredTimes: string[] }): Promise<string> {
  const { data } = await apiClient.post<ApiEnvelope<MeetingRequest>>('/meetings/requests', body);
  return (data as { message?: string }).message || 'Request sent';
}

export async function cancelMeetingRequest(id: string): Promise<void> {
  await apiClient.post(`/meetings/requests/${id}/cancel`);
}
