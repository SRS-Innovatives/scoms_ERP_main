import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { getApp } from '@react-native-firebase/app';
import { getInitialNotification, getMessaging, onMessage, onNotificationOpenedApp } from '@react-native-firebase/messaging';
import { colors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { queryKeys } from '../../../services/api/queryKeys';
import { useModuleLayout } from '../../../navigation/moduleRegistry';
import { openLink } from './openLink';

interface Banner { title: string; body: string; link: string | null }

/**
 * Push notifications while signed in (mount once, inside the navigator's providers):
 *   - tapped in the phone's notification bar (app in the background, or closed) → opens its screen;
 *   - arriving while the app is open → a banner at the top (tap to open) and the bell / lists refresh.
 * Does nothing until Firebase is set up for the app (google-services.json) — getApp() then throws.
 */
export function PushHandler() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const layout = useModuleLayout();
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const [banner, setBanner] = useState<Banner | null>(null);
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let messaging: ReturnType<typeof getMessaging>;
    try {
      messaging = getMessaging(getApp());
    } catch {
      return undefined; // Firebase not set up in this build
    }
    // the navigator may not be ready yet when the app was opened by tapping a notification
    const open = (link: string | null, tries = 0) => {
      if (!openLink(link, layoutRef.current) && tries < 20) setTimeout(() => open(link, tries + 1), 250);
    };
    const linkOf = (m: any): string | null => (m?.data?.link ? String(m.data.link) : null);
    getInitialNotification(messaging).then((m) => { if (m) open(linkOf(m)); }).catch(() => {});
    const offOpened = onNotificationOpenedApp(messaging, (m) => open(linkOf(m)));
    const offMessage = onMessage(messaging, (m) => {
      qc.invalidateQueries({ queryKey: queryKeys.notificationsAll });
      qc.invalidateQueries({ queryKey: queryKeys.dashboardAll });
      setBanner({ title: m.notification?.title || 'SCOMS', body: m.notification?.body || '', link: linkOf(m) });
    });
    return () => { offOpened(); offMessage(); };
  }, [qc]);

  useEffect(() => {
    if (!banner) return undefined;
    Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    const t = setTimeout(() => setBanner(null), 6000);
    return () => clearTimeout(t);
  }, [banner, fade]);

  if (!banner) return null;
  return (
    <Animated.View style={[styles.wrap, { top: insets.top + spacing.sm, opacity: fade }]} pointerEvents="box-none">
      <TouchableOpacity
        style={styles.banner}
        activeOpacity={0.9}
        onPress={() => { const l = banner.link; setBanner(null); openLink(l, layoutRef.current); }}
        accessibilityRole="button"
        accessibilityLabel={`${banner.title}. ${banner.body}`}
      >
        <View style={styles.icon}><Icon name="notifications-active" size={20} color={colors.primary} /></View>
        <View style={styles.flex}>
          <Text style={styles.title} numberOfLines={1}>{banner.title}</Text>
          {banner.body ? <Text style={styles.body} numberOfLines={2}>{banner.body}</Text> : null}
        </View>
        <TouchableOpacity onPress={() => setBanner(null)} hitSlop={10} accessibilityLabel="Dismiss">
          <Icon name="close" size={18} color={colors.textSecondary} />
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: spacing.sm, right: spacing.sm, zIndex: 1000 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.sm + 4, ...shadow(3) },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  title: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  body: { ...typography.caption, color: colors.textSecondary, marginTop: 1 },
});
