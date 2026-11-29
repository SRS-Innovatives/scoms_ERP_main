import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

export type StaffDayStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'HALF_DAY' | 'LEAVE';

export interface StaffDay {
  id: string;
  /** ISO timestamp at 00:00 UTC of the calendar day — read the day as the first 10 characters */
  date: string;
  status: StaffDayStatus | string;
  checkInTime: string | null;
  checkOutTime: string | null;
}

export interface MyAttendanceMonth {
  records: StaffDay[];
  presentCount: number; // includes late days
  lateCount: number;
  absentCount: number;
  halfDayCount: number;
  leaveCount: number;
  totalMarked: number;
  punctualityRate: number; // % of marked days that were not late
}

/** GET /attendance/self — one month of the signed-in staff member's own attendance. `month` is 0-based. */
export async function fetchMyAttendance(year: number, month: number): Promise<MyAttendanceMonth> {
  const { data } = await apiClient.get<ApiEnvelope<MyAttendanceMonth>>('/attendance/self', { params: { year, month } });
  return data.data;
}
