import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

export type PostingType = 'INTERNSHIP' | 'PLACEMENT';
export type ApplicationStatus = 'APPLIED' | 'SHORTLISTED' | 'SELECTED' | 'REJECTED';

/** GET /postings — open internships and placements, with this student's own application (or null). */
export interface Posting {
  id: string;
  title: string;
  company: string;
  type: PostingType | string;
  location: string | null;
  compensation: string | null;
  description: string | null;
  eligibility: string | null;
  applicationDeadline: string | null;
  deadlinePassed: boolean;
  createdAt: string;
  myApplication: { id: string; status: ApplicationStatus | string; appliedAt: string } | null;
}

export async function fetchPostings(type?: PostingType): Promise<Posting[]> {
  const { data } = await apiClient.get<ApiEnvelope<Posting[]>>('/postings', { params: type ? { type } : undefined });
  return data.data ?? [];
}

export async function applyToPosting(jobPostingId: string): Promise<string> {
  const { data } = await apiClient.post<ApiEnvelope<unknown>>('/postings/apply', { jobPostingId });
  return data.message;
}

/** GET /postings/my-applications */
export interface MyApplication {
  id: string;
  status: ApplicationStatus | string;
  appliedAt: string;
  jobPosting: { title: string; company: string; type: PostingType | string } | null;
}

export async function fetchMyApplications(): Promise<MyApplication[]> {
  const { data } = await apiClient.get<ApiEnvelope<MyApplication[]>>('/postings/my-applications');
  return data.data ?? [];
}

/** GET/PUT /resume — skills and projects are plain lists of text. */
export interface Resume {
  summary: string | null;
  skills: string[] | null;
  projects: string[] | null;
  updatedAt?: string;
}

export async function fetchResume(): Promise<Resume> {
  const { data } = await apiClient.get<ApiEnvelope<Resume>>('/resume');
  return data.data;
}

export async function saveResume(resume: { summary: string; skills: string[]; projects: string[] }): Promise<Resume> {
  const { data } = await apiClient.put<ApiEnvelope<Resume>>('/resume', resume);
  return data.data;
}

/** GET/POST /achievements */
export type AchievementCategory = 'ACADEMIC' | 'SPORTS' | 'CULTURAL' | 'TECHNICAL' | 'OTHER';
export const ACHIEVEMENT_CATEGORIES: { value: AchievementCategory; label: string; icon: string }[] = [
  { value: 'ACADEMIC', label: 'Academic', icon: 'school' },
  { value: 'SPORTS', label: 'Sports', icon: 'sports-soccer' },
  { value: 'CULTURAL', label: 'Cultural', icon: 'theater-comedy' },
  { value: 'TECHNICAL', label: 'Technical', icon: 'memory' },
  { value: 'OTHER', label: 'Other', icon: 'emoji-events' },
];

export interface Achievement {
  id: string;
  title: string;
  description: string | null;
  category: AchievementCategory | string;
  awardedDate: string;
}

export async function fetchAchievements(): Promise<Achievement[]> {
  const { data } = await apiClient.get<ApiEnvelope<Achievement[]>>('/achievements');
  return data.data ?? [];
}

export interface NewAchievement {
  title: string;
  description?: string;
  category: AchievementCategory;
  awardedDate: string; // YYYY-MM-DD
}

export async function addAchievement(input: NewAchievement): Promise<Achievement> {
  const { data } = await apiClient.post<ApiEnvelope<Achievement>>('/achievements', input);
  return data.data;
}
