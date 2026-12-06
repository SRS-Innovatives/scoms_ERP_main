import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../../../services/api/client';
import { queryKeys } from '../../../services/api/queryKeys';
import { ApiEnvelope } from '../../../types/api';

/**
 * My Approvals — steps of the school's approval chains (Institute Admin → Workflow Engine)
 * waiting for my role. Server rules: shared/workflow/engine.js (only the role the current step
 * names decides it; nobody decides their own request; a reason is needed to reject).
 */

export type ApprovalType = 'STAFF_LEAVE' | 'STUDENT_LEAVE' | 'EXPENSE' | 'FEE_CONCESSION' | 'STUDENT_EXIT' | 'PURCHASE_ORDER';

/** Where a request is in its chain — also sent as `approvalChain` on leave / expense / scholarship lists. */
export interface ChainProgress {
  instanceId: string;
  chainName: string | null;
  step: number;
  totalSteps: number;
  waitingFor: string | null;
  waitingForLabel: string | null;
  steps: { approverRole: string; label: string }[];
}

export interface ApprovalItem extends ChainProgress {
  id: string;
  type: ApprovalType | string;
  typeLabel: string;
  entityId: string;
  title: string;
  detail: string;
  yourTurn: boolean;
  startedAt: string;
}

export interface ApprovalDecisionLog {
  step: number;
  role: string;
  decision: 'APPROVED' | 'REJECTED';
  comment: string | null;
  decidedAt: string;
  decidedBy: string | null;
}

/** GET /approvals */
export async function fetchApprovals(): Promise<ApprovalItem[]> {
  const { data } = await apiClient.get<ApiEnvelope<ApprovalItem[]>>('/approvals');
  return data.data ?? [];
}

/** GET /approvals/:id — every decision so far */
export async function fetchApprovalHistory(id: string): Promise<ApprovalDecisionLog[]> {
  const { data } = await apiClient.get<ApiEnvelope<{ log: ApprovalDecisionLog[] }>>(`/approvals/${id}`);
  return data.data?.log ?? [];
}

/** POST /approvals/:id/decide. Returns the server's own words ("Approved — sent on to Principal (step 2 of 2)"). */
export async function decideApproval(id: string, decision: 'APPROVED' | 'REJECTED', comment?: string): Promise<string> {
  const { data } = await apiClient.post<ApiEnvelope<unknown>>(`/approvals/${id}/decide`, { decision, ...(comment ? { comment } : {}) });
  return data.message;
}

/** How many requests wait for me — the badge on the My Approvals tile / tab. 0 while hidden or on error. */
export function useApprovalsCount(enabled: boolean): number {
  const { data } = useQuery({
    queryKey: queryKeys.approvals,
    queryFn: fetchApprovals,
    enabled,
    refetchInterval: enabled ? 120_000 : false,
    staleTime: 30_000,
  });
  return enabled ? data?.length ?? 0 : 0;
}
