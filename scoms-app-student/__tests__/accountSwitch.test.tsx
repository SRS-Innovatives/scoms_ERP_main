/**
 * Switch profile across schools (store/AuthContext.tsx + utils/accountStore.ts): a parent with children in two
 * schools keeps both parent logins on the phone and switches between them.
 *   - "Add another school account" keeps the current login and signs in to a second one; Cancel goes back;
 *   - switching opens the other login with the chosen child, and the previous one is kept;
 *   - a kept login whose session has ended is dropped with a clear message, and the app stays where it was;
 *   - signing out of one login opens the next kept one; "All schools" signs out of everything.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';

// the mockKeychain as an in-memory store per service (the signed-in login, and the kept ones)
const mockKeychain = new Map<string, { username: string; password: string }>();
(Keychain.setGenericPassword as jest.Mock).mockImplementation(async (username: string, password: string, opts: { service: string }) => {
  mockKeychain.set(opts.service, { username, password });
  return true;
});
(Keychain.getGenericPassword as jest.Mock).mockImplementation(async (opts: { service: string }) => mockKeychain.get(opts.service) || false);
(Keychain.resetGenericPassword as jest.Mock).mockImplementation(async (opts: { service: string }) => {
  mockKeychain.delete(opts.service);
  return true;
});
const activeToken = () => mockKeychain.get('scoms.student.auth')?.username;

const mockUsers: Record<string, any> = {
  'tok-A': { id: 'A', role: 'PARENT', mobile: '9000000001', institution: { name: 'DPIS Delhi' } },
  'tok-B': { id: 'B', role: 'PARENT', mobile: '9000000001', email: 'dad@example.com', institution: { name: 'ABC School' } },
};
const mockLoggedOut: string[] = [];
jest.mock('../src/modules/auth/services/authService', () => ({
  fetchMe: jest.fn(async () => {
    const u = mockUsers[mockKeychain.get('scoms.student.auth')?.username || ''];
    if (!u) throw new Error('401');
    return u;
  }),
  login: jest.fn(async (id: string) => (id === 'dad@example.com'
    ? { user: mockUsers['tok-B'], accessToken: 'tok-B', refreshToken: 'ref-B' }
    : { user: mockUsers['tok-A'], accessToken: 'tok-A', refreshToken: 'ref-A' })),
  logout: jest.fn(async (refreshToken: string) => { mockLoggedOut.push(refreshToken); }),
  verifyLoginCode: jest.fn(),
  resendLoginCode: jest.fn(),
  changePassword: jest.fn(),
}));
jest.mock('../src/services/pushToken', () => ({ unregisterPushFor: jest.fn(async () => {}), setPushToken: jest.fn() }));

// eslint-disable-next-line import/first
import { AuthProvider, useAuth, activeChildKey } from '../src/store/AuthContext';

let auth: ReturnType<typeof useAuth>;
function Probe() {
  auth = useAuth();
  return null;
}
const settle = () => ReactTestRenderer.act(async () => { await new Promise<void>((r) => { setTimeout(() => r(), 0); }); });
const run = async (fn: () => Promise<unknown>) => {
  await ReactTestRenderer.act(async () => { await fn(); });
};

beforeEach(async () => {
  mockKeychain.clear();
  mockLoggedOut.length = 0;
  mockKeychain.set('scoms.student.auth', { username: 'tok-A', password: 'ref-A' }); // signed in to school A
  await ReactTestRenderer.act(async () => { ReactTestRenderer.create(<AuthProvider><Probe /></AuthProvider>); });
  await settle();
});

test('adding a second school keeps the first; switching back and forth opens the chosen child', async () => {
  expect(auth.user?.id).toBe('A');

  await run(() => auth.startAddAccount());
  expect(auth.user).toBeNull();
  expect(auth.addingAccount).toBe(true);
  expect(auth.accounts.map((a) => a.userId)).toEqual(['A']);

  await run(() => auth.login('dad@example.com', 'pw'));
  expect(auth.user?.id).toBe('B');
  expect(auth.addingAccount).toBe(false);
  expect(auth.accounts.map((a) => [a.userId, a.institutionName])).toEqual([['A', 'DPIS Delhi']]);

  await run(() => auth.switchAccount('A', 'child-a2'));
  expect(auth.user?.id).toBe('A');
  expect(activeToken()).toBe('tok-A');
  expect(await AsyncStorage.getItem(activeChildKey('A'))).toBe('child-a2');
  expect(auth.accounts.map((a) => [a.userId, a.accessToken])).toEqual([['B', 'tok-B']]);

  await run(() => auth.switchAccount('B'));
  expect(auth.user?.id).toBe('B');
  expect(auth.accounts.map((a) => a.userId)).toEqual(['A']);
});

test('Cancel on "Add another school" goes back to the login it was opened from', async () => {
  await run(() => auth.startAddAccount());
  await run(() => auth.cancelAddAccount());
  expect(auth.user?.id).toBe('A');
  expect(auth.addingAccount).toBe(false);
  expect(auth.accounts).toEqual([]);
});

test('a kept login whose session ended is dropped; the app stays on the current one', async () => {
  await run(() => auth.startAddAccount());
  await run(() => auth.login('dad@example.com', 'pw'));
  // school A's session ends while B is open
  const kept = JSON.parse(mockKeychain.get('scoms.student.accounts')!.password);
  kept[0].accessToken = 'tok-expired';
  mockKeychain.set('scoms.student.accounts', { username: 'accounts', password: JSON.stringify(kept) });

  let message = '';
  await run(() => auth.switchAccount('A').catch((e: Error) => { message = e.message; }));
  expect(message).toMatch(/DPIS Delhi login has expired/);
  expect(auth.user?.id).toBe('B');
  expect(activeToken()).toBe('tok-B');
  expect(auth.accounts).toEqual([]);
});

test('signing out of one school opens the other; "All schools" signs out of both', async () => {
  await run(() => auth.startAddAccount());
  await run(() => auth.login('dad@example.com', 'pw'));

  await run(() => auth.logout()); // out of B
  expect(auth.user?.id).toBe('A');
  expect(mockLoggedOut).toEqual(['ref-B']);
  expect(auth.accounts).toEqual([]);

  await run(() => auth.startAddAccount());
  await run(() => auth.login('dad@example.com', 'pw'));
  await run(() => auth.logoutAll());
  expect(auth.user).toBeNull();
  expect(mockLoggedOut).toEqual(['ref-B', 'ref-A', 'ref-B']);
  expect(mockKeychain.has('scoms.student.auth')).toBe(false);
  expect(mockKeychain.has('scoms.student.accounts')).toBe(false);
});
