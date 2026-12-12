import { unregisterDeviceToken } from '../modules/notifications/services/notificationsService';

/** this phone's push token, once usePushRegistration has registered it */
let pushToken: string | null = null;

export function setPushToken(token: string): void {
  pushToken = token;
}

/** Stops this phone getting notifications for one login — the signed-in one, or (with its own access token)
 * another login kept on the phone. Called by AuthContext when a login is signed out. */
export async function unregisterPushFor(accessToken?: string): Promise<void> {
  if (pushToken) await unregisterDeviceToken(pushToken, accessToken);
}
