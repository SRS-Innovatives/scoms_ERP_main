import { useEffect } from 'react';
import { Platform, PermissionsAndroid } from 'react-native';
import { getApp } from '@react-native-firebase/app';
import { getMessaging, getToken, requestPermission, onTokenRefresh } from '@react-native-firebase/messaging';
import { useAuth } from '../store/AuthContext';
import { registerDeviceToken } from '../modules/notifications/services/notificationsService';
import { setPushToken } from '../services/pushToken';

/**
 * Registers this device for push notifications for the signed-in login — nothing here decides whether a
 * push actually gets sent; the backend independently owns that (see scoms-app-backend's pushNotifications
 * module). Safe to mount once near the app root: it no-ops until authenticated.
 *
 * Registers again whenever the signed-in login changes (Switch profile). When the phone keeps other logins
 * of the same person, the registration is `shared`: the phone stays registered for them too, so a parent
 * with children in two schools gets both schools' notifications. Signing out unregisters (AuthContext).
 *
 * Uses @react-native-firebase/messaging's modular API (getMessaging/getToken/...),
 * not the deprecated namespaced messaging() default export.
 */
export function usePushRegistration(): void {
  const { user, accounts } = useAuth();
  const userId = user?.id ?? null;
  const shared = accounts.length > 0;

  useEffect(() => {
    if (!userId) return;

    let unsubscribeTokenRefresh: (() => void) | undefined;
    let cancelled = false;

    const register = async (token: string) => {
      if (cancelled) return;
      try {
        await registerDeviceToken(token, Platform.OS === 'ios' ? 'IOS' : 'ANDROID', shared);
        setPushToken(token);
      } catch {
        // best-effort — a failed registration just means this device won't get
        // pushes until the next successful attempt (e.g. next app open)
      }
    };

    (async () => {
      try {
        const messaging = getMessaging(getApp());

        if (Platform.OS === 'android' && Platform.Version >= 33) {
          await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        }
        await requestPermission(messaging);

        const token = await getToken(messaging);
        await register(token);

        unsubscribeTokenRefresh = onTokenRefresh(messaging, register);
      } catch {
        // permission denied or FCM unavailable — app still works without push
      }
    })();

    return () => {
      cancelled = true;
      unsubscribeTokenRefresh?.();
    };
  }, [userId, shared]);
}
