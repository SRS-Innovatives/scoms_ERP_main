import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

export type ScholarshipStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED';

/** GET /scholarship-approvals — applications from the students of the class(es) I am the class teacher of. */
export interface ScholarshipApplication {
  id: string;
  status: ScholarshipStatus | string;
  amount: number;
  reason: string;
  referenceNo: string | null;
  reviewRemarks: string | null;
  reviewedAt: string | null;
  createdAt: string;
  scheme: { name: string; code: string; type: string; valueType: string; value: number };
  student: { firstName: string; lastName: string; rollNumber: string; admissionNumber: string | null; section: { name: string } | null };
  feeAssignment: { totalAmount: number; discountAmount: number; paidAmount: number; dueAmount: number; feeStructure: { name: string } | null } | null;
  /** set while it is in the school's approval chain — then decided in My Approvals, not here */
  approvalChain?: import('../../../components/ChainBadge').ChainInfo | null;
}

export interface ScholarshipList {
  items: ScholarshipApplication[];
  /** the server's own words — e.g. "You are not the class teacher of any class" */
  message: string;
}

export async function fetchScholarships(status: ScholarshipStatus): Promise<ScholarshipList> {
  const { data } = await apiClient.get<ApiEnvelope<ScholarshipApplication[]>>('/scholarship-approvals', { params: { status } });
  return { items: data.data ?? [], message: data.message };
}

/** POST /scholarship-approvals/:id/review. Approving applies the concession to the fee at once. */
export async function reviewScholarship(id: string, decision: 'APPROVE' | 'REJECT', remarks?: string): Promise<string> {
  const { data } = await apiClient.post<ApiEnvelope<unknown>>(`/scholarship-approvals/${id}/review`, { decision, ...(remarks ? { remarks } : {}) });
  return data.message;
}
