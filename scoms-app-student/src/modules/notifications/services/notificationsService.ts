import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../../../services/api/client';
import { queryKeys } from '../../../services/api/queryKeys';
import { ApiEnvelope } from '../../../types/api';

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: string;
  link?: string | null;
  isRead: boolean;
  createdAt: string;
}

export async function fetchNotifications(limit = 30): Promise<NotificationItem[]> {
  const { data } = await apiClient.get<ApiEnvelope<NotificationItem[]>>('/notifications', {
    params: { limit },
  });
  return data.data;
}

export async function fetchUnreadCount(): Promise<number> {
  const { data } = await apiClient.get<ApiEnvelope<{ count: number }>>('/notifications/unread-count');
  return data.data.count;
}

/** Unread notifications — the badge on the More tab. Under notificationsAll, so reading them updates it. */
export function useUnreadCount(): number {
  const { data } = useQuery({
    queryKey: [...queryKeys.notificationsAll, 'unread'],
    queryFn: fetchUnreadCount,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  return data ?? 0;
}

export async function markNotificationRead(id: string) {
  await apiClient.patch(`/notifications/${id}/read`);
}

export async function markAllNotificationsRead() {
  await apiClient.patch('/notifications/read-all');
}

/** 'Send me a test notification': in the list + a push to this account's phones. */
export async function sendTestPush(): Promise<{ pushConfigured: boolean; devices: number; message: string }> {
  const { data } = await apiClient.post<ApiEnvelope<{ pushConfigured: boolean; devices: number }>>('/notifications/test-push');
  return { ...data.data, message: (data as { message?: string }).message || '' };
}

export type DevicePlatform = 'ANDROID' | 'IOS';

/** `shared` = this phone also keeps other logins of the same person (Switch profile): stay registered for them too */
export async function registerDeviceToken(token: string, platform: DevicePlatform, shared = false) {
  await apiClient.post('/notifications/device-token', { token, platform, shared });
}

/** `accessToken` = sign out another kept login's registration, with that login's own token */
export async function unregisterDeviceToken(token: string, accessToken?: string) {
  await apiClient.delete('/notifications/device-token', {
    data: { token },
    ...(accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {}),
  });
}
