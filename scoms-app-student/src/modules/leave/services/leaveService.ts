import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

export interface LeaveType {
  code: string;
  label: string;
}

export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | string;

export interface LeaveRequest {
  id: string;
  type: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: LeaveStatus;
  hasAttachment: boolean;
  createdAt: string;
  /** school days in the leave — Sundays and the school's holidays not counted */
  schoolDays?: number;
}

/** a Sunday or a school holiday ('YYYY-MM-DD') and what it is ('Sunday' or the holiday's name) */
export interface OffDay {
  date: string;
  label: string;
}

/** The institution's own leave types (Settings → Custom Lists, or the defaults). */
export async function fetchLeaveTypes(): Promise<LeaveType[]> {
  const { data } = await apiClient.get<ApiEnvelope<LeaveType[]>>('/leave/types');
  return data.data ?? [];
}

export async function fetchMyLeaves(): Promise<LeaveRequest[]> {
  const { data } = await apiClient.get<ApiEnvelope<LeaveRequest[]>>('/leave');
  return data.data ?? [];
}

/** Sundays and the school's holidays from..to (YYYY-MM-DD) — the leave form greys them out. */
export async function fetchOffDays(from: string, to: string): Promise<OffDay[]> {
  const { data } = await apiClient.get<ApiEnvelope<OffDay[]>>('/leave/off-days', { params: { from, to } });
  return data.data ?? [];
}

/** Dates as YYYY-MM-DD. A parent applies for the active child (same endpoint). */
export async function applyLeave(payload: { type: string; startDate: string; endDate: string; reason: string }): Promise<LeaveRequest> {
  const { data } = await apiClient.post<ApiEnvelope<LeaveRequest>>('/leave', payload);
  return data.data;
}

/** Local calendar date as YYYY-MM-DD (not toISOString — that shifts to UTC). */
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const nextDay = (day: string) => { const d = new Date(`${day}T00:00:00`); return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)); };

/**
 * The leave's last day when it starts on `start` and takes `schoolDays` school days: off days (Sundays,
 * holidays) are stepped over and not counted. → { end, skipped: the off days inside the leave }
 */
export function leaveRange(start: string, schoolDays: number, off: Map<string, string>): { end: string; skipped: OffDay[] } {
  let day = start;
  let counted = off.has(day) ? 0 : 1;
  const skipped: OffDay[] = [];
  for (let guard = 0; counted < schoolDays && guard < 400; guard += 1) {
    day = nextDay(day);
    if (off.has(day)) skipped.push({ date: day, label: off.get(day)! });
    else counted += 1;
  }
  return { end: day, skipped };
}

/** Inclusive calendar-day count, same as the web portal (old leaves without schoolDays). */
export const leaveDays = (start: string, end: string) =>
  Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86_400_000) + 1;
