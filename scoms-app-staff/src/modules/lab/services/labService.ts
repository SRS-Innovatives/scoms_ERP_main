import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';
import type { PickerStudent } from '../../../components/StudentPicker';

export type Condition = 'GOOD' | 'NEEDS_REPAIR' | 'DAMAGED' | 'DISPOSED';
export const CONDITIONS: { value: Condition; label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }[] = [
  { value: 'GOOD', label: 'Good', tone: 'success' },
  { value: 'NEEDS_REPAIR', label: 'Needs repair', tone: 'warning' },
  { value: 'DAMAGED', label: 'Damaged', tone: 'danger' },
  { value: 'DISPOSED', label: 'Disposed', tone: 'neutral' },
];
export const conditionOf = (c: string) => CONDITIONS.find((x) => x.value === c) ?? CONDITIONS[0];
/** Damaged and disposed items cannot be handed out (the server refuses too). */
export const isIssuable = (c: string) => c !== 'DAMAGED' && c !== 'DISPOSED';

/** GET /lab/assets — lab equipment with how many units are out and how many are free. */
export interface LabAsset {
  id: string;
  assetTag: string;
  name: string;
  location: string | null;
  quantity: number;
  condition: Condition | string;
  /** midnight UTC of the day — read the day as the first 10 characters */
  calibrationDueDate: string | null;
  issuedQuantity: number;
  availableQuantity: number;
}

export const LAB_PAGE_SIZE = 30;
export interface LabAssetPage {
  items: LabAsset[];
  page: number;
  totalPages: number;
  total: number;
}

export async function fetchLabAssetPage(page: number, q: string): Promise<LabAssetPage> {
  const { data } = await apiClient.get<ApiEnvelope<LabAsset[]>>('/lab/assets', { params: { page, limit: LAB_PAGE_SIZE, ...(q && { q }) } });
  return { items: data.data ?? [], page, totalPages: data.meta?.totalPages ?? 1, total: data.meta?.total ?? (data.data ?? []).length };
}

export interface NewLabAsset {
  assetTag: string;
  name: string;
  location?: string;
  quantity: number;
  condition: Condition;
  calibrationDueDate?: string; // YYYY-MM-DD
}

export async function createLabAsset(input: NewLabAsset): Promise<void> {
  await apiClient.post('/lab/assets', input);
}

/** GET /lab/issues?status= — equipment I handed to students of my classes. */
export interface LabIssue {
  id: string;
  quantity: number;
  issuedAt: string;
  returnedAt: string | null;
  remarks: string | null;
  asset: { name: string; assetTag: string };
  student: { firstName: string; lastName: string; rollNumber: string; section: { name: string } | null };
}

export async function fetchIssues(status: 'out' | 'returned'): Promise<LabIssue[]> {
  const { data } = await apiClient.get<ApiEnvelope<LabIssue[]>>('/lab/issues', { params: { status } });
  return data.data ?? [];
}

export async function issueEquipment(input: { assetId: string; studentId: string; quantity: number; remarks?: string }): Promise<void> {
  await apiClient.post('/lab/issue', input);
}

export async function returnEquipment(issueId: string): Promise<void> {
  await apiClient.patch(`/lab/issues/${issueId}/return`);
}

/** GET /lab/students?search= — up to 30 of my students, for the "issue to" picker. */
export async function searchLabStudents(search: string): Promise<PickerStudent[]> {
  const { data } = await apiClient.get<ApiEnvelope<PickerStudent[]>>('/lab/students', { params: search ? { search } : undefined });
  return data.data ?? [];
}

/** How calibration stands: overdue (days), due soon (within 30 days), fine, or not tracked. */
export function calibrationState(dueIso: string | null, today: Date = new Date()): { kind: 'none' | 'overdue' | 'soon' | 'ok'; days: number } {
  if (!dueIso) return { kind: 'none', days: 0 };
  const [y, m, d] = dueIso.slice(0, 10).split('-').map(Number);
  const due = new Date(y, m - 1, d).getTime();
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const days = Math.round((due - now) / 86_400_000);
  return { kind: days < 0 ? 'overdue' : days <= 30 ? 'soon' : 'ok', days };
}
