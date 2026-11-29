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
  more: [{ key: 'transport', screen: 'Transport' }, { key: 'leave', screen: 'Leave' }],
} as any;

beforeEach(() => mockNavigate.mockClear());

test('web links map to the app modules', () => {
  expect(moduleForLink('/student/transport')).toBe('transport');
  expect(moduleForLink('/student/fees/history')).toBe('fees');
  expect(moduleForLink('/student/scholarships')).toBe('fees');
  expect(moduleForLink('/student/attendance')).toBe('attendance');
  expect(moduleForLink('/student/ptm-notes')).toBe('ptm');
  expect(moduleForLink('/student/messages')).toBe('messages');
  expect(moduleForLink('/student/library')).toBe('library');
  expect(moduleForLink('/student/appointments')).toBe('appointments');
  expect(moduleForLink('/student/something-unknown')).toBeNull();
  expect(moduleForLink('/notifications')).toBeNull();
  expect(moduleForLink(undefined)).toBeNull();
});

test('opens a tab, a More screen, or the Notifications list', () => {
  openLink('/student/attendance', layout);
  expect(mockNavigate).toHaveBeenLastCalledWith('Attendance');
  openLink('/student/transport', layout);
  expect(mockNavigate).toHaveBeenLastCalledWith('More', { screen: 'Transport' });
  openLink('/student/exams/results', layout); // examination is hidden for this account
  expect(mockNavigate).toHaveBeenLastCalledWith('More', { screen: 'Notifications' });
  openLink(null, layout);
  expect(mockNavigate).toHaveBeenLastCalledWith('More', { screen: 'Notifications' });
});
