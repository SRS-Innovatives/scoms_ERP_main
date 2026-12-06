import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';
import { ChainInfo } from '../../../components/ChainBadge';

export interface LeaveRequest {
  id: string;
  type: string;
  startDate: string;
  endDate: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  /** set while it is in the school's approval chain: which step, waiting for whom */
  approvalChain?: ChainInfo | null;
}

export interface LeaveType {
  code: string;
  label: string;
}

export async function fetchLeaveTypes(): Promise<LeaveType[]> {
  const { data } = await apiClient.get<ApiEnvelope<LeaveType[]>>('/leave/types');
  return data.data;
}

/** GET /leave answers { leaves, usedByType } (the web portal's shape) — this screen only needs the list.
 * It used to be read as if it were the list itself, so My Leave could not show anything. */
export async function fetchMyLeaves(): Promise<LeaveRequest[]> {
  const { data } = await apiClient.get<ApiEnvelope<LeaveRequest[] | { leaves: LeaveRequest[] }>>('/leave');
  const body = data.data;
  return Array.isArray(body) ? body : body?.leaves ?? [];
}

export async function applyLeave(payload: { type: string; startDate: string; endDate: string; reason: string }) {
  const { data } = await apiClient.post<ApiEnvelope<LeaveRequest>>('/leave', payload);
  return data.data;
}
