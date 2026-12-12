/**
 * Staff navigation built from App Module Access + role: which modules become bottom tabs,
 * which go into More, and that hidden / other-role modules appear nowhere. Screens and the
 * stores are mocked so this runs without native modules.
 */
jest.mock('../src/services/api/appModules', () => ({ useAppModules: jest.fn() }));
jest.mock('../src/store/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../src/components/ModuleUnavailableView', () => ({ ModuleUnavailableView: () => null }));
jest.mock('../src/modules/attendance/screens/AttendanceScreen', () => ({ AttendanceScreen: () => null }));
jest.mock('../src/modules/homework/screens/HomeworkScreen', () => ({ HomeworkScreen: () => null }));
jest.mock('../src/modules/examination/screens/ExaminationScreen', () => ({ ExaminationScreen: () => null }));
jest.mock('../src/modules/library/screens/LibraryScreen', () => ({ LibraryScreen: () => null }));
jest.mock('../src/modules/transport/screens/TransportScreen', () => ({ TransportScreen: () => null }));
jest.mock('../src/modules/hostel/screens/HostelScreen', () => ({ HostelScreen: () => null }));
jest.mock('../src/modules/examSetup/screens/ExamSetupScreen', () => ({ ExamSetupScreen: () => null }));
jest.mock('../src/modules/placement/screens/PlacementScreen', () => ({ PlacementScreen: () => null }));
jest.mock('../src/modules/timetable/screens/TimetableScreen', () => ({ TimetableScreen: () => null }));
jest.mock('../src/modules/leave/screens/LeaveScreen', () => ({ LeaveScreen: () => null }));
jest.mock('../src/modules/studentLeave/screens/StudentLeaveScreen', () => ({ StudentLeaveScreen: () => null }));
jest.mock('../src/modules/corrections/screens/AttendanceCorrectionsScreen', () => ({ AttendanceCorrectionsScreen: () => null }));
jest.mock('../src/modules/communication/screens/NoticesScreen', () => ({ NoticesScreen: () => null }));
jest.mock('../src/modules/calendar/screens/AcademicCalendarScreen', () => ({ AcademicCalendarScreen: () => null }));
jest.mock('../src/modules/ptm/screens/PtmNotesScreen', () => ({ PtmNotesScreen: () => null }));
jest.mock('../src/modules/materials/screens/MaterialsScreen', () => ({ MaterialsScreen: () => null }));
jest.mock('../src/modules/examDuties/screens/ExamDutiesScreen', () => ({ ExamDutiesScreen: () => null }));
jest.mock('../src/modules/messages/screens/MessagesScreen', () => ({ MessagesScreen: () => null }));
jest.mock('../src/modules/driver/screens/DriverScreen', () => ({ DriverScreen: () => null }));
jest.mock('../src/modules/driver/useIsDriver', () => ({ useIsDriver: () => false }));
jest.mock('../src/modules/atRisk/screens/AtRiskScreen', () => ({ AtRiskScreen: () => null }));
jest.mock('../src/modules/selfAttendance/screens/MyAttendanceScreen', () => ({ MyAttendanceScreen: () => null }));
jest.mock('../src/modules/events/screens/EventsClubsScreen', () => ({ EventsClubsScreen: () => null }));
jest.mock('../src/modules/research/screens/ResearchScreen', () => ({ ResearchScreen: () => null }));
jest.mock('../src/modules/appointments/screens/AppointmentsScreen', () => ({ AppointmentsScreen: () => null }));
jest.mock('../src/modules/achievements/screens/AchievementsScreen', () => ({ AchievementsScreen: () => null }));
jest.mock('../src/modules/scholarship/screens/ScholarshipApprovalsScreen', () => ({ ScholarshipApprovalsScreen: () => null }));
jest.mock('../src/modules/sms/screens/SmsScreen', () => ({ SmsScreen: () => null }));
jest.mock('../src/modules/questionBank/screens/QuestionBankScreen', () => ({ QuestionBankScreen: () => null }));
jest.mock('../src/modules/gallery/screens/GalleryScreen', () => ({ GalleryScreen: () => null }));
jest.mock('../src/modules/lab/screens/LabScreen', () => ({ LabScreen: () => null }));
jest.mock('../src/modules/expenses/screens/ExpensesScreen', () => ({ ExpensesScreen: () => null }));
jest.mock('../src/modules/approvals/screens/ApprovalsScreen', () => ({ ApprovalsScreen: () => null }));

import { buildModuleLayout, MAX_MODULE_TABS, MODULE_REGISTRY } from '../src/navigation/moduleRegistry';
import { LEGACY_REQUIRES, MODULE_KEYS } from '../src/navigation/moduleKeys';

// The server-side catalog, so the app can't drift from it.
const { APPS } = require('../../shared/appModules/catalog');
const CATALOG: { key: string; roles: string[]; requires: string | null }[] = APPS.STAFF_APP.modules;

const all = () => true;
const without = (...keys: string[]) => (key: string) => !keys.includes(key);
const screens = (list: { screen: string }[]) => list.map((m) => m.screen);
// every role: My Approvals (Workflow Engine), My Leave, My Attendance, Exam Duties, Notices, Calendar, Events & Clubs (in registry order)
const COMMON_MORE = ['Approvals', 'Leave', 'MyAttendance', 'ExamDuties', 'Notices', 'AcademicCalendar', 'EventsClubs'];
// Teacher and HOD also have Research, right after My Attendance
// Teacher / HOD also review scholarships (class teacher), log achievements and answer appointments, after Materials
const TEACHING_DESK = ['QuestionBank', 'ScholarshipApprovals', 'Achievements', 'Appointments', 'Lab'];
// after My Calendar & Events: PTM notes, then SMS (Teacher / HOD only) and the Photo Gallery, then Messages
const TEACHING_TAIL = ['PtmNotes', 'Meetings', 'Sms', 'Gallery', 'Messages'];
const LEADER_TAIL = ['PtmNotes', 'Meetings', 'Gallery', 'Messages'];
const TEACHING_MORE = ['Leave', 'MyAttendance', 'Research', 'ExamDuties', 'Notices', 'AcademicCalendar', 'EventsClubs'];

test('general Staff: Timetable tab; study materials and messages in More', () => {
  expect(screens(buildModuleLayout('STAFF', all).tabs)).toEqual(['Timetable']);
  expect(screens(buildModuleLayout('STAFF', all).more)).toEqual(['Materials', ...COMMON_MORE, 'Messages']);
});

test('Teacher: Attendance · Homework · Exams tabs; approvals, timetable, notices in More', () => {
  const { tabs, more } = buildModuleLayout('TEACHER', all);
  expect(screens(tabs)).toEqual(['Attendance', 'Homework', 'Examination']);
  expect(screens(more)).toEqual(['StudentLeave', 'AtRisk', 'Materials', ...TEACHING_DESK, 'Approvals', 'Timetable', ...TEACHING_MORE, ...TEACHING_TAIL]);
  expect(tabs.length).toBeLessThanOrEqual(MAX_MODULE_TABS);
});

test('HOD also reviews attendance corrections (in More)', () => {
  const { tabs, more } = buildModuleLayout('HOD', all);
  expect(screens(tabs)).toEqual(['Attendance', 'Homework', 'Examination']);
  expect(screens(more)).toEqual(['StudentLeave', 'AttendanceCorrections', 'AtRisk', 'Materials', ...TEACHING_DESK, 'Approvals', 'Timetable', ...TEACHING_MORE, ...TEACHING_TAIL]);
});

test('Principal / VP: Leave Approvals, Corrections and Students at Risk are their tabs; no teacher screens or own timetable', () => {
  for (const role of ['PRINCIPAL', 'VICE_PRINCIPAL']) {
    const { tabs, more } = buildModuleLayout(role, all);
    expect(screens(tabs)).toEqual(['StudentLeave', 'AttendanceCorrections', 'AtRisk']);
    expect(screens(more)).toEqual(['Appointments', ...COMMON_MORE, ...LEADER_TAIL]);
  }
});

test('desk roles get their desk and Timetable as tabs; Notices and Calendar for everyone', () => {
  expect(screens(buildModuleLayout('LIBRARIAN', all).tabs)).toEqual(['Library', 'Timetable']);
  expect(screens(buildModuleLayout('TRANSPORT_MANAGER', all).tabs)).toEqual(['Transport', 'Timetable']);
  expect(screens(buildModuleLayout('HOSTEL_WARDEN', all).tabs)).toEqual(['Hostel', 'Timetable']);
  expect(screens(buildModuleLayout('EXAM_ADMIN', all).tabs)).toEqual(['ExamSetup', 'Timetable']);
  expect(screens(buildModuleLayout('PLACEMENT_OFFICER', all).tabs)).toEqual(['Placement', 'Timetable']);
  expect(screens(buildModuleLayout('ACCOUNTANT', all).tabs)).toEqual(['Expenses', 'Timetable']); // their desk: logging expenses
  expect(screens(buildModuleLayout('LIBRARIAN', all).more)).toEqual(COMMON_MORE);
});

test('a hidden module disappears and the next tab-eligible one takes its slot', () => {
  const t = buildModuleLayout('TEACHER', without('attendance'));
  expect(screens(t.tabs)).toEqual(['Homework', 'Examination', 'StudentLeave']);
  expect(screens(t.more)).toEqual(['AtRisk', 'Materials', ...TEACHING_DESK, 'Approvals', 'Timetable', ...TEACHING_MORE, ...TEACHING_TAIL]);
  // hiding `attendance` also removes the corrections screen it backs
  expect(screens(buildModuleLayout('PRINCIPAL', without('attendance')).tabs)).toEqual(['StudentLeave', 'AtRisk']);
  expect(screens(buildModuleLayout('LIBRARIAN', without('timetable', 'announcements')).tabs)).toEqual(['Library']);
  expect(screens(buildModuleLayout('LIBRARIAN', without('timetable', 'announcements')).more)).toEqual(['Approvals', 'Leave', 'MyAttendance', 'ExamDuties', 'AcademicCalendar', 'EventsClubs']);
});

test('My Approvals: in More for every staff role, never a default tab; the school may choose it as one; gone with the module', () => {
  for (const role of ['TEACHER', 'HOD', 'PRINCIPAL', 'VICE_PRINCIPAL', 'STAFF', 'ACCOUNTANT', 'LIBRARIAN', 'TRANSPORT_MANAGER', 'HOSTEL_WARDEN', 'EXAM_ADMIN', 'PLACEMENT_OFFICER']) {
    const { tabs, more } = buildModuleLayout(role, all);
    expect(screens(more)).toContain('Approvals');
    expect(screens(tabs)).not.toContain('Approvals');
  }
  const chosen = buildModuleLayout('PRINCIPAL', all, false, ['approvals', 'student_leave', 'attendance']);
  expect(screens(chosen.tabs)).toEqual(['Approvals', 'StudentLeave', 'AttendanceCorrections']);
  expect(screens(chosen.more)).not.toContain('Approvals');
  expect(screens(buildModuleLayout('HOD', without('approvals')).more)).not.toContain('Approvals');
});

test('Bus Driver: only for staff linked to a bus, and then the first tab', () => {
  // not a driver → menus unchanged (the other tests)
  expect(screens(buildModuleLayout('STAFF', all, true).tabs)).toEqual(['Driver', 'Timetable']);
  expect(screens(buildModuleLayout('TEACHER', all, true).tabs)).toEqual(['Driver', 'Attendance', 'Homework']);
  expect(screens(buildModuleLayout('TEACHER', all, true).more)).toContain('Examination');
  // Super Admin hid it / no transport module → gone even for a driver
  expect(screens(buildModuleLayout('STAFF', without('driver'), true).tabs)).toEqual(['Timetable']);
});

test('the school\'s chosen bottom tabs come first, in its order; hidden ones are skipped and gaps filled', () => {
  // Teacher defaults from the server: Attendance · Timetable · Homework
  expect(screens(buildModuleLayout('TEACHER', all, false, ['attendance', 'timetable', 'homework']).tabs)).toEqual(['Attendance', 'Timetable', 'Homework']);
  // a module the school chose but the role cannot see is skipped; the usual order fills the place
  expect(screens(buildModuleLayout('TEACHER', without('timetable'), false, ['attendance', 'timetable', 'homework']).tabs)).toEqual(['Attendance', 'Homework', 'Examination']);
  // a non-tab module can be chosen (e.g. Notices for general staff) and leaves More
  const staff = buildModuleLayout('STAFF', all, false, ['timetable', 'leave', 'announcements']);
  expect(screens(staff.tabs)).toEqual(['Timetable', 'Leave', 'Notices']);
  expect(screens(staff.more)).not.toContain('Notices');
  // Principal: `attendance` means the corrections screen they actually use
  expect(screens(buildModuleLayout('PRINCIPAL', all, false, ['student_leave', 'attendance']).tabs)).toEqual(['StudentLeave', 'AttendanceCorrections', 'AtRisk']);
  // a linked driver keeps Driver first
  expect(screens(buildModuleLayout('TEACHER', all, true, ['timetable']).tabs)).toEqual(['Driver', 'Timetable', 'Attendance']);
});

test('nothing visible / no role → no module tabs or More entries', () => {
  expect(buildModuleLayout('TEACHER', () => false)).toEqual({ tabs: [], more: [] });
  expect(buildModuleLayout(undefined, all)).toEqual({ tabs: [], more: [] });
});

test('every entry: real STAFF_APP key, roles ⊆ the catalog roles, legacy mapping = catalog requires, unique screen', () => {
  MODULE_REGISTRY.forEach((m) => {
    const cat = CATALOG.find((c) => c.key === m.key);
    expect(cat).toBeDefined();
    expect(m.roles.filter((r) => !cat!.roles.includes(r))).toEqual([]);
    expect(LEGACY_REQUIRES[m.key]).toBe(cat!.requires);
  });
  expect(Object.values(MODULE_KEYS).filter((k) => !CATALOG.some((c) => c.key === k))).toEqual([]);
  const s = screens(MODULE_REGISTRY);
  expect(new Set(s).size).toBe(s.length);
});
