/**
 * Where a notification takes you. Notifications carry the web portal's link (e.g. /staff/students/at-risk);
 * the app opens its own screen for it, or the Notifications list when it has no matching screen or the
 * module is hidden for this account.
 */
import { navigationRef } from '../../../navigation/navigationRef';
import { ModuleLayout } from '../../../navigation/moduleRegistry';
import { ModuleKey } from '../../../navigation/moduleKeys';

const RULES: [RegExp, ModuleKey][] = [
  // "… waiting for your approval" (shared/workflow/engine.js)
  [/^\/staff\/approvals/, 'approvals'],
  [/^\/staff\/students\/at-risk/, 'early_warning'],
  [/^\/staff\/leave\/student-approvals/, 'student_leave'],
  [/^\/(staff|admin)\/attendance/, 'attendance'],
  [/^\/staff\/assignments/, 'homework'],
  [/^\/staff\/(print\/duty-letter|exams\/duties)/, 'exam_duties'],
  [/^\/staff\/exams/, 'examination'],
  [/^\/(admin|staff)\/transport/, 'transport'],
  [/^\/staff\/driver/, 'driver'],
  [/^\/staff\/messages/, 'messages'],
  [/^\/staff\/leave/, 'leave'],
  [/^\/staff\/timetable/, 'timetable'],
  [/^\/staff\/(announcements|circulars|notices)/, 'announcements'],
  [/^\/staff\/(parent-meetings|ptm)/, 'ptm'],
  [/^\/staff\/meetings/, 'online_meetings'],
  [/^\/staff\/materials/, 'materials'],
  [/^\/staff\/library/, 'library'],
  [/^\/staff\/hostel/, 'hostel'],
  [/^\/staff\/(events|clubs)/, 'events_clubs'],
  [/^\/staff\/research/, 'research'],
  [/^\/staff\/appointments/, 'appointments'],
  [/^\/staff\/achievements/, 'achievements'],
  [/^\/staff\/scholarship/, 'scholarship_approvals'],
  [/^\/staff\/gallery/, 'gallery'],
  [/^\/staff\/lab/, 'lab'],
  [/^\/staff\/expenses/, 'expenses'],
  [/^\/staff\/(questions|question-bank)/, 'question_bank'],
];

export const moduleForLink = (link?: string | null): ModuleKey | null => {
  const l = String(link || '');
  return RULES.find(([re]) => re.test(l))?.[1] ?? null;
};

/** Opens the screen for a notification link. Returns false while the navigator is not ready yet. */
export function openLink(link: string | null | undefined, layout: ModuleLayout): boolean {
  if (!navigationRef.isReady()) return false;
  const nav = navigationRef as any;
  const key = moduleForLink(link);
  const tab = key ? layout.tabs.find((m) => m.key === key) : undefined;
  const inMore = key ? layout.more.find((m) => m.key === key) : undefined;
  if (tab) nav.navigate(tab.screen);
  else if (inMore) nav.navigate('More', { screen: inMore.screen });
  else nav.navigate('More', { screen: 'Notifications' });
  return true;
}
