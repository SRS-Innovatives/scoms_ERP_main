import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

export type AchievementCategory = 'ACADEMIC' | 'SPORTS' | 'CULTURAL' | 'TECHNICAL' | 'OTHER';
export const ACHIEVEMENT_CATEGORIES: { value: AchievementCategory; label: string; icon: string }[] = [
  { value: 'ACADEMIC', label: 'Academic', icon: 'school' },
  { value: 'SPORTS', label: 'Sports', icon: 'sports-soccer' },
  { value: 'CULTURAL', label: 'Cultural', icon: 'theater-comedy' },
  { value: 'TECHNICAL', label: 'Technical', icon: 'memory' },
  { value: 'OTHER', label: 'Other', icon: 'emoji-events' },
];

/** GET /achievements — achievements of students in the classes I teach, newest award first. */
export interface StaffAchievement {
  id: string;
  title: string;
  description: string | null;
  category: AchievementCategory | string;
  awardedDate: string;
  student: { firstName: string; lastName: string; rollNumber: string; section: { name: string } | null } | null;
}

export const ACHIEVEMENT_PAGE_SIZE = 30;

export interface AchievementPage {
  items: StaffAchievement[];
  page: number;
  totalPages: number;
}

export async function fetchAchievementPage(page: number): Promise<AchievementPage> {
  const { data } = await apiClient.get<ApiEnvelope<StaffAchievement[]>>('/achievements', { params: { page, limit: ACHIEVEMENT_PAGE_SIZE } });
  return { items: data.data ?? [], page, totalPages: data.meta?.totalPages ?? 1 };
}

/** GET /achievements/students?search= — up to 30 of my students, for a picker. */
export async function searchMyStudents(search: string) {
  const { data } = await apiClient.get<ApiEnvelope<import('../../../components/StudentPicker').PickerStudent[]>>('/achievements/students', {
    params: search ? { search } : undefined,
  });
  return data.data ?? [];
}

export interface NewAchievement {
  studentId: string;
  title: string;
  description?: string;
  category: AchievementCategory;
  awardedDate: string; // YYYY-MM-DD
}

export async function addAchievement(input: NewAchievement): Promise<void> {
  await apiClient.post('/achievements', input);
}
