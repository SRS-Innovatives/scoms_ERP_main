import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearTokens, getTokens, saveTokens } from '../utils/secureStorage';
import { forgetChildren, getSavedAccounts, SavedAccount, setSavedAccounts, withAccount } from '../utils/accountStore';
import { setActiveStudentId, setSessionExpiredHandler } from '../services/api/client';
import { queryClient } from '../services/api/queryClient';
import { changePassword as changePasswordRequest, fetchMe, login as loginRequest, logout as logoutRequest, resendLoginCode as resendRequest, verifyLoginCode as verifyRequest } from '../modules/auth/services/authService';
import { unregisterPushFor } from '../services/pushToken';
import { AuthUser, LoginChallenge, LoginResponse } from '../types/auth';

/** where ParentContext remembers the chosen child of each parent login (same key, see ParentContext) */
export const activeChildKey = (userId: string) => `scoms.parent.activeChild.${userId}`;

interface AuthContextValue {
  user: AuthUser | null;
  isBootstrapping: boolean;
  isAuthenticated: boolean;
  /** Signs in — or, when login codes are on, returns the challenge (no session yet: show the code screen). */
  login: (identifier: string, password: string) => Promise<LoginChallenge | null>;
  verifyLoginCode: (challengeId: string, otp: string) => Promise<void>;
  resendLoginCode: (challengeId: string) => Promise<LoginChallenge>;
  /** The password just typed at login, if it was a temporary one (so "set your own" need not ask for it again). */
  hasTempPassword: boolean;
  /** Ends a temporary password: currentPassword is needed only when the app was restarted since the login. */
  setOwnPassword: (newPassword: string, currentPassword?: string) => Promise<void>;
  /** Signs out of this login. Another login kept on the phone (Switch profile) opens in its place. */
  logout: () => Promise<void>;
  /** Signs out of every login kept on the phone. */
  logoutAll: () => Promise<void>;
  refreshUser: () => Promise<void>;
  /** the OTHER logins kept on this phone (a parent with children in two schools) */
  accounts: SavedAccount[];
  /** opens another kept login; `childId` = the child to show there */
  switchAccount: (userId: string, childId?: string) => Promise<void>;
  /** shows the sign-in screen to add a login; the current one is kept and comes back on Cancel */
  startAddAccount: () => Promise<void>;
  cancelAddAccount: () => Promise<void>;
  /** true while the sign-in screen is adding a login (it shows Cancel) */
  addingAccount: boolean;
  /** signs out of one of the other kept logins */
  removeAccount: (userId: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const describe = (u: AuthUser): Pick<SavedAccount, 'userId' | 'role' | 'name' | 'institutionName'> => ({
  userId: u.id,
  role: u.role,
  name: u.student ? `${u.student.firstName} ${u.student.lastName}`.trim() : (u.mobile || u.email || 'Parent'),
  institutionName: u.institution?.name || u.institutionName || null,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [addingAccount, setAddingAccount] = useState(false);
  // the password typed at this login (kept in memory only, for "set your own password" right after a temporary one)
  const typedPassword = useRef<string | null>(null);
  const userRef = useRef<AuthUser | null>(null);
  userRef.current = user;
  // while a kept login is being opened, its failed refresh must not start a second sign-out at the same time
  const switching = useRef(false);
  // the login the sign-in screen was opened from ("Add another school account") — Cancel goes back to it
  const addingFrom = useRef<string | null>(null);

  const storeAccounts = useCallback(async (list: SavedAccount[]) => {
    await setSavedAccounts(list);
    setAccounts(list);
  }, []);

  /** makes a kept login the signed-in one; false when its session has ended (it is then dropped) */
  const activate = useCallback(async (target: SavedAccount, rest: SavedAccount[], childId?: string): Promise<boolean> => {
    switching.current = true;
    try {
      await saveTokens({ accessToken: target.accessToken, refreshToken: target.refreshToken });
      if (childId) await AsyncStorage.setItem(activeChildKey(target.userId), childId).catch(() => {});
      setActiveStudentId(childId ?? null); // never the previous login's child on this login's requests
      queryClient.clear(); // never one school's data under another
      const me = await fetchMe(); // refreshes the tokens itself when they have expired
      await storeAccounts(rest);
      typedPassword.current = null;
      setUser(me);
      return true;
    } catch {
      await storeAccounts(rest); // its session ended — it has to be signed in again
      await forgetChildren(target.userId);
      return false;
    } finally {
      switching.current = false;
    }
  }, [storeAccounts]);

  /** after this login ends: open the next kept one, or the sign-in screen */
  const afterSignOut = useCallback(async () => {
    await clearTokens();
    queryClient.clear();
    let list = await getSavedAccounts();
    while (list.length) {
      const [next, ...rest] = list;
      if (await activate(next, rest)) return;
      list = rest;
    }
    setUser(null);
  }, [activate]);

  // Most query keys aren't per-user, so the next person to sign in on this device must
  // never see the previous account's cached data.
  const forceLogout = useCallback(async () => {
    if (switching.current) return; // activate() handles it
    await afterSignOut();
  }, [afterSignOut]);

  useEffect(() => {
    setSessionExpiredHandler(forceLogout);
  }, [forceLogout]);

  useEffect(() => {
    (async () => {
      setAccounts(await getSavedAccounts());
      const tokens = await getTokens();
      if (tokens?.accessToken) {
        try {
          const me = await fetchMe();
          setUser(me);
        } catch {
          await afterSignOut(); // this login ended — another kept login opens, if there is one
        }
      }
      setIsBootstrapping(false);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const startSession = useCallback(async (result: LoginResponse) => {
    await saveTokens({ accessToken: result.accessToken, refreshToken: result.refreshToken });
    if (!result.user.mustChangePassword) typedPassword.current = null;
    // signing in again to a login already kept here: it is now the signed-in one, not a second copy
    const kept = await getSavedAccounts();
    if (kept.some((a) => a.userId === result.user.id)) await storeAccounts(kept.filter((a) => a.userId !== result.user.id));
    setAddingAccount(false);
    addingFrom.current = null;
    setUser(result.user);
  }, [storeAccounts]);

  const login = useCallback(async (identifier: string, password: string) => {
    const result = await loginRequest(identifier, password);
    typedPassword.current = password;
    if ('otpRequired' in result && result.otpRequired) return result; // the code screen finishes the login
    await startSession(result as LoginResponse);
    return null;
  }, [startSession]);

  const verifyLoginCode = useCallback(async (challengeId: string, otp: string) => {
    await startSession(await verifyRequest(challengeId, otp));
  }, [startSession]);

  const resendLoginCode = useCallback((challengeId: string) => resendRequest(challengeId), []);

  const setOwnPassword = useCallback(async (newPassword: string, currentPassword?: string) => {
    const old = currentPassword || typedPassword.current;
    if (!old) throw new Error('Enter your current (temporary) password');
    await changePasswordRequest(old, newPassword);
    typedPassword.current = null;
    setUser((u) => (u ? { ...u, mustChangePassword: false } : u));
  }, []);

  const logout = useCallback(async () => {
    const tokens = await getTokens();
    await unregisterPushFor().catch(() => {}); // while still signed in as this login
    if (tokens?.refreshToken) {
      await logoutRequest(tokens.refreshToken).catch(() => {});
    }
    if (userRef.current) await forgetChildren(userRef.current.id);
    await afterSignOut();
  }, [afterSignOut]);

  const removeAccount = useCallback(async (userId: string) => {
    const list = await getSavedAccounts();
    const gone = list.find((a) => a.userId === userId);
    if (gone) {
      // its own sign-out, with its own token (this phone stops getting its notifications)
      await unregisterPushFor(gone.accessToken).catch(() => {});
      await logoutRequest(gone.refreshToken).catch(() => {});
    }
    await forgetChildren(userId);
    await storeAccounts(list.filter((a) => a.userId !== userId));
  }, [storeAccounts]);

  const logoutAll = useCallback(async () => {
    for (const a of await getSavedAccounts()) await removeAccount(a.userId);
    await logout();
  }, [removeAccount, logout]);

  const switchAccount = useCallback(async (userId: string, childId?: string) => {
    const list = await getSavedAccounts();
    const target = list.find((a) => a.userId === userId);
    const current = userRef.current;
    const tokens = await getTokens();
    if (!target || !current || !tokens) return;
    // the signed-in login goes back into the kept list, with its latest tokens
    const rest = withAccount(list.filter((a) => a.userId !== userId), { ...describe(current), ...tokens });
    if (!(await activate(target, rest, childId))) {
      // that login's session has ended: stay where we were and say so
      await saveTokens(tokens);
      await storeAccounts(rest.filter((a) => a.userId !== current.id));
      throw new Error(`Your ${target.institutionName || 'other'} login has expired. Add it again to switch to it.`);
    }
  }, [activate, storeAccounts]);

  const startAddAccount = useCallback(async () => {
    const current = userRef.current;
    const tokens = await getTokens();
    if (!current || !tokens) return;
    await storeAccounts(withAccount(await getSavedAccounts(), { ...describe(current), ...tokens }));
    await clearTokens();
    queryClient.clear();
    addingFrom.current = current.id;
    setAddingAccount(true);
    setUser(null); // the sign-in screen, with Cancel
  }, [storeAccounts]);

  const cancelAddAccount = useCallback(async () => {
    setAddingAccount(false);
    const from = addingFrom.current;
    addingFrom.current = null;
    const list = await getSavedAccounts();
    const back = list.find((a) => a.userId === from);
    if (back && (await activate(back, list.filter((a) => a.userId !== from)))) return;
    await afterSignOut();
  }, [activate, afterSignOut]);

  const refreshUser = useCallback(async () => {
    const me = await fetchMe();
    setUser(me);
  }, []);

  const value = useMemo(
    () => ({
      user, isBootstrapping, isAuthenticated: !!user, login, verifyLoginCode, resendLoginCode,
      hasTempPassword: !!typedPassword.current, setOwnPassword, logout, logoutAll, refreshUser,
      accounts, switchAccount, startAddAccount, cancelAddAccount, addingAccount, removeAccount,
    }),
    [user, isBootstrapping, login, verifyLoginCode, resendLoginCode, setOwnPassword, logout, logoutAll, refreshUser,
      accounts, switchAccount, startAddAccount, cancelAddAccount, addingAccount, removeAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
