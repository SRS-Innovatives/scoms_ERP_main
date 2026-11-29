/**
 * Tapping a notification (push or in-app list) opens its screen: the web link it carries → the app's module,
 * as a tab or inside More; the Notifications list when the app has no such screen or the module is hidden.
 */
const mockNavigate = jest.fn();
jest.mock('../src/navigation/navigationRef', () => ({ navigationRef: { isReady: () => true, navigate: (...a: unknown[]) => mockNavigate(...a) } }));
jest.mock('../src/navigation/moduleRegistry', () => ({}));

import { moduleForLink, openLink } from '../src/modules/notifications/push/openLink';

const layout = {
  tabs: [{ key: 'attendance', screen: 'Attendance' }],
  more: [{ key: 'early_warning', screen: 'AtRisk' }, { key: 'leave', screen: 'Leave' }],
} as any;

beforeEach(() => mockNavigate.mockClear());

test('web links map to the app modules', () => {
  expect(moduleForLink('/staff/students/at-risk')).toBe('early_warning');
  expect(moduleForLink('/staff/attendance/corrections')).toBe('attendance');
  expect(moduleForLink('/admin/transport/live')).toBe('transport');
  expect(moduleForLink('/staff/print/duty-letter')).toBe('exam_duties');
  expect(moduleForLink('/staff/leave/student-approvals')).toBe('student_leave');
  expect(moduleForLink('/staff/leave/history')).toBe('leave');
  expect(moduleForLink('/notifications')).toBeNull();
  expect(moduleForLink(undefined)).toBeNull();
});

test('opens a tab, a More screen, or the Notifications list', () => {
  openLink('/staff/attendance', layout);
  expect(mockNavigate).toHaveBeenLastCalledWith('Attendance');
  openLink('/staff/students/at-risk', layout);
  expect(mockNavigate).toHaveBeenLastCalledWith('More', { screen: 'AtRisk' });
  openLink('/staff/exams/marks', layout); // examination is hidden for this account
  expect(mockNavigate).toHaveBeenLastCalledWith('More', { screen: 'Notifications' });
  openLink(null, layout);
  expect(mockNavigate).toHaveBeenLastCalledWith('More', { screen: 'Notifications' });
});
