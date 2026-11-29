import React, { useMemo, useState } from 'react';
import { Alert, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { useParent } from '../../../store/ParentContext';
import { queryKeys } from '../../../services/api/queryKeys';
import { Club, CampusEvent, fetchClubs, fetchEvents, joinClub, registerForEvent } from '../services/campusService';

const tint = moduleColors.events_clubs;
type Tab = 'events' | 'clubs';

const month = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { month: 'short' }).toUpperCase();
const dayNum = (iso: string) => new Date(iso).getDate();
const time = (iso: string) => {
  const d = new Date(iso);
  // events saved as a plain date carry 00:00 — only show a time when one was set
  return d.getHours() === 0 && d.getMinutes() === 0 ? null : d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
};
/** Calendar date of the event is today or later → still open. */
const isUpcoming = (iso: string) => {
  const d = new Date(iso);
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
  return end > Date.now();
};

function ActionButton({ label, busy, onPress }: { label: string; busy: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={busy} style={[styles.action, busy && styles.actionBusy]} accessibilityRole="button">
      <Text style={styles.actionText}>{busy ? 'Please wait…' : label}</Text>
    </TouchableOpacity>
  );
}

function Done({ text }: { text: string }) {
  return (
    <View style={styles.done}>
      <Icon name="check-circle" size={16} color={colors.success} />
      <Text style={styles.doneText}>{text}</Text>
    </View>
  );
}

function EventsList({ canAct }: { canAct: boolean }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: queryKeys.events, queryFn: fetchEvents });
  const [busyId, setBusyId] = useState<string | null>(null);

  const register = useMutation({
    mutationFn: registerForEvent,
    onMutate: (id: string) => setBusyId(id),
    onSuccess: (message, id) => {
      // show it straight away, then let the next refresh confirm
      queryClient.setQueryData<CampusEvent[]>(queryKeys.events, (old) => old?.map((e) => (e.id === id ? { ...e, isRegistered: true } : e)));
      Alert.alert('Registered', message);
    },
    onError: (err: any) => Alert.alert('Could not register', err?.response?.data?.message || 'Please try again.'),
    onSettled: () => setBusyId(null),
  });

  const { upcoming, past } = useMemo(() => {
    const all = q.data ?? [];
    return {
      upcoming: all.filter((e) => isUpcoming(e.eventDate)),
      past: all.filter((e) => !isUpcoming(e.eventDate)).reverse(), // most recent first
    };
  }, [q.data]);
  const rows = useMemo(() => [...upcoming, ...past.slice(0, 10)], [upcoming, past]);

  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <FlatList
      contentContainerStyle={styles.content}
      data={rows}
      keyExtractor={(e) => e.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListEmptyComponent={<EmptyView title="No events" message="Upcoming school events will appear here." />}
      renderItem={({ item }) => {
        const open = isUpcoming(item.eventDate);
        const at = time(item.eventDate);
        return (
          <View style={[styles.card, !open && styles.cardPast]}>
            <View style={[styles.dateBox, { backgroundColor: open ? tint.soft : colors.surfaceMuted }]}>
              <Text style={[styles.dateMonth, { color: open ? tint.solid : colors.textSecondary }]}>{month(item.eventDate)}</Text>
              <Text style={[styles.dateDay, { color: open ? tint.solid : colors.textSecondary }]}>{dayNum(item.eventDate)}</Text>
            </View>
            <View style={styles.body}>
              <Text style={styles.title}>{item.title}</Text>
              {item.venue || at ? (
                <View style={styles.metaRow}>
                  <Icon name={item.venue ? 'place' : 'schedule'} size={14} color={colors.textSecondary} />
                  <Text style={styles.meta} numberOfLines={1}>{[item.venue, at].filter(Boolean).join(' · ')}</Text>
                </View>
              ) : null}
              {item.description ? <Text style={styles.desc} numberOfLines={3}>{item.description}</Text> : null}
              <View style={styles.footer}>
                {item.isRegistered ? (
                  <Done text={canAct ? 'You are registered' : 'Registered'} />
                ) : !open ? (
                  <Text style={styles.closed}>Event over</Text>
                ) : canAct ? (
                  <ActionButton label="Register" busy={busyId === item.id} onPress={() => register.mutate(item.id)} />
                ) : (
                  <Text style={styles.closed}>Not registered</Text>
                )}
              </View>
            </View>
          </View>
        );
      }}
    />
  );
}

function ClubsList({ canAct }: { canAct: boolean }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: queryKeys.clubs, queryFn: fetchClubs });
  const [busyId, setBusyId] = useState<string | null>(null);

  const join = useMutation({
    mutationFn: joinClub,
    onMutate: (id: string) => setBusyId(id),
    onSuccess: (message, id) => {
      queryClient.setQueryData<Club[]>(queryKeys.clubs, (old) =>
        old?.map((c) => (c.id === id ? { ...c, isMember: true, _count: { members: c._count.members + 1 } } : c)));
      Alert.alert('Joined', message);
    },
    onError: (err: any) => Alert.alert('Could not join', err?.response?.data?.message || 'Please try again.'),
    onSettled: () => setBusyId(null),
  });

  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <FlatList
      contentContainerStyle={styles.content}
      data={q.data}
      keyExtractor={(c) => c.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListEmptyComponent={<EmptyView title="No clubs" message="School clubs and societies will appear here." />}
      renderItem={({ item }) => (
        <View style={styles.card}>
          <View style={[styles.dateBox, { backgroundColor: tint.soft }]}>
            <Icon name="groups" size={26} color={tint.solid} />
          </View>
          <View style={styles.body}>
            <Text style={styles.title}>{item.name}</Text>
            <Text style={styles.meta}>
              {item._count.members} member{item._count.members === 1 ? '' : 's'}{item.inchargeName ? ` · ${item.inchargeName}` : ''}
            </Text>
            {item.description ? <Text style={styles.desc} numberOfLines={3}>{item.description}</Text> : null}
            <View style={styles.footer}>
              {item.isMember ? (
                <Done text={canAct ? 'You are a member' : 'Member'} />
              ) : canAct ? (
                <ActionButton label="Join club" busy={busyId === item.id} onPress={() => join.mutate(item.id)} />
              ) : (
                <Text style={styles.closed}>Not a member</Text>
              )}
            </View>
          </View>
        </View>
      )}
    />
  );
}

/** School events and clubs. A parent sees them and the child's status; only the student can register or join. */
export function EventsClubsScreen() {
  const { isParent } = useParent();
  const [tab, setTab] = useState<Tab>('events');
  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        {(['events', 'clubs'] as Tab[]).map((t) => {
          const on = tab === t;
          return (
            <TouchableOpacity key={t} onPress={() => setTab(t)} style={[styles.tab, on && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
              <Text style={[styles.tabText, on && styles.tabTextOn]}>{t === 'events' ? 'Events' : 'Clubs'}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {tab === 'events' ? <EventsList canAct={!isParent} /> : <ClubsList canAct={!isParent} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  tabs: { flexDirection: 'row', margin: spacing.md, marginBottom: 0, backgroundColor: colors.surfaceMuted, borderRadius: radius.lg, padding: 4 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radius.md },
  tabOn: { backgroundColor: colors.surface, ...shadow(1) },
  tabText: { ...typography.body, fontWeight: '700', color: colors.textSecondary },
  tabTextOn: { color: tint.solid },
  content: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  card: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  cardPast: { opacity: 0.7 },
  dateBox: { width: 54, height: 58, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  dateMonth: { ...typography.overline },
  dateDay: { ...typography.h2 },
  body: { flex: 1 },
  title: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  meta: { ...typography.caption, color: colors.textSecondary, marginLeft: 3, flexShrink: 1 },
  desc: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs, lineHeight: 18 },
  footer: { marginTop: spacing.sm, alignItems: 'flex-start' },
  action: { backgroundColor: tint.solid, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  actionBusy: { opacity: 0.6 },
  actionText: { ...typography.caption, fontWeight: '800', color: '#fff' },
  done: { flexDirection: 'row', alignItems: 'center' },
  doneText: { ...typography.caption, fontWeight: '700', color: colors.success, marginLeft: 4 },
  closed: { ...typography.caption, color: colors.textSecondary, fontStyle: 'italic' },
});
