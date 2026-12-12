import { Platform, ViewStyle } from 'react-native';

/**
 * SCOMS Staff palette — the same brand as the logo, the web portals and the student app
 * (indigo #4F46E5, cyan accent), with one accent per module, used on its dashboard tile,
 * quick-access icon, More-menu icon and screen accents.
 * Keep in step with shared/styles/theme.css (web) and scoms-app-student/src/constants/theme.ts.
 */
export const colors = {
  primary: '#4F46E5',
  primaryDark: '#3730A3',
  primaryDeep: '#1E1B4B',
  primaryLight: '#EEF2FF',
  primarySoft: '#E0E7FF',
  secondary: '#06B6D4',
  background: '#F5F7FB',
  surface: '#FFFFFF',
  surfaceMuted: '#F1F5F9',
  border: '#E2E8F0',
  textPrimary: '#0F172A',
  textSecondary: '#64748B',
  textOnDark: '#FFFFFF',
  textOnDarkMuted: 'rgba(255,255,255,0.8)',
  success: '#10B981',
  successLight: '#ECFDF5',
  warning: '#F59E0B',
  warningLight: '#FFFBEB',
  danger: '#EF4444',
  dangerLight: '#FEF2F2',
  info: '#0EA5E9',
  infoLight: '#F0F9FF',
  disabled: '#CBD5E1',
};

/** Accent per Staff App module — { solid, soft } for icon tiles and tinted backgrounds. */
export const moduleColors: Record<string, { solid: string; soft: string }> = {
  attendance: { solid: '#10B981', soft: '#D1FAE5' },
  homework: { solid: '#F59E0B', soft: '#FEF3C7' },
  examination: { solid: '#8B5CF6', soft: '#EDE9FE' },
  timetable: { solid: '#0EA5E9', soft: '#E0F2FE' },
  leave: { solid: '#14B8A6', soft: '#CCFBF1' },
  library: { solid: '#0891B2', soft: '#CFFAFE' },
  transport: { solid: '#F97316', soft: '#FFEDD5' },
  hostel: { solid: '#EC4899', soft: '#FCE7F3' },
  exam_setup: { solid: '#7C3AED', soft: '#EDE9FE' },
  placement: { solid: '#2563EB', soft: '#DBEAFE' },
  student_leave: { solid: '#D97706', soft: '#FEF3C7' },
  attendance_corrections: { solid: '#059669', soft: '#D1FAE5' },
  announcements: { solid: '#2563EB', soft: '#DBEAFE' },
  academic_calendar: { solid: '#65A30D', soft: '#ECFCCB' },
  ptm: { solid: '#C026D3', soft: '#FAE8FF' },
  online_meetings: { solid: '#0D9488', soft: '#CCFBF1' },
  materials: { solid: '#0891B2', soft: '#CFFAFE' },
  exam_duties: { solid: '#7C3AED', soft: '#EDE9FE' },
  messages: { solid: '#6366F1', soft: '#E0E7FF' },
  my_attendance: { solid: '#0284C7', soft: '#E0F2FE' },
  events_clubs: { solid: '#16A34A', soft: '#DCFCE7' },
  research: { solid: '#9333EA', soft: '#F3E8FF' },
  appointments: { solid: '#0F766E', soft: '#CCFBF1' },
  achievements: { solid: '#D97706', soft: '#FEF3C7' },
  scholarship_approvals: { solid: '#BE185D', soft: '#FCE7F3' },
  sms: { solid: '#0284C7', soft: '#E0F2FE' },
  question_bank: { solid: '#7C3AED', soft: '#EDE9FE' },
  gallery: { solid: '#DB2777', soft: '#FCE7F3' },
  lab: { solid: '#4338CA', soft: '#E0E7FF' },
  expenses: { solid: '#B45309', soft: '#FEF3C7' },
  approvals: { solid: '#4F46E5', soft: '#E0E7FF' },
  early_warning: { solid: '#E11D48', soft: '#FFE4E6' },
  notifications: { solid: '#E11D48', soft: '#FFE4E6' },
  profile: { solid: '#64748B', soft: '#F1F5F9' },
};

export const moduleColor = (key: string) => moduleColors[key] ?? { solid: colors.primary, soft: colors.primarySoft };

/** Avatar colours — picked deterministically from a name so a person keeps "their" colour. */
export const avatarPalette = ['#4F46E5', '#06B6D4', '#F59E0B', '#EC4899', '#0EA5E9', '#8B5CF6', '#F97316', '#10B981'];

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

export const radius = {
  sm: 8,
  md: 12,
  lg: 18,
  xl: 24,
  full: 999,
};

export const typography = {
  display: { fontSize: 28, fontWeight: '800' as const },
  h1: { fontSize: 24, fontWeight: '700' as const },
  h2: { fontSize: 20, fontWeight: '700' as const },
  h3: { fontSize: 17, fontWeight: '600' as const },
  body: { fontSize: 15, fontWeight: '400' as const },
  caption: { fontSize: 13, fontWeight: '400' as const },
  overline: { fontSize: 11, fontWeight: '700' as const, letterSpacing: 0.8 },
};

/** Soft elevation that looks the same on both platforms. */
export const shadow = (level: 1 | 2 | 3 = 1): ViewStyle =>
  Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#042F2E',
      shadowOpacity: 0.06 + level * 0.03,
      shadowRadius: 4 + level * 4,
      shadowOffset: { width: 0, height: 2 + level * 2 },
    },
    default: { elevation: level * 2 },
  }) as ViewStyle;

/** Human label for a staff role (header badge, profile). */
export const ROLE_LABELS: Record<string, string> = {
  TEACHER: 'Teacher',
  HOD: 'Head of Department',
  PRINCIPAL: 'Principal',
  VICE_PRINCIPAL: 'Vice Principal',
  STAFF: 'Staff',
  ACCOUNTANT: 'Accountant',
  LIBRARIAN: 'Librarian',
  TRANSPORT_MANAGER: 'Transport Manager',
  HOSTEL_WARDEN: 'Hostel Warden',
  EXAM_ADMIN: 'Exam Admin',
  PLACEMENT_OFFICER: 'Placement Officer',
};
