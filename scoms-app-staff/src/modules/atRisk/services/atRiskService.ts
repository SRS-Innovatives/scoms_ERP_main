import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

export type RiskLevel = 'OK' | 'WATCH' | 'AT_RISK';

export interface RiskReason {
  signal: string;
  points: number;
  text: string;
}

export interface RiskRow {
  studentId: string;
  name: string;
  admissionNumber: string;
  rollNumber: string | null;
  className: string;
  level: RiskLevel;
  reasons: RiskReason[];
  levelSince: string;
  followUpAt: string | null;
  lastAction: { label: string; at: string; by: string } | null;
}

export interface RiskList {
  items: RiskRow[];
  summary: { WATCH: number; AT_RISK: number };
  lastRunAt: string | null;
  wholeSchool?: boolean;
  notClassTeacher?: boolean;
}

export interface RiskDetail {
  risk: RiskRow | null;
  notes: { id: string; label: string; note: string | null; followUpAt: string | null; by: string; at: string }[];
  parents: { name: string; hasApp: boolean; hasPhone: boolean }[];
  actions: { value: string; label: string }[];
}

export async function fetchAtRisk(level?: RiskLevel): Promise<RiskList> {
  const { data } = await apiClient.get<ApiEnvelope<RiskList>>('/early-warning', { params: level ? { level } : {} });
  return data.data;
}

export async function fetchAtRiskStudent(studentId: string): Promise<RiskDetail> {
  const { data } = await apiClient.get<ApiEnvelope<RiskDetail>>(`/early-warning/${studentId}`);
  return data.data;
}

export async function addRiskNote(studentId: string, body: { action: string; note?: string; followUpAt?: string | null }) {
  await apiClient.post(`/early-warning/${studentId}/notes`, body);
}

export async function messageParents(studentId: string, message: string) {
  await apiClient.post(`/early-warning/${studentId}/message`, { message });
}
