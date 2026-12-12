import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useParent } from '../../../store/ParentContext';
import { useAuth } from '../../../store/AuthContext';
import { Avatar } from '../../../components/Avatar';
import { colors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { childClassLabel, childName } from '../services/parentService';
import { ChildSummary, getRememberedChildren, SavedAccount } from '../../../utils/accountStore';

/**
 * Switch profile — every child this parent can see on this phone, grouped by school: the children of the
 * signed-in parent login, then those of any other parent login kept on the phone (a parent with children in
 * two schools has one parent account per school). Picking a child of the same school only changes the child;
 * picking one in another school opens that school's login (AuthContext.switchAccount). "Add another school
 * account" signs in to one more. Mounted once at the root, opened from the header chip or the More screen.
 */
export function ChildSwitcherSheet() {
  const { switcherOpen, closeSwitcher, children, activeChild, selectChild } = useParent();
  const { user, accounts, switchAccount, startAddAccount, removeAccount } = useAuth();
  const insets = useSafeAreaInsets();
  const [others, setOthers] = useState<{ account: SavedAccount; children: ChildSummary[] }[]>([]);
  const [busy, setBusy] = useState<string | null>(null); // the row being opened

  // the other logins' children, as remembered the last time each was open
  useEffect(() => {
    if (!switcherOpen) return;
    let cancelled = false;
    Promise.all(accounts.map(async (account) => ({ account, children: await getRememberedChildren(account.userId) })))
      .then((list) => { if (!cancelled) setOthers(list); });
    return () => { cancelled = true; };
  }, [switcherOpen, accounts]);

  const openOther = async (account: SavedAccount, childId?: string) => {
    setBusy(childId || account.userId);
    try {
      await switchAccount(account.userId, childId);
      closeSwitcher();
    } catch (err: any) {
      Alert.alert('Could not switch', err?.message || 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const confirmRemove = (account: SavedAccount) =>
    Alert.alert(
      'Remove this account?',
      `${account.institutionName || 'This school'} will be signed out on this phone. You can add it again any time.`,
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => removeAccount(account.userId) }],
    );

  const addAccount = () => {
    closeSwitcher();
    startAddAccount();
  };

  return (
    <Modal visible={switcherOpen} transparent animationType="slide" onRequestClose={closeSwitcher}>
      <Pressable style={styles.backdrop} onPress={closeSwitcher} accessibilityLabel="Close switch profile" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]}>
        <View style={styles.handle} />
        <Text style={styles.title}>Switch profile</Text>
        <Text style={styles.subtitle}>Everything in the app will show the child you pick.</Text>
        <ScrollView style={styles.list}>
          <SchoolHeader name={user?.institution?.name || user?.institutionName || 'This school'} current />
          {children.map((c) => (
            <ChildRow
              key={c.id}
              name={childName(c)}
              meta={childClassLabel(c) || 'Class not assigned'}
              active={c.id === activeChild?.id}
              onPress={() => selectChild(c.id)}
            />
          ))}

          {others.map(({ account, children: kids }) => (
            <View key={account.userId}>
              <SchoolHeader name={account.institutionName || 'Another school'} onRemove={() => confirmRemove(account)} />
              {kids.length ? kids.map((k) => (
                <ChildRow key={k.id} name={k.name} meta={k.classLabel || 'Class not assigned'} loading={busy === k.id} onPress={() => openOther(account, k.id)} />
              )) : (
                <ChildRow name={account.name} meta="Tap to open" loading={busy === account.userId} onPress={() => openOther(account)} />
              )}
            </View>
          ))}
        </ScrollView>

        <TouchableOpacity style={styles.add} onPress={addAccount} activeOpacity={0.85} accessibilityRole="button">
          <Icon name="add-circle-outline" size={22} color={colors.parent} />
          <Text style={styles.addText}>Add another school account</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

function SchoolHeader({ name, current, onRemove }: { name: string; current?: boolean; onRemove?: () => void }) {
  return (
    <View style={styles.school}>
      <Icon name="school" size={16} color={colors.textSecondary} />
      <Text style={styles.schoolName} numberOfLines={1}>{name}</Text>
      {current ? <Text style={styles.currentTag}>Signed in</Text> : null}
      {onRemove ? (
        <TouchableOpacity onPress={onRemove} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${name}`}>
          <Text style={styles.remove}>Remove</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function ChildRow({ name, meta, active, loading, onPress }: { name: string; meta: string; active?: boolean; loading?: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={loading}
      activeOpacity={0.85}
      style={[styles.row, active && styles.rowActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
    >
      <Avatar name={name} size={48} />
      <View style={styles.rowText}>
        <Text style={styles.name} numberOfLines={1}>{name}</Text>
        <Text style={styles.meta} numberOfLines={1}>{meta}</Text>
      </View>
      {loading ? (
        <ActivityIndicator color={colors.parent} />
      ) : active ? (
        <View style={styles.activeBadge}>
          <Icon name="check" size={16} color="#fff" />
        </View>
      ) : (
        <Icon name="chevron-right" size={24} color={colors.textSecondary} />
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.45)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    maxHeight: '80%',
    ...shadow(3),
  },
  handle: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: spacing.md },
  title: { ...typography.h2, color: colors.textPrimary },
  subtitle: { ...typography.caption, color: colors.textSecondary, marginTop: 2, marginBottom: spacing.sm },
  list: { flexGrow: 0 },
  school: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm, marginBottom: spacing.sm, gap: 6 },
  schoolName: { ...typography.overline, color: colors.textSecondary, flex: 1 },
  currentTag: { fontSize: 11, fontWeight: '700', color: colors.parent, backgroundColor: colors.parentLight, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, overflow: 'hidden' },
  remove: { fontSize: 12, fontWeight: '700', color: colors.danger },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    borderRadius: radius.lg,
    marginBottom: spacing.sm,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  rowActive: { backgroundColor: colors.parentLight, borderColor: colors.parent },
  rowText: { flex: 1, marginLeft: spacing.md },
  name: { ...typography.h3, color: colors.textPrimary },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  activeBadge: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.parent, alignItems: 'center', justifyContent: 'center' },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
    minHeight: 52,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.parent,
  },
  addText: { color: colors.parent, fontWeight: '700', fontSize: 15 },
});
