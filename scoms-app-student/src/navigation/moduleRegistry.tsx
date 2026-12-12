/**
 * The one place that maps an app module to its screen, label, icon and where it lives.
 * MainTabNavigator, MoreNavigator and the More menu are all built from this list filtered
 * by useAppModules().isVisible() — adding a module screen means adding one entry here.
 *
 * Order = tab priority: the first MAX_MODULE_TABS visible tab-eligible modules become
 * bottom tabs (between Home and More); every other visible module goes into More. So if
 * Super Admin hides Attendance, Timetable moves up and Fees takes the free tab slot.
 */
import React, { useMemo } from 'react';
import { AttendanceScreen } from '../modules/attendance/screens/AttendanceScreen';
import { TimetableScreen } from '../modules/timetable/screens/TimetableScreen';
import { HomeworkScreen } from '../modules/homework/screens/HomeworkScreen';
import { ExaminationScreen } from '../modules/examination/screens/ExaminationScreen';
import { FeesScreen } from '../modules/fees/screens/FeesScreen';
import { CertificatesScreen } from '../modules/certificates/screens/CertificatesScreen';
import { LeaveScreen } from '../modules/leave/screens/LeaveScreen';
import { AnnouncementsScreen } from '../modules/communication/screens/AnnouncementsScreen';
import { AcademicCalendarScreen } from '../modules/calendar/screens/AcademicCalendarScreen';
import { DisciplineScreen } from '../modules/parent/screens/DisciplineScreen';
import { HealthRecordsScreen } from '../modules/parent/screens/HealthRecordsScreen';
import { PtmNotesScreen } from '../modules/parent/screens/PtmNotesScreen';
import { MeetingsScreen } from '../modules/meetings/screens/MeetingsScreen';
import { MaterialsScreen } from '../modules/materials/screens/MaterialsScreen';
import { GalleryScreen } from '../modules/gallery/screens/GalleryScreen';
import { TransportScreen } from '../modules/transport/screens/TransportScreen';
import { SubjectsScreen } from '../modules/profile/screens/SubjectsScreen';
import { IdCardScreen } from '../modules/profile/screens/IdCardScreen';
import { HouseScreen } from '../modules/profile/screens/HouseScreen';
import { DocumentsScreen } from '../modules/profile/screens/DocumentsScreen';
import { DegreesScreen } from '../modules/profile/screens/DegreesScreen';
import { LibraryScreen } from '../modules/campus/screens/LibraryScreen';
import { HostelScreen } from '../modules/campus/screens/HostelScreen';
import { EventsClubsScreen } from '../modules/campus/screens/EventsClubsScreen';
import { MessagesScreen } from '../modules/communication/screens/MessagesScreen';
import { GrievanceFeedbackScreen } from '../modules/services/screens/GrievanceFeedbackScreen';
import { AppointmentsScreen } from '../modules/services/screens/AppointmentsScreen';
import { PlacementsScreen } from '../modules/career/screens/PlacementsScreen';
import { CareerPortfolioScreen } from '../modules/career/screens/CareerPortfolioScreen';
import { ModuleUnavailableView } from '../components/ModuleUnavailableView';
import { useAppModules } from '../store/AppModulesContext';
import { ModuleKey } from './moduleKeys';
import { ModuleScreenName } from './types';

export const MAX_MODULE_TABS = 3;

export interface ModuleEntry {
  key: ModuleKey;
  screen: ModuleScreenName;
  label: string;
  icon: string; // MaterialIcons name
  tabEligible: boolean;
  component: React.ComponentType<any>;
  /** 'parent' = listed under "Parent Corner" in the More menu */
  section?: 'parent';
}

/** Wraps a module screen so it renders the "not available" view if the module becomes
 * hidden while the screen is open. Created once per entry so component identity is
 * stable across renders (React Navigation requires that). */
function gated(key: ModuleKey, label: string, Screen: React.ComponentType<any>): React.ComponentType<any> {
  function GatedScreen(props: any) {
    const { isVisible } = useAppModules();
    if (!isVisible(key)) return <ModuleUnavailableView label={label} />;
    return <Screen {...props} />;
  }
  GatedScreen.displayName = `Gated(${label})`;
  return GatedScreen;
}

const entry = (
  key: ModuleKey,
  screen: ModuleScreenName,
  label: string,
  icon: string,
  tabEligible: boolean,
  Screen: React.ComponentType<any>,
): ModuleEntry => ({ key, screen, label, icon, tabEligible, component: gated(key, label, Screen) });

export const MODULE_REGISTRY: ModuleEntry[] = [
  entry('attendance', 'Attendance', 'Attendance', 'assignment-turned-in', true, AttendanceScreen),
  entry('timetable', 'Timetable', 'Timetable', 'calendar-today', true, TimetableScreen),
  entry('homework', 'Homework', 'Homework', 'menu-book', true, HomeworkScreen),
  entry('fees', 'Fees', 'Fees', 'account-balance-wallet', true, FeesScreen),
  entry('examination', 'Examination', 'Examinations', 'assignment', true, ExaminationScreen),
  entry('certificates', 'Certificates', 'Certificates', 'card-membership', false, CertificatesScreen),
  entry('leave', 'Leave', 'Leave', 'event-available', false, LeaveScreen),
  entry('announcements', 'Announcements', 'Notices', 'campaign', false, AnnouncementsScreen),
  entry('academic_calendar', 'AcademicCalendar', 'Calendar', 'calendar-month', false, AcademicCalendarScreen),
  entry('materials', 'Materials', 'Study Materials', 'library-books', false, MaterialsScreen),
  entry('transport', 'Transport', 'Transport', 'directions-bus', false, TransportScreen),
  entry('gallery', 'Gallery', 'Gallery', 'photo-library', false, GalleryScreen),
  entry('subjects', 'Subjects', 'My Subjects', 'menu-book', false, SubjectsScreen),
  entry('id_card', 'IdCard', 'ID Card', 'badge', false, IdCardScreen),
  entry('house', 'House', 'My House', 'emoji-events', false, HouseScreen),
  entry('documents', 'Documents', 'My Documents', 'folder', false, DocumentsScreen),
  entry('degrees', 'Degrees', 'Degrees', 'workspace-premium', false, DegreesScreen),
  entry('library', 'Library', 'Library', 'local-library', false, LibraryScreen),
  entry('hostel', 'Hostel', 'Hostel', 'hotel', false, HostelScreen),
  entry('events_clubs', 'EventsClubs', 'Events & Clubs', 'event', false, EventsClubsScreen),
  entry('messages', 'Messages', 'Messages', 'chat', false, MessagesScreen),
  entry('grievance_feedback', 'GrievanceFeedback', 'Grievance & Feedback', 'feedback', false, GrievanceFeedbackScreen),
  entry('appointments', 'Appointments', 'Appointments', 'event-available', false, AppointmentsScreen),
  entry('placements', 'Placements', 'Placements', 'work', false, PlacementsScreen),
  entry('career_portfolio', 'CareerPortfolio', 'Resume & Achievements', 'workspace-premium', false, CareerPortfolioScreen),
  // Parent Corner — parent-only (catalog roles: [PARENT]); never bottom tabs
  { ...entry('discipline', 'Discipline', 'Discipline', 'gavel', false, DisciplineScreen), section: 'parent' },
  { ...entry('health', 'Health', 'Health', 'favorite', false, HealthRecordsScreen), section: 'parent' },
  { ...entry('ptm', 'PtmNotes', 'PTM Notes', 'forum', false, PtmNotesScreen), section: 'parent' },
  // video parent-teacher meetings — Join opens the meeting (shared/meetings)
  { ...entry('online_meetings', 'Meetings', 'Online Meetings', 'videocam', false, MeetingsScreen), section: 'parent' },
];

export interface ModuleLayout {
  tabs: ModuleEntry[];
  more: ModuleEntry[];
}

/**
 * Splits the visible modules into bottom tabs and More-menu items. Tabs: the modules the school chose for
 * this role (`chosen`, from /app-modules — Mobile App Access, or the suggested defaults); any free place is
 * filled in the usual order.
 */
export function buildModuleLayout(isVisible: (key: string) => boolean, chosen: string[] = []): ModuleLayout {
  const visible = MODULE_REGISTRY.filter((m) => isVisible(m.key));
  const tabs: ModuleEntry[] = [];
  for (const key of chosen) {
    if (tabs.length >= MAX_MODULE_TABS) break;
    const m = visible.find((x) => x.key === key && !tabs.includes(x));
    if (m) tabs.push(m);
  }
  for (const m of visible) {
    if (tabs.length >= MAX_MODULE_TABS) break;
    if (m.tabEligible && !tabs.includes(m)) tabs.push(m);
  }
  const more = visible.filter((m) => !tabs.includes(m));
  return { tabs, more };
}

export function useModuleLayout(): ModuleLayout {
  const { isVisible, tabs } = useAppModules();
  return useMemo(() => buildModuleLayout(isVisible, tabs), [isVisible, tabs]);
}