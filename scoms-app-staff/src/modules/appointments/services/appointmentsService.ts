import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

export type AppointmentStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'COMPLETED';

/** GET /appointments — only the requests booked WITH the signed-in staff member. */
export interface AppointmentRequest {
  id: string;
  /** midnight UTC of the requested day — read the day as the first 10 characters */
  slotDate: string;
  slotTime: string; // HH:MM, 24-hour
  purpose: string | null;
  status: AppointmentStatus | string;
  createdAt: string;
  student: { firstName: string; lastName: string; rollNumber: string; section: { name: string } | null } | null;
}

export async function fetchAppointments(): Promise<AppointmentRequest[]> {
  const { data } = await apiClient.get<ApiEnvelope<AppointmentRequest[]>>('/appointments');
  return data.data ?? [];
}

/** PATCH /appointments/:id — the student and their parents are notified of the answer. */
export async function answerAppointment(id: string, status: 'APPROVED' | 'REJECTED' | 'COMPLETED'): Promise<void> {
  await apiClient.patch(`/appointments/${id}`, { status });
}
