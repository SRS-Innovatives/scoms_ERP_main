import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

/** GET /sms/sections — the classes I teach (the only ones I may message). */
export interface SmsSection {
  id: string;
  name: string;
  students: number;
}

export async function fetchSmsSections(): Promise<SmsSection[]> {
  const { data } = await apiClient.get<ApiEnvelope<SmsSection[]>>('/sms/sections');
  return data.data ?? [];
}

/** GET /sms/preview?sectionId= — what a broadcast to the class would do, BEFORE anything is sent. */
export interface BroadcastPreview {
  totalStudents: number;
  /** distinct phone numbers that would get one SMS (brothers and sisters share a parent) */
  recipients: number;
  skippedNoPhone: number;
  sentToday: number;
  dailyLimit: number;
  remainingToday: number;
  maxLength: number;
}

export async function fetchBroadcastPreview(sectionId: string): Promise<BroadcastPreview> {
  const { data } = await apiClient.get<ApiEnvelope<BroadcastPreview>>('/sms/preview', { params: { sectionId } });
  return data.data;
}

export interface BroadcastResult {
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  totalStudents: number;
}

export async function sendBroadcast(sectionId: string, message: string): Promise<{ result: BroadcastResult; message: string }> {
  // sending a whole class takes a while (the school's SMS gateway is called in small groups)
  const { data } = await apiClient.post<ApiEnvelope<BroadcastResult>>('/sms/broadcast', { sectionId, message }, { timeout: 90_000 });
  return { result: data.data, message: data.message };
}

/** GET /sms/parent-contacts?sectionId= — the numbers on file for one class. */
export interface ParentContact {
  studentId: string;
  studentName: string;
  rollNumber: string;
  section: string | null;
  fatherName: string | null;
  fatherPhone: string | null;
  motherName: string | null;
  motherPhone: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
}

export async function fetchParentContacts(sectionId: string): Promise<ParentContact[]> {
  const { data } = await apiClient.get<ApiEnvelope<ParentContact[]>>('/sms/parent-contacts', { params: { sectionId } });
  return data.data ?? [];
}

/** One parent of one student — only a number that is on file for that student is accepted. */
export async function sendToParent(studentId: string, phone: string, message: string): Promise<{ sent: boolean; message: string }> {
  const { data } = await apiClient.post<ApiEnvelope<{ sent: boolean }>>('/sms/send-to-parent', { studentId, phone, message });
  return { sent: data.data.sent, message: data.message };
}

/** GET /sms/history — my last 50 (broadcasts and automatic absence alerts). */
export interface SmsHistoryItem {
  id: string;
  recipientPhone: string;
  message: string;
  purpose: string | null;
  status: 'SENT' | 'FAILED' | 'SIMULATED' | string;
  createdAt: string;
}

export async function fetchSmsHistory(): Promise<SmsHistoryItem[]> {
  const { data } = await apiClient.get<ApiEnvelope<SmsHistoryItem[]>>('/sms/history');
  return data.data ?? [];
}

/** How many SMS segments a message costs (160 characters each). */
export const segmentsOf = (text: string): number => (text.length === 0 ? 0 : Math.ceil(text.length / 160));

/** "98765 43210" → "••••• ••210": the list shows who, not the whole number. */
export const maskPhone = (phone: string): string => {
  const d = phone.replace(/\D/g, '');
  return d.length <= 4 ? phone : `${'•'.repeat(Math.max(0, d.length - 4))}${d.slice(-4)}`;
};
