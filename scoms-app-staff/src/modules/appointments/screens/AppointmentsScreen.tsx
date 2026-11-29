import React, { useMemo, useState } from 'react';
import { Alert, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColor, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Avatar } from '../../../components/Avatar';
import { Button } from '../../../components/Button';
import { Chip, ChipTone } from '../../../components/Chip';
import { queryKeys } from '../../../services/api/queryKeys';
import { AppointmentRequest, answerAppointment, fetchAppointments } from '../services/appointmentsService';

const tint = moduleColor('appointments');
type Answer = 'APPROVED' | 'REJECTED' | 'COMPLETED';

const TONE: Record<string, { label: string; tone: ChipTone }> = {
  PENDING: { label: 'Needs your answer', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Declined', tone: 'danger' },
  COMPLETED: { label: 'Completed', tone: 'neutral' },
};

/** The requested day, read from the stored date text so no time zone can shift it. */
const dayOf = (iso: string) => iso.slice(0, 10);
const longDay = (iso: string) => {
  const [y, m, d] = dayOf(iso).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
};
const clock = (hhmm: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return hhmm;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
};
const nameOf = (a: AppointmentRequest) => (a.student ? `${a.student.firstName} ${a.student.lastName}`.trim() : 'Student');

type Row = { kind: 'head'; id: string; title: string } | { kind: 'item'; a: AppointmentRequest };

function Card({ a, busy, onAnswer }: { a: AppointmentRequest; busy: boolean; onAnswer: (status: Answer) => void }) {
  const t = TONE[a.status] ?? TONE.PENDING;
  return (
    <View style={[styles.card, a.status === 'PENDING' && styles.cardActionable]}>
      <View style={styles.top}>
        <Avatar name={nameOf(a)} size={44} />
        <View style={styles.flex}>
          <Text style={styles.name} numberOfLines={1}>{nameOf(a)}</Text>
          <Text style={styles.meta} numberOfLines={1}>
            {[a.student?.rollNumber ? `Roll ${a.student.rollNumber}` : null, a.student?.section?.name].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <Chip label={t.label} tone={t.tone} />
      </View>

      <View style={styles.when}>
        <Icon name="event" size={18} color={tint.solid} />
        <Text style={styles.whenText}>{longDay(a.slotDate)} · {clock(a.slotTime)}</Text>
      </View>
      {a.purpose ? <Text style={styles.purpose}>{a.purpose}</Text> : <Text style={styles.noPurpose}>No reason given</Text>}

      {a.status === 'PENDING' ? (
        <View style={styles.actions}>
          <Button label="Decline" variant="danger" icon="close" onPress={() => onAnswer('REJECTED')} disabled={busy} style={styles.actionBtn} />
          <Button label="Approve" icon="check" color={colors.success} onPress={() => onAnswer('APPROVED')} loading={busy} style={styles.actionBtn} />
        </View>
      ) : a.status === 'APPROVED' ? (
        <View style={styles.actions}>
          <Button label="Cancel it" variant="secondary" onPress={() => onAnswer('REJECTED')} disabled={busy} style={styles.actionBtn} />
          <Button label="Mark done" icon="done-all" onPress={() => onAnswer('COMPLETED')} loading={busy} style={styles.actionBtn} />
        </View>
      ) : null}
    </View>
  );
}

/** Counselling / mentoring requests students (or their parents) booked with me. Teachers, HODs, Principal, VP. */
export function AppointmentsScreen() {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: queryKeys.appointments, queryFn: fetchAppointments });
  const [busyId, setBusyId] = useState<string | null>(null);

  const answer = useMutation({
    mutationFn: ({ id, status }: { id: string; status: Answer }) => answerAppointment(id, status),
    onMutate: ({ id }) => setBusyId(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.appointments }),
    onError: (err: any) => Alert.alert('Not saved', err?.response?.data?.message || 'Could not save your answer. Please try again.'),
    onSettled: () => setBusyId(null),
  });

  const rows = useMemo<Row[]>(() => {
    const all = q.data ?? [];
    const soonestFirst = (x: AppointmentRequest, y: AppointmentRequest) => `${dayOf(x.slotDate)} ${x.slotTime}`.localeCompare(`${dayOf(y.slotDate)} ${y.slotTime}`);
    const pending = all.filter((a) => a.status === 'PENDING').sort(soonestFirst);
    const upcoming = all.filter((a) => a.status === 'APPROVED').sort(soonestFirst);
    const past = all.filter((a) => a.status === 'COMPLETED' || a.status === 'REJECTED').sort((x, y) => soonestFirst(y, x));
    const out: Row[] = [];
    const add = (id: string, title: string, list: AppointmentRequest[]) => {
      if (!list.length) return;
      out.push({ kind: 'head', id, title: `${title} (${list.length})` });
      list.forEach((a) => out.push({ kind: 'item', a }));
    };
    add('pending', 'Needs your answer', pending);
    add('upcoming', 'Approved', upcoming);
    add('past', 'Earlier', past.slice(0, 30));
    return out;
  }, [q.data]);

  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  const confirm = (a: AppointmentRequest, status: Answer) => {
    const who = nameOf(a);
    const text: Record<Answer, [string, string, string]> = {
      APPROVED: ['Approve this appointment?', `${who} will be told you accepted ${longDay(a.slotDate)} at ${clock(a.slotTime)}.`, 'Approve'],
      REJECTED: [a.status === 'APPROVED' ? 'Cancel this appointment?' : 'Decline this request?', `${who} (and their parents) will be told it was declined.`, a.status === 'APPROVED' ? 'Cancel it' : 'Decline'],
      COMPLETED: ['Mark as done?', `Records that you met ${who}.`, 'Mark done'],
    };
    const [title, message, button] = text[status];
    Alert.alert(title, message, [
      { text: 'Back', style: 'cancel' },
      { text: button, style: status === 'REJECTED' ? 'destructive' : 'default', onPress: () => answer.mutate({ id: a.id, status }) },
    ]);
  };

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.list}
      data={rows}
      keyExtractor={(r) => (r.kind === 'head' ? `h-${r.id}` : r.a.id)}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListEmptyComponent={<EmptyView icon="event-available" title="No appointment requests" message="When a student or parent books a counselling slot with you, it appears here." />}
      renderItem={({ item }) =>
        item.kind === 'head' ? (
          <Text style={styles.head}>{item.title}</Text>
        ) : (
          <Card a={item.a} busy={busyId === item.a.id} onAnswer={(status) => confirm(item.a, status)} />
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  list: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  flex: { flex: 1, marginHorizontal: spacing.sm },
  head: { ...typography.caption, fontWeight: '800', color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: spacing.md, marginBottom: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  cardActionable: { borderLeftWidth: 4, borderLeftColor: colors.warning },
  top: { flexDirection: 'row', alignItems: 'center' },
  name: { ...typography.body, fontWeight: '800', color: colors.textPrimary },
  meta: { ...typography.caption, color: colors.textSecondary },
  when: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm },
  whenText: { ...typography.body, fontWeight: '700', color: colors.textPrimary, marginLeft: spacing.xs },
  purpose: { ...typography.body, color: colors.textPrimary, marginTop: spacing.xs },
  noPurpose: { ...typography.caption, fontStyle: 'italic', color: colors.textSecondary, marginTop: spacing.xs },
  actions: { flexDirection: 'row', marginTop: spacing.md },
  actionBtn: { flex: 1, marginHorizontal: 4 },
});
