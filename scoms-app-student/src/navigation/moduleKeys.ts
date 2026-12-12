/**
 * App-module keys this app has screens for. Must match shared/appModules/catalog.js
 * (STUDENT_APP). Kept free of screen imports so the AppModules store can use it without
 * an import cycle — the screen wiring lives in moduleRegistry.tsx.
 */
export const MODULE_KEYS = {
  attendance: 'attendance',
  timetable: 'timetable',
  homework: 'homework',
  examination: 'examination',
  fees: 'fees',
  certificates: 'certificates',
  leave: 'leave',
  announcements: 'announcements',
  academic_calendar: 'academic_calendar',
  materials: 'materials',
  gallery: 'gallery',
  transport: 'transport',
  subjects: 'subjects',
  id_card: 'id_card',
  house: 'house',
  documents: 'documents',
  degrees: 'degrees',
  library: 'library',
  hostel: 'hostel',
  events_clubs: 'events_clubs',
  messages: 'messages',
  grievance_feedback: 'grievance_feedback',
  appointments: 'appointments',
  placements: 'placements',
  career_portfolio: 'career_portfolio',
  discipline: 'discipline',
  health: 'health',
  ptm: 'ptm',
  online_meetings: 'online_meetings',
} as const;

export type ModuleKey = (typeof MODULE_KEYS)[keyof typeof MODULE_KEYS];

/**
 * Fallback only (gateway without /app-modules): the institution module each app module
 * depends on, checked against /auth/me's institution.enabledModules. null = always on.
 */
export const LEGACY_REQUIRES: Record<string, string | null> = {
  attendance: 'attendance',
  timetable: 'timetable',
  homework: 'homework',
  examination: 'examination',
  fees: 'fee',
  certificates: 'certificates',
  leave: null,
  announcements: 'communication',
  academic_calendar: 'academic_calendar',
  materials: null,
  gallery: 'gallery',
  transport: 'transport',
  subjects: null,
  id_card: null,
  house: null,
  documents: null,
  degrees: 'convocation',
  library: 'library',
  hostel: 'hostel',
  events_clubs: 'events_clubs',
  messages: 'messaging',
  grievance_feedback: 'grievance_feedback',
  appointments: 'counselling',
  placements: 'placement',
  career_portfolio: 'career_portfolio',
  discipline: 'discipline',
  health: 'health',
  ptm: 'ptm',
  online_meetings: 'online_meetings',
};

/** Fallback only: modules that exist for parents only (catalog roles: [PARENT]). */
export const PARENT_ONLY_KEYS: readonly string[] = ['discipline', 'health', 'ptm', 'online_meetings'];

/** Fallback only: modules that exist for the student alone (catalog roles: [STUDENT]) — a parent never sees them. */
export const STUDENT_ONLY_KEYS: readonly string[] = ['messages', 'placements', 'career_portfolio'];
