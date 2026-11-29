import React, { useEffect, useMemo, useState } from 'react';
import { Alert, BackHandler, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColor, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Button } from '../../../components/Button';
import { useAuth } from '../../../store/AuthContext';
import { queryKeys } from '../../../services/api/queryKeys';
import { daysFromToday } from '../../../utils/dates';
import {
  CampusEvent,
  Club,
  EventRegistration,
  fetchClubs,
  fetchEventRegistrations,
  fetchEvents,
  markEventAttendance,
} from '../services/eventsService';

const tint = moduleColor('events_clubs');
type Tab = 'events' | 'clubs';

const month = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { month: 'short' }).toUpperCase();
const dayNum = (iso: string) => new Date(iso).getDate();
const full = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const nameOf = (r: EventRegistration) => `${r.student.firstName} ${r.student.lastName}`.trim();

/** Registered students of one event; staff with the right permission mark who attended. */
function EventDetail({ event, canMark, onBack }: { event: CampusEvent; canMark: boolean; onBack: () => void }) {
  const queryClient = useQueryClient();
  const key = useMemo(() => [...queryKeys.events, 'registrations', event.id], [event.id]);
  const q = useQuery({ queryKey: key, queryFn: () => fetchEventRegistrations(event.id) });
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  // start from what the server has, once
  useEffect(() => {
    if (q.data && !ready) {
      setMarks(Object.fromEntries(q.data.registrations.map((r) => [r.id, r.attended])));
      setReady(true);
    }
  }, [q.data, ready]);

  const regs = q.data?.registrations ?? [];
  const changed = regs.filter((r) => marks[r.id] !== undefined && marks[r.id] !== r.attended);
  const presentNow = regs.filter((r) => marks[r.id]).length;

  const save = useMutation({
    mutationFn: () => markEventAttendance(event.id, changed.map((r) => ({ registrationId: r.id, attended: !!marks[r.id] }))),
    onSuccess: () => {
      Alert.alert('Saved', 'Event attendance has been recorded.');
      setReady(false); // re-read from the server so "unsaved" resets
      queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (err: any) => Alert.alert('Not saved', err?.response?.data?.message || 'Could not save attendance. Please try again.'),
  });

  const setAll = (value: boolean) => setMarks(Object.fromEntries(regs.map((r) => [r.id, value])));

  return (
    <View style={styles.container}>
      <View style={styles.detailHead}>
        <TouchableOpacity onPress={onBack} style={styles.back} accessibilityRole="button" accessibilityLabel="Back to events" hitSlop={8}>
          <Icon name="arrow-back" size={22} color={colors.primary} />
        </TouchableOpacity>
        <View style={styles.flex}>
          <Text style={styles.detailTitle} numberOfLines={2}>{event.title}</Text>
          <Text style={styles.meta}>{full(event.eventDate)}{event.venue ? ` · ${event.venue}` : ''}</Text>
        </View>
      </View>

      {q.isLoading ? (
        <LoadingView />
      ) : q.isError ? (
        <ErrorView onRetry={q.refetch} />
      ) : (
        <>
          <View style={styles.summary}>
            <Text style={styles.summaryText}>{regs.length} registered{canMark ? ` · ${presentNow} marked present` : ` · ${regs.filter((r) => r.attended).length} attended`}</Text>
            {canMark && regs.length ? (
              <View style={styles.bulk}>
                <TouchableOpacity onPress={() => setAll(true)} accessibilityRole="button"><Text style={styles.bulkText}>All present</Text></TouchableOpacity>
                <Text style={styles.bulkDot}>·</Text>
                <TouchableOpacity onPress={() => setAll(false)} accessibilityRole="button"><Text style={styles.bulkText}>Clear</Text></TouchableOpacity>
              </View>
            ) : null}
          </View>
          <FlatList
            contentContainerStyle={styles.content}
            data={regs}
            keyExtractor={(r) => r.id}
            refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
            ListEmptyComponent={<EmptyView icon="groups" title="No registrations yet" message="Students who register for this event appear here." />}
            renderItem={({ item }) => {
              const on = !!marks[item.id];
              const row = (
                <View style={[styles.reg, on && canMark && styles.regOn]}>
                  <View style={styles.flex}>
                    <Text style={styles.regName} numberOfLines={1}>{nameOf(item)}</Text>
                    <Text style={styles.meta}>Roll {item.student.rollNumber}{item.student.section ? ` · ${item.student.section.name}` : ''}</Text>
                  </View>
                  {canMark ? (
                    <Icon name={on ? 'check-circle' : 'radio-button-unchecked'} size={26} color={on ? colors.success : colors.disabled} />
                  ) : item.attended ? (
                    <Text style={styles.attended}>Attended</Text>
                  ) : null}
                </View>
              );
              return canMark ? (
                <TouchableOpacity onPress={() => setMarks((m) => ({ ...m, [item.id]: !m[item.id] }))} activeOpacity={0.8} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={nameOf(item)}>
                  {row}
                </TouchableOpacity>
              ) : row;
            }}
          />
          {canMark && regs.length ? (
            <View style={styles.footer}>
              <Button label={changed.length ? `Save attendance (${changed.length} changed)` : 'Saved'} icon="check" onPress={() => save.mutate()} loading={save.isPending} disabled={changed.length === 0} />
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

function EventsList({ onOpen }: { onOpen: (e: CampusEvent) => void }) {
  const q = useQuery({ queryKey: [...queryKeys.events, 'list'], queryFn: fetchEvents });
  const { upcoming, past } = useMemo(() => {
    const all = q.data ?? [];
    return {
      upcoming: all.filter((e) => daysFromToday(e.eventDate) >= 0),
      past: all.filter((e) => daysFromToday(e.eventDate) < 0).reverse(), // newest first
    };
  }, [q.data]);
  const rows = useMemo(() => [...upcoming.map((e) => ({ e, open: true })), ...past.map((e) => ({ e, open: false }))], [upcoming, past]);

  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <FlatList
      contentContainerStyle={styles.content}
      data={rows}
      keyExtractor={(r) => r.e.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListEmptyComponent={<EmptyView icon="event" title="No events" message="Upcoming school events will appear here." />}
      renderItem={({ item: { e, open } }) => (
        <TouchableOpacity onPress={() => onOpen(e)} activeOpacity={0.85} style={[styles.card, !open && styles.cardPast]} accessibilityRole="button" accessibilityLabel={`${e.title}, ${e._count.registrations} registered`}>
          <View style={[styles.dateBox, { backgroundColor: open ? tint.soft : colors.surfaceMuted }]}>
            <Text style={[styles.dateMonth, { color: open ? tint.solid : colors.textSecondary }]}>{month(e.eventDate)}</Text>
            <Text style={[styles.dateDay, { color: open ? tint.solid : colors.textSecondary }]}>{dayNum(e.eventDate)}</Text>
          </View>
          <View style={styles.flex}>
            <Text style={styles.title} numberOfLines={2}>{e.title}</Text>
            <Text style={styles.meta} numberOfLines={1}>{e.venue || 'Venue to be announced'}</Text>
            <Text style={styles.regCount}>{e._count.registrations} registered</Text>
          </View>
          <Icon name="chevron-right" size={22} color={colors.textSecondary} />
        </TouchableOpacity>
      )}
    />
  );
}

function ClubsList() {
  const q = useQuery({ queryKey: [...queryKeys.events, 'clubs'], queryFn: fetchClubs });
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;
  return (
    <FlatList
      contentContainerStyle={styles.content}
      data={q.data}
      keyExtractor={(c: Club) => c.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListEmptyComponent={<EmptyView icon="groups" title="No clubs" message="School clubs and societies will appear here." />}
      renderItem={({ item }) => (
        <View style={styles.card}>
          <View style={[styles.dateBox, { backgroundColor: tint.soft }]}>
            <Icon name="groups" size={26} color={tint.solid} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.title}>{item.name}</Text>
            <Text style={styles.meta}>{item._count.members} member{item._count.members === 1 ? '' : 's'}{item.inchargeName ? ` · ${item.inchargeName}` : ''}</Text>
            {item.description ? <Text style={styles.desc} numberOfLines={3}>{item.description}</Text> : null}
          </View>
        </View>
      )}
    />
  );
}

/** School events (with who registered, and attendance for staff allowed to mark it) and clubs. All staff. */
export function EventsClubsScreen() {
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('events');
  const [open, setOpen] = useState<CampusEvent | null>(null);
  // the server refuses marking without events.manage; hide the buttons instead of letting it fail
  const canMark = user?.permissions ? user.permissions.includes('events.manage') : user?.role === 'TEACHER' || user?.role === 'HOD';

  if (open) return <EventDetail event={open} canMark={canMark} onBack={() => setOpen(null)} />;
  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        {(['events', 'clubs'] as Tab[]).map((t) => {
          const on = tab === t;
          return (
            <TouchableOpacity key={t} onPress={() => setTab(t)} style={[styles.tab, on && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
              <Text style={[styles.tabText, on && { color: tint.solid }]}>{t === 'events' ? 'Events' : 'Clubs'}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {tab === 'events' ? <EventsList onOpen={setOpen} /> : <ClubsList />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  tabs: { flexDirection: 'row', margin: spacing.md, marginBottom: 0, backgroundColor: colors.surfaceMuted, borderRadius: radius.lg, padding: 4 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radius.md },
  tabOn: { backgroundColor: colors.surface, ...shadow(1) },
  tabText: { ...typography.body, fontWeight: '700', color: colors.textSecondary },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  cardPast: { opacity: 0.7 },
  dateBox: { width: 54, height: 58, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  dateMonth: { ...typography.overline },
  dateDay: { ...typography.h2 },
  title: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: 1 },
  regCount: { ...typography.caption, fontWeight: '700', color: tint.solid, marginTop: 2 },
  desc: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs, lineHeight: 18 },
  detailHead: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, padding: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  back: { marginRight: spacing.sm, padding: 4 },
  detailTitle: { ...typography.h3, fontWeight: '800', color: colors.textPrimary },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, paddingTop: spacing.md },
  summaryText: { ...typography.caption, fontWeight: '700', color: colors.textSecondary },
  bulk: { flexDirection: 'row', alignItems: 'center' },
  bulkText: { ...typography.caption, fontWeight: '800', color: colors.primary },
  bulkDot: { color: colors.textSecondary, marginHorizontal: spacing.sm },
  reg: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.xs + 2, ...shadow(1) },
  regOn: { backgroundColor: colors.successLight },
  regName: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  attended: { ...typography.caption, fontWeight: '800', color: colors.success },
  footer: { padding: spacing.md, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
