import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

/** GET /subjects — core subjects plus the student's own electives. */
export interface MySubject {
  id: string;
  code: string | null;
  name: string;
  credits: number | null;
  type: string | null; // THEORY, PRACTICAL, ELECTIVE …
  faculty: string; // "Not yet assigned" when no teacher is mapped
}

export async function fetchMySubjects(): Promise<MySubject[]> {
  const { data } = await apiClient.get<ApiEnvelope<MySubject[]>>('/subjects');
  return data.data ?? [];
}

/** GET /profile/id-card — only what the card shows (the server no longer sends the whole record). */
export interface IdCardData {
  student: {
    id: string;
    firstName: string;
    lastName: string | null;
    admissionNumber: string | null;
    rollNumber: string | null;
    registerNumber: string | null;
    bloodGroup: string | null;
    address: string | null;
    city: string | null;
    state: string | null;
    pincode: string | null;
    institution: { name: string; code: string | null; logo: string | null; address: string | null; city: string | null; state: string | null; pincode: string | null } | null;
    user: { avatar: string | null } | null;
    course: { name: string } | null;
    department: { name: string } | null;
    section: { name: string; semester: { name: string; academicYear: { yearName: string } | null } | null } | null;
  };
  parentName: string | null;
  parentPhone: string | null;
}

export async function fetchIdCard(): Promise<IdCardData> {
  const { data } = await apiClient.get<ApiEnvelope<IdCardData>>('/profile/id-card');
  return data.data;
}

/** GET /house — null when the student has not been placed in a house. */
export interface HouseData {
  house: {
    id: string;
    name: string;
    color: string;
    description: string | null;
    mentorName: string | null;
    members: number;
    points: number;
    rank: number | null;
    totalHouses: number;
  };
  standings: { id: string; name: string; color: string; points: number; rank: number }[];
  recentPoints: { id: string; points: number; reason: string | null; createdAt: string }[];
}

export async function fetchMyHouse(): Promise<HouseData | null> {
  const { data } = await apiClient.get<ApiEnvelope<HouseData | null>>('/house');
  return data.data ?? null;
}

/** GET /documents — only documents the office marked visible; each has a signed file link. */
export interface MyDocument {
  id: string;
  documentType: string;
  title: string;
  fileName: string | null;
  mimeType: string | null;
  uploadedAt: string;
  fileUrl: string | null;
}

export async function fetchMyDocuments(): Promise<MyDocument[]> {
  const { data } = await apiClient.get<ApiEnvelope<MyDocument[]>>('/documents');
  return data.data ?? [];
}

/** GET /degrees */
export interface DegreeRecord {
  id: string;
  degreeName: string;
  degreeNumber: string | null;
  convocationDate: string | null;
  issuedDate: string | null;
  status: 'PENDING' | 'ISSUED' | 'REVOKED';
  issuingInstitution: { id: string; name: string } | null;
}

export async function fetchMyDegrees(): Promise<DegreeRecord[]> {
  const { data } = await apiClient.get<ApiEnvelope<DegreeRecord[]>>('/degrees');
  return data.data ?? [];
}
