import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

export type ExpenseStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAID';
export type ExpenseCategory = 'UTILITIES' | 'MAINTENANCE' | 'SUPPLIES' | 'TRANSPORT' | 'EVENTS' | 'MARKETING' | 'PROFESSIONAL_FEES' | 'SALARY_ADVANCE' | 'OTHER';

export const CATEGORIES: { value: ExpenseCategory; label: string }[] = [
  { value: 'UTILITIES', label: 'Utilities' },
  { value: 'MAINTENANCE', label: 'Maintenance' },
  { value: 'SUPPLIES', label: 'Supplies' },
  { value: 'TRANSPORT', label: 'Transport' },
  { value: 'EVENTS', label: 'Events' },
  { value: 'MARKETING', label: 'Marketing' },
  { value: 'PROFESSIONAL_FEES', label: 'Professional fees' },
  { value: 'SALARY_ADVANCE', label: 'Salary advance' },
  { value: 'OTHER', label: 'Other' },
];
export const categoryLabel = (c: string) => CATEGORIES.find((x) => x.value === c)?.label ?? c;

export const STATUS_FILTERS: { value: ExpenseStatus | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'PAID', label: 'Paid' },
  { value: 'REJECTED', label: 'Rejected' },
];

/** GET /expenses */
export interface Expense {
  id: string;
  category: ExpenseCategory | string;
  title: string;
  description: string | null;
  amount: number;
  /** midnight UTC of the day — read the day as the first 10 characters */
  expenseDate: string;
  status: ExpenseStatus | string;
  rejectionReason: string | null;
  vendor: { name: string } | null;
  /** true only for your own entry that is still pending — the server enforces the same rule */
  canDelete: boolean;
  /** set while it is in the school's approval chain: which step, waiting for whom */
  approvalChain?: import('../../../components/ChainBadge').ChainInfo | null;
}

export const EXPENSE_PAGE_SIZE = 30;
export interface ExpensePage {
  items: Expense[];
  page: number;
  totalPages: number;
  total: number;
}

export async function fetchExpensePage(page: number, status: ExpenseStatus | 'ALL'): Promise<ExpensePage> {
  const { data } = await apiClient.get<ApiEnvelope<Expense[]>>('/expenses', { params: { page, limit: EXPENSE_PAGE_SIZE, ...(status !== 'ALL' && { status }) } });
  return { items: data.data ?? [], page, totalPages: data.meta?.totalPages ?? 1, total: data.meta?.total ?? (data.data ?? []).length };
}

/** GET /expenses/summary — count and total per status (one query on the server). */
export interface ExpenseSummary {
  pending: { count: number; amount: number };
  approved: { count: number; amount: number };
  paid: { count: number; amount: number };
  rejected: { count: number; amount: number };
}

export async function fetchSummary(): Promise<ExpenseSummary> {
  const { data } = await apiClient.get<ApiEnvelope<ExpenseSummary>>('/expenses/summary');
  return data.data;
}

export interface NewExpense {
  title: string;
  category: ExpenseCategory;
  amount: number;
  expenseDate: string; // YYYY-MM-DD
  description?: string;
}

export async function createExpense(input: NewExpense): Promise<void> {
  await apiClient.post('/expenses', input);
}

export async function deleteExpense(id: string): Promise<void> {
  await apiClient.delete(`/expenses/${id}`);
}

/** "₹12,500" / "₹12,500.50" — whole rupees without the .00. */
export const rupees = (n: number): string => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** What the amount box holds → a positive amount, or null (letters, zero, negatives, more than 2 decimals). */
export function parseAmount(text: string): number | null {
  const t = text.replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n <= 100_000_000 ? n : null;
}
