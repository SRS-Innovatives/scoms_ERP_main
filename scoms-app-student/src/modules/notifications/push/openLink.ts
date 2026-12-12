/**
 * Where a notification takes you. Notifications carry the web portal's link (e.g. /student/fees); the app
 * opens its own screen for it, or the Notifications list when it has no matching screen or the module is
 * hidden for this account.
 */
import { navigationRef } from '../../../navigation/navigationRef';
import { ModuleLayout } from '../../../navigation/moduleRegistry';
import { ModuleKey } from '../../../navigation/moduleKeys';

const RULES: [RegExp, ModuleKey][] = [
  [/^\/student\/transport/, 'transport'],
  [/^\/student\/(fees|scholarships|payments)/, 'fees'],
  [/^\/student\/attendance/, 'attendance'],
  [/^\/student\/leave/, 'leave'],
  [/^\/student\/(assignments|homework)/, 'homework'],
  [/^\/student\/(exams|examination|results|marks|hall-ticket)/, 'examination'],
  [/^\/student\/timetable/, 'timetable'],
  [/^\/student\/(announcements|notices|circulars)/, 'announcements'],
  [/^\/student\/(calendar|academic-calendar)/, 'academic_calendar'],
  [/^\/student\/(certificates|degree)/, 'certificates'],
  [/^\/student\/materials/, 'materials'],
  [/^\/student\/gallery/, 'gallery'],
  [/^\/student\/discipline/, 'discipline'],
  [/^\/student\/health/, 'health'],
  [/^\/student\/ptm/, 'ptm'],
  [/^\/student\/meetings/, 'online_meetings'],
  [/^\/student\/messages/, 'messages'],
  [/^\/student\/(appointments|counselling)/, 'appointments'],
  [/^\/student\/(grievances|feedback)/, 'grievance_feedback'],
  [/^\/student\/library/, 'library'],
  [/^\/student\/hostel/, 'hostel'],
  [/^\/student\/(events|clubs)/, 'events_clubs'],
  [/^\/student\/house/, 'house'],
  [/^\/student\/documents/, 'documents'],
  [/^\/student\/(id-card|profile\/id-card)/, 'id_card'],
  [/^\/student\/subjects/, 'subjects'],
  [/^\/student\/(placements|internships|postings|applications)/, 'placements'],
  [/^\/student\/(resume|achievements)/, 'career_portfolio'],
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
