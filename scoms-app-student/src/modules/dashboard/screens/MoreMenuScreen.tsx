import React, { useLayoutEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MoreStackParamList } from '../../../navigation/types';
import { useModuleLayout } from '../../../navigation/moduleRegistry';
import { useAppModules } from '../../../store/AppModulesContext';
import { useParent } from '../../../store/ParentContext';
import { useAuth } from '../../../store/AuthContext';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { Avatar } from '../../../components/Avatar';
import { ModuleGrid, GridItem } from '../../../components/ModuleGrid';
import { SearchField } from '../../../components/SearchField';
import { useUnreadCount } from '../../notifications/services/notificationsService';
import { childClassLabel, childName } from '../../parent/services/parentService';
import { ChildHeaderChip } from '../../parent/components/ChildHeaderChip';

type Props = NativeStackScreenProps<MoreStackParamList, 'MoreMenu'>;
type Screen = Exclude<keyof MoreStackParamList, 'MoreMenu'>;

// the order the school's module groups are shown in (shared/appModules/catalog.js `group`)
const GROUP_ORDER = ['Parent Corner', 'Academics', 'Examinations', 'Fees', 'Communication', 'Campus', 'Services', 'Career'];

/**
 * More: a search box, every module without a bottom tab as tiles grouped like the school's catalog
 * (Academics, Examinations, Fees …), then the account rows and Sign out.
 */
export function MoreMenuScreen({ navigation }: Props) {
  const { more } = useModuleLayout();
  const { modules } = useAppModules();
  const { isParent, activeChild, openSwitcher } = useParent();
  const { user, logout, logoutAll, accounts } = useAuth();
  const unread = useUnreadCount();
  const [query, setQuery] = useState('');
  const accent = isParent ? colors.parent : colors.primary;

  // With ~30 screens in the stack, TypeScript can no longer resolve navigate()'s overloads for a union of
  // screen names. Every name here comes from the typed registry, so the loosely-typed call is safe.
  const go = (screen: Screen) => (navigation as unknown as { navigate: (name: string) => void }).navigate(screen);

  const groups = useMemo(() => {
    const groupOf = new Map(modules.map((m) => [m.key, m.group]));
    const q = query.trim().toLowerCase();
    const by = new Map<string, GridItem[]>();
    more
      .filter((m) => !q || m.label.toLowerCase().includes(q))
      .forEach((m) => {
        const g = m.section === 'parent' ? 'Parent Corner' : groupOf.get(m.key) || 'More';
        if (!by.has(g)) by.set(g, []);
        by.get(g)!.push({ id: m.screen, label: m.label, icon: m.icon, tint: moduleColors[m.key] ?? moduleColors.profile, onPress: () => go(m.screen as Screen) });
      });
    const rank = (g: string) => (GROUP_ORDER.includes(g) ? GROUP_ORDER.indexOf(g) : GROUP_ORDER.length);
    return [...by.entries()].sort(([a], [b]) => rank(a) - rank(b));
  }, [more, modules, query]); // eslint-disable-line react-hooks/exhaustive-deps

  // with logins of other schools kept on the phone (Switch profile): this school only, or all of them
  const confirmLogout = () => (accounts.length
    ? Alert.alert('Sign out?', `You are also signed in to ${accounts.length === 1 ? 'another school' : `${accounts.length} other schools`} on this phone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'All schools', style: 'destructive', onPress: logoutAll },
      { text: 'This school only', onPress: logout },
    ])
    : Alert.alert('Sign out?', 'You will need to sign in again to use the app.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: logout },
    ]));
  const name = isParent ? 'My account' : user?.student ? `${user.student.firstName} ${user.student.lastName}`.trim() : 'My profile';

  // top-right of the header: the child chip (Parent View) and a Sign out button
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerRight}>
          <ChildHeaderChip />
          <Pressable onPress={confirmLogout} style={styles.headerLogout} accessibilityRole="button" accessibilityLabel="Sign out" hitSlop={8} android_ripple={{ color: '#FECACA', borderless: true, radius: 22 }}>
            <Icon name="logout" size={20} color={colors.danger} />
          </Pressable>
        </View>
      ),
    });
  }); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TouchableOpacity style={styles.profile} onPress={() => go('Profile')} accessibilityRole="button" activeOpacity={0.85}>
        <Avatar name={name} size={52} />
        <View style={styles.flex}>
          <Text style={styles.profileName} numberOfLines={1}>{name}</Text>
          <Text style={styles.profileMeta} numberOfLines={1}>{user?.institution?.name}</Text>
          <Text style={[styles.profileLink, { color: accent }]}>{isParent ? 'View my account' : 'View profile'}</Text>
        </View>
        <Icon name="chevron-right" size={24} color={colors.textSecondary} />
      </TouchableOpacity>

      {isParent && activeChild ? (
        <TouchableOpacity activeOpacity={0.85} onPress={openSwitcher} style={styles.childBanner} accessibilityRole="button" accessibilityLabel="Switch profile">
          <Avatar name={childName(activeChild)} size={40} ring />
          <View style={styles.flex}>
            <Text style={styles.bannerOverline}>VIEWING</Text>
            <Text style={styles.bannerName}>{childName(activeChild)}</Text>
            <Text style={styles.bannerMeta}>{childClassLabel(activeChild)}</Text>
          </View>
          <View style={styles.bannerSwitch}><Icon name="swap-horiz" size={18} color={colors.parent} /></View>
        </TouchableOpacity>
      ) : null}

      <View style={styles.search}>
        <SearchField value={query} onChangeText={setQuery} placeholder="Search features" />
      </View>

      {groups.map(([g, items]) => <ModuleGrid key={g} title={g} items={items} />)}
      {query && groups.length === 0 ? <Text style={styles.noMatch}>Nothing matches “{query}”.</Text> : null}

      <Text style={styles.section}>ACCOUNT</Text>
      <View style={styles.group}>
        {isParent ? <Row icon="swap-horiz" tint={moduleColors.profile} label="Switch profile" onPress={openSwitcher} /> : null}
        <Row icon="notifications" tint={moduleColors.notifications} label="Notifications" badge={unread} onPress={() => go('Notifications')} />
        <Row icon="person" tint={moduleColors.profile} label={isParent ? 'My Account' : 'My Profile'} onPress={() => go('Profile')} last />
      </View>

      <Pressable style={styles.logout} onPress={confirmLogout} accessibilityRole="button" android_ripple={{ color: '#FECACA' }}>
        <Icon name="logout" size={20} color={colors.danger} />
        <Text style={styles.logoutText}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}

function Row({ icon, tint, label, badge, onPress, last }: { icon: string; tint: { solid: string; soft: string }; label: string; badge?: number; onPress: () => void; last?: boolean }) {
  return (
    <Pressable onPress={onPress} style={[styles.row, !last && styles.divider]} android_ripple={{ color: colors.surfaceMuted }} accessibilityRole="button">
      <View style={[styles.iconChip, { backgroundColor: tint.soft }]}><Icon name={icon} size={20} color={tint.solid} /></View>
      <Text style={styles.label}>{label}</Text>
      {badge ? <View style={styles.countPill}><Text style={styles.countText}>{badge > 99 ? '99+' : badge}</Text></View> : null}
      <Icon name="chevron-right" size={22} color={colors.disabled} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  flex: { flex: 1, marginLeft: spacing.md },
  headerRight: { flexDirection: 'row', alignItems: 'center' },
  headerLogout: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.dangerLight, alignItems: 'center', justifyContent: 'center', marginLeft: spacing.sm },
  profile: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, ...shadow(1) },
  profileName: { ...typography.h3, fontWeight: '700', color: colors.textPrimary },
  profileMeta: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  profileLink: { ...typography.caption, fontWeight: '700', marginTop: spacing.xs },
  childBanner: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.parent, borderRadius: radius.lg, padding: spacing.md, marginTop: spacing.sm, ...shadow(2) },
  bannerOverline: { ...typography.overline, color: colors.textOnDarkMuted },
  bannerName: { ...typography.h3, color: '#fff' },
  bannerMeta: { ...typography.caption, color: colors.textOnDarkMuted },
  bannerSwitch: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  search: { marginTop: spacing.md },
  noMatch: { ...typography.body, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.lg },
  section: { ...typography.overline, color: colors.textSecondary, marginTop: spacing.lg, marginBottom: spacing.sm, marginLeft: spacing.xs },
  group: { backgroundColor: colors.surface, borderRadius: radius.lg, overflow: 'hidden', ...shadow(1) },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm + 4, paddingHorizontal: spacing.md, minHeight: 56 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  iconChip: { width: 38, height: 38, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  label: { ...typography.body, fontWeight: '600', color: colors.textPrimary, flex: 1, marginLeft: spacing.md },
  countPill: { minWidth: 24, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', marginRight: spacing.xs },
  countText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  logout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: spacing.lg, minHeight: 52, borderRadius: radius.lg, backgroundColor: colors.dangerLight, overflow: 'hidden' },
  logoutText: { color: colors.danger, fontWeight: '700', fontSize: 15, marginLeft: spacing.sm },
});
