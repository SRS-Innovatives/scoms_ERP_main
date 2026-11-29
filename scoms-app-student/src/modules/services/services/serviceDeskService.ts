import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

/** GET /grievances */
export interface Grievance {
  id: string;
  subject: string;
  description: string;
  status: 'SUBMITTED' | 'UNDER_REVIEW' | 'RESOLVED' | string;
  resolution: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function fetchGrievances(): Promise<Grievance[]> {
  const { data } = await apiClient.get<ApiEnvelope<Grievance[]>>('/grievances');
  return data.data ?? [];
}

export async function submitGrievance(subject: string, description: string): Promise<string> {
  const { data } = await apiClient.post<ApiEnvelope<unknown>>('/grievances', { subject, description });
  return data.message;
}

/** GET /feedback/subjects — anonymous: the server never returns who rated what. */
export interface FeedbackSubject {
  id: string;
  name: string;
  alreadySubmitted: boolean;
  myRating: number | null;
}

export async function fetchFeedbackSubjects(): Promise<FeedbackSubject[]> {
  const { data } = await apiClient.get<ApiEnvelope<FeedbackSubject[]>>('/feedback/subjects');
  return data.data ?? [];
}

export async function submitFeedback(subjectId: string, rating: number, comments: string): Promise<string> {
  const { data } = await apiClient.post<ApiEnvelope<null>>('/feedback', { subjectId, rating, ...(comments.trim() ? { comments: comments.trim() } : {}) });
  return data.message;
}

/** GET /appointments/teachers — only teachers of the student's own class. */
export interface CounsellingTeacher {
  id: string;
  name: string;
  designation: string | null;
}

export async function fetchAppointmentTeachers(): Promise<CounsellingTeacher[]> {
  const { data } = await apiClient.get<ApiEnvelope<CounsellingTeacher[]>>('/appointments/teachers');
  return data.data ?? [];
}

/** GET /appointments */
export interface Appointment {
  id: string;
  slotDate: string;
  slotTime: string; // HH:MM
  purpose: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'COMPLETED' | string;
  createdAt: string;
  staff: { firstName: string; lastName: string; designation: string | null } | null;
}

export async function fetchAppointments(): Promise<Appointment[]> {
  const { data } = await apiClient.get<ApiEnvelope<Appointment[]>>('/appointments');
  return data.data ?? [];
}

export interface BookAppointmentInput {
  staffId: string;
  slotDate: string; // YYYY-MM-DD
  slotTime: string; // HH:MM
  purpose?: string;
}

export async function bookAppointment(input: BookAppointmentInput): Promise<string> {
  const { data } = await apiClient.post<ApiEnvelope<unknown>>('/appointments', input);
  return data.message;
}
