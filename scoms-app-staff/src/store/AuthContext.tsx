import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { clearTokens, getTokens, saveTokens } from '../utils/secureStorage';
import { stopSharing } from '../modules/driver/services/driverService';
import { clearSavedLists } from '../modules/attendance/offline/offlineAttendance';
import { setSessionExpiredHandler } from '../services/api/client';
import { queryClient } from '../services/api/queryClient';
import { changePassword as changePasswordRequest, fetchMe, login as loginRequest, logout as logoutRequest, resendLoginCode as resendRequest, verifyLoginCode as verifyRequest } from '../modules/auth/services/authService';
import { AuthUser, LoginChallenge, LoginResponse } from '../types/auth';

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
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  // the password typed at this login (kept in memory only, for "set your own password" right after a temporary one)
  const typedPassword = useRef<string | null>(null);

  const forceLogout = useCallback(async () => {
    await clearTokens();
    setUser(null);
    queryClient.clear(); // next account on this device never sees this one's cached data
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(forceLogout);
  }, [forceLogout]);

  useEffect(() => {
    (async () => {
      const tokens = await getTokens();
      if (tokens?.accessToken) {
        try {
          const me = await fetchMe();
          setUser(me);
        } catch {
          await clearTokens();
        }
      }
      setIsBootstrapping(false);
    })();
  }, []);

  const startSession = useCallback(async (result: LoginResponse) => {
    await saveTokens({ accessToken: result.accessToken, refreshToken: result.refreshToken });
    if (!result.user.mustChangePassword) typedPassword.current = null;
    setUser(result.user);
  }, []);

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
    await stopSharing(); // a driver signing out stops sharing the bus position
    if (user?.id) await clearSavedLists(user.id); // no student lists left on a shared phone (waiting attendance stays)
    const tokens = await getTokens();
    if (tokens?.refreshToken) {
      await logoutRequest(tokens.refreshToken).catch(() => {});
    }
    await clearTokens();
    typedPassword.current = null;
    setUser(null);
    queryClient.clear(); // next account on this device never sees this one's cached data
  }, [user?.id]);

  const refreshUser = useCallback(async () => {
    const me = await fetchMe();
    setUser(me);
  }, []);

  const value = useMemo(
    () => ({
      user, isBootstrapping, isAuthenticated: !!user, login, verifyLoginCode, resendLoginCode,
      hasTempPassword: !!typedPassword.current, setOwnPassword, logout, refreshUser,
    }),
    [user, isBootstrapping, login, verifyLoginCode, resendLoginCode, setOwnPassword, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
