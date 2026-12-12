import React, { useLayoutEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MoreStackParamList } from '../../../navigation/types';
import { colors, moduleColor, radius, ROLE_LABELS, shadow, spacing, typography } from '../../../constants/theme';
import { Avatar } from '../../../components/Avatar';
import { ModuleGrid, GridItem } from '../../../components/ModuleGrid';
import { SearchField } from '../../../components/SearchField';
import { useModuleLayout } from '../../../navigation/moduleRegistry';
import { useAppModules } from '../../../services/api/appModules';
import { loose } from '../../../navigation/looseNavigation';
import { useAuth } from '../../../store/AuthContext';
import { useOfflineAttendanceQueue } from '../../attendance/offline/useOfflineAttendance';
import { useUnreadCount } from '../../notifications/services/notificationsService';
import { useApprovalsCount } from '../../approvals/services/approvalsService';

type Props = NativeStackScreenProps<MoreStackParamList, 'MoreMenu'>;

// the staff catalog's groups (shared/appModules/catalog.js STAFF_APP_MODULES `group`), in this order
const GROUP_ORDER = ['Teaching', 'Examinations', 'Desks', 'Student Life', 'Communication', 'My Work'];
const GROUP_TITLES: Record<string, string> = { Desks: 'My Desk', 'My Work': 'My Work' };

/** Profile card, a search box, every visible module without a bottom tab as tiles in the catalog's groups,
 * then the account rows and Sign out. */
export function MoreMenuScreen({ navigation }: Props) {
  const { more } = useModuleLayout();
  const { modules } = useAppModules();
  const { user, logout } = useAuth();
  const { waiting } = useOfflineAttendanceQueue();
  const unread = useUnreadCount();
  const approvalsWaiting = useApprovalsCount(more.some((m) => m.key === 'approvals')); // badge on the My Approvals tile
  const [query, setQuery] = useState('');
  const fullName = [user?.staff?.firstName, user?.staff?.lastName].filter(Boolean).join(' ').trim();
  const name = fullName || user?.staff?.designation || user?.email || 'My account';

  const groups = useMemo(() => {
    const groupOf = new Map((modules || []).map((m) => [m.key, m.group]));
    const q = query.trim().toLowerCase();
    const by = new Map<string, GridItem[]>();
    more
      .filter((m) => !q || m.label.toLowerCase().includes(q))
      .forEach((m) => {
        const g = m.driverOnly ? 'My Work' : groupOf.get(m.key) || 'My Work';
        if (!by.has(g)) by.set(g, []);
        by.get(g)!.push({ id: m.screen, label: m.label, icon: m.icon, tint: moduleColor(m.accent), badge: m.key === 'approvals' && approvalsWaiting > 0 ? approvalsWaiting : undefined, onPress: () => loose(navigation).navigate(m.screen) });
      });
    const rank = (g: string) => (GROUP_ORDER.includes(g) ? GROUP_ORDER.indexOf(g) : GROUP_ORDER.length);
    return [...by.entries()].sort(([a], [b]) => rank(a) - rank(b));
  }, [more, modules, query, navigation, approvalsWaiting]);

  const confirmLogout = () =>
    Alert.alert(
      waiting ? `${waiting} attendance not sent yet` : 'Sign out?',
      waiting
        ? 'Attendance saved with no internet has not reached the school yet. It stays on this phone and is sent the next time you sign in here — better: connect to the internet first, open Attendance and press Send now.'
        : 'You will need to sign in again to use the app.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: logout },
      ],
    );

  // a Sign out button at the top-right of the header (the one at the bottom of the list stays)
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable onPress={confirmLogout} style={styles.headerLogout} accessibilityRole="button" accessibilityLabel="Sign out" hitSlop={8} android_ripple={{ color: '#FECACA', borderless: true, radius: 22 }}>
          <Icon name="logout" size={20} color={colors.danger} />
        </Pressable>
      ),
    });
  }); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TouchableOpacity style={styles.profile} onPress={() => navigation.navigate('Profile')} accessibilityRole="button" activeOpacity={0.85}>
        <Avatar name={name} size={52} />
        <View style={styles.profileText}>
          <Text style={styles.profileName} numberOfLines={1}>{name}</Text>
          <Text style={styles.profileMeta} numberOfLines={1}>
            {[user ? ROLE_LABELS[user.role] ?? user.role : null, user?.staff?.employeeCode].filter(Boolean).join(' · ')}
          </Text>
          <Text style={styles.profileLink}>View profile</Text>
        </View>
        <Icon name="chevron-right" size={24} color={colors.textSecondary} />
      </TouchableOpacity>

      <View style={styles.search}>
        <SearchField value={query} onChangeText={setQuery} placeholder="Search features" />
      </View>

      {groups.map(([g, items]) => <ModuleGrid key={g} title={GROUP_TITLES[g] || g} items={items} />)}
      {query && groups.length === 0 ? <Text style={styles.noMatch}>Nothing matches “{query}”.</Text> : null}

      <Text style={styles.sectionTitle}>ACCOUNT</Text>
      <View style={styles.group}>
        <Row label="Notifications" icon="notifications" accent={moduleColor('notifications')} badge={unread} onPress={() => navigation.navigate('Notifications')} />
        <Row label="Profile" icon="person" accent={moduleColor('profile')} onPress={() => navigation.navigate('Profile')} last />
      </View>

      <Pressable style={styles.logout} onPress={confirmLogout} accessibilityRole="button" android_ripple={{ color: '#FECACA' }}>
        <Icon name="logout" size={20} color={colors.danger} />
        <Text style={styles.logoutText}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}

function Row({ label, icon, accent, badge, onPress, last }: { label: string; icon: string; accent: { solid: string; soft: string }; badge?: number; onPress: () => void; last?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[styles.row, !last && styles.rowDivider]} android_ripple={{ color: colors.surfaceMuted }}>
      <View style={[styles.rowIcon, { backgroundColor: accent.soft }]}>
        <Icon name={icon} size={20} color={accent.solid} />
      </View>
      <Text style={styles.rowLabel}>{label}</Text>
      {badge ? <View style={styles.countPill}><Text style={styles.countText}>{badge > 99 ? '99+' : badge}</Text></View> : null}
      <Icon name="chevron-right" size={22} color={colors.disabled} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  profile: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, ...shadow(1) },
  profileText: { flex: 1, marginLeft: spacing.md },
  headerLogout: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.dangerLight, alignItems: 'center', justifyContent: 'center' },
  profileName: { ...typography.h3, fontWeight: '700', color: colors.textPrimary },
  profileMeta: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  profileLink: { ...typography.caption, fontWeight: '700', color: colors.primary, marginTop: spacing.xs },
  search: { marginTop: spacing.md },
  noMatch: { ...typography.body, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.lg },
  sectionTitle: { ...typography.overline, color: colors.textSecondary, marginTop: spacing.lg, marginBottom: spacing.sm, marginLeft: spacing.xs },
  group: { backgroundColor: colors.surface, borderRadius: radius.lg, overflow: 'hidden', ...shadow(1) },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm + 4, paddingHorizontal: spacing.md, minHeight: 56 },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowIcon: { width: 38, height: 38, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { ...typography.body, fontWeight: '600', color: colors.textPrimary, flex: 1, marginLeft: spacing.md },
  countPill: { minWidth: 24, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', marginRight: spacing.xs },
  countText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  logout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: spacing.lg, minHeight: 52, borderRadius: radius.lg, backgroundColor: colors.dangerLight, overflow: 'hidden' },
  logoutText: { ...typography.h3, color: colors.danger, marginLeft: spacing.sm },
});
