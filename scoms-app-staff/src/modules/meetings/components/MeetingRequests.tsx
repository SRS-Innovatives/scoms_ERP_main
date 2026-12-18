import React, { useState } from 'react';
import { Alert, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { colors, moduleColor, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { Button } from '../../../components/Button';
import { Chip } from '../../../components/Chip';
import { DateStrip } from '../../../components/DateStrip';
import { TextField } from '../../../components/TextField';
import { queryKeys } from '../../../services/api/queryKeys';
import { startOfToday, ymd } from '../../../utils/dates';
import {
  MeetingRequest, RequestStatus, acceptMeetingRequest, declineMeetingRequest, fetchMeetingRequests,
} from '../services/meetingsService';

const tint = moduleColor('online_meetings');
const when = (d: string) => new Date(d).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const TIMES = Array.from({ length: 25 }, (_, i) => `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const DURATIONS = [10, 15, 20, 30];
const STATUS: Record<RequestStatus, { label: string; color: string; bg: string }> = {
  WAITING: { label: 'Waiting', color: '#B45309', bg: colors.warningLight },
  ACCEPTED: { label: 'Accepted', color: colors.success, bg: colors.successLight },
  DECLINED: { label: 'Declined', color: colors.danger, bg: colors.dangerLight },
  CANCELLED: { label: 'Cancelled', color: colors.textSecondary, bg: colors.surfaceMuted },
  EXPIRED: { label: 'Expired', color: colors.textSecondary, bg: colors.surfaceMuted },
};

/** Accept: one of the parent's times (or another), the length — a Jitsi meeting is made and the parent told */
function AcceptForm({ r, onDone, onCancel }: { r: MeetingRequest; onDone: () => void; onCancel: () => void }) {
  const [slot, setSlot] = useState<number | 'other'>(1);
  const [date, setDate] = useState(ymd(startOfToday()));
  const [time, setTime] = useState('16:00');
  const [mins, setMins] = useState(20);
  const save = useMutation({
    mutationFn: () => acceptMeetingRequest(r.id, slot === 'other'
      ? { scheduledAt: new Date(`${date}T${time}:00`).toISOString(), durationMins: mins }
      : { slot, durationMins: mins }),
    onSuccess: (msg) => { Alert.alert('Accepted', msg); onDone(); },
    onError: (err: any) => Alert.alert('Not saved', err?.response?.data?.message || 'Please try again.'),
  });
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading}>Accept — {r.student.name}</Text>
      <Text style={styles.muted}>{r.topicLabel}{r.parent ? ` · ${r.parent.name}` : ''}</Text>
      <Text style={styles.label}>When</Text>
      {r.preferredTimes.map((t, i) => (
        <Pressable key={t} onPress={() => setSlot(i + 1)} style={[styles.option, slot === i + 1 && styles.optionOn]} accessibilityRole="radio" accessibilityState={{ checked: slot === i + 1 }}>
          <Icon name={slot === i + 1 ? 'radio-button-checked' : 'radio-button-unchecked'} size={20} color={slot === i + 1 ? tint.solid : colors.textSecondary} />
          <Text style={styles.optionText}>{when(t)}</Text>
          <Text style={styles.muted}>parent's choice {i + 1}</Text>
        </Pressable>
      ))}
      <Pressable onPress={() => setSlot('other')} style={[styles.option, slot === 'other' && styles.optionOn]} accessibilityRole="radio" accessibilityState={{ checked: slot === 'other' }}>
        <Icon name={slot === 'other' ? 'radio-button-checked' : 'radio-button-unchecked'} size={20} color={slot === 'other' ? tint.solid : colors.textSecondary} />
        <Text style={styles.optionText}>Another time</Text>
      </Pressable>
      {slot === 'other' ? (
        <>
          <DateStrip value={date} onChange={setDate} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {TIMES.map((t) => <Chip key={t} label={t} selected={time === t} onPress={() => setTime(t)} />)}
          </ScrollView>
        </>
      ) : null}
      <Text style={styles.label}>Length</Text>
      <View style={styles.row}>{DURATIONS.map((d) => <Chip key={d} label={`${d} min`} selected={mins === d} onPress={() => setMins(d)} />)}</View>
      <Text style={[styles.muted, { marginTop: spacing.md }]}>A free Jitsi video room is made. The parent gets a notification and joins from their app.</Text>
      <Button label="Accept & tell the parent" onPress={() => save.mutate()} loading={save.isPending} color={colors.success} style={styles.submit} />
      <Text style={styles.cancel} onPress={onCancel}>Back</Text>
    </ScrollView>
  );
}

/** Decline: a short reason the parent will see */
function DeclineForm({ r, onDone, onCancel }: { r: MeetingRequest; onDone: () => void; onCancel: () => void }) {
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => declineMeetingRequest(r.id, reason.trim()),
    onSuccess: (msg) => { Alert.alert('Declined', msg); onDone(); },
    onError: (err: any) => Alert.alert('Not saved', err?.response?.data?.message || 'Please try again.'),
  });
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading}>Decline — {r.student.name}</Text>
      <TextField label="Reason (the parent will see it)" value={reason} onChangeText={setReason} placeholder="e.g. Please meet me at school on Monday at 3 pm" maxLength={300} multiline />
      <Button label="Decline & tell the parent" variant="danger" onPress={() => save.mutate()} loading={save.isPending} disabled={reason.trim().length < 3} style={styles.submit} />
      <Text style={styles.cancel} onPress={onCancel}>Back</Text>
    </ScrollView>
  );
}

/**
 * Parents' meeting requests sent to this teacher — waiting (soonest first) and the recent answered ones.
 * `header` is the screen's hero with the Meetings / Requests switch.
 */
export function MeetingRequests({ header, onChanged }: { header: React.ReactElement; onChanged: () => void }) {
  const { data, isLoading, isError, refetch, isRefetching } = useQuery({ queryKey: [...queryKeys.meetings, 'requests'], queryFn: fetchMeetingRequests, staleTime: 30_000 });
  const [accepting, setAccepting] = useState<MeetingRequest | null>(null);
  const [declining, setDeclining] = useState<MeetingRequest | null>(null);
  const done = () => { setAccepting(null); setDeclining(null); refetch(); onChanged(); };

  if (accepting) return <AcceptForm r={accepting} onDone={done} onCancel={() => setAccepting(null)} />;
  if (declining) return <DeclineForm r={declining} onDone={done} onCancel={() => setDeclining(null)} />;

  const Card = ({ r }: { r: MeetingRequest }) => {
    const st = STATUS[r.status];
    return (
      <View style={styles.card}>
        <View style={styles.cardTop}>
          <View style={styles.flex0}>
            <Text style={styles.title} numberOfLines={1}>{r.student.name}</Text>
            <Text style={styles.muted}>{r.student.className}{r.student.rollNumber ? ` · Roll ${r.student.rollNumber}` : ''} · {r.topicLabel}</Text>
          </View>
          <View style={[styles.state, { backgroundColor: st.bg }]}><Text style={[styles.stateText, { color: st.color }]}>{st.label}</Text></View>
        </View>
        {r.parent ? (
          <View style={styles.parentRow}>
            <Icon name="person" size={16} color={colors.textSecondary} />
            <Text style={[styles.muted, styles.flex]}>{r.parent.name}</Text>
            {r.parent.phone ? <Pressable onPress={() => Linking.openURL(`tel:${r.parent!.phone}`)} hitSlop={8} accessibilityLabel="Call the parent"><Icon name="call" size={18} color={tint.solid} /></Pressable> : null}
          </View>
        ) : null}
        {r.message ? <Text style={styles.message}>{r.message}</Text> : null}
        {r.status === 'WAITING' ? <Text style={styles.muted}>Suits the parent: {r.preferredTimes.map(when).join(' · ')}</Text> : null}
        {r.status === 'ACCEPTED' && r.meeting ? <Text style={styles.ok}>Meeting on {when(r.meeting.scheduledAt)}</Text> : null}
        {r.status === 'DECLINED' && r.reason ? <Text style={styles.bad}>Reason: {r.reason}</Text> : null}
        {r.status === 'WAITING' ? (
          <View style={styles.actions}>
            <Pressable onPress={() => setAccepting(r)} style={[styles.btn, { backgroundColor: colors.success }]} accessibilityRole="button"><Icon name="check" size={18} color="#fff" /><Text style={styles.btnText}>Accept</Text></Pressable>
            <Pressable onPress={() => setDeclining(r)} style={[styles.btn, { backgroundColor: colors.dangerLight }]} accessibilityRole="button"><Text style={[styles.btnText, { color: colors.danger }]}>Decline</Text></Pressable>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { refetch(); onChanged(); }} colors={[tint.solid]} />}>
      {header}
      {isLoading ? <LoadingView /> : isError || !data ? <ErrorView onRetry={refetch} /> : (
        <>
          <Text style={styles.section}>WAITING FOR YOUR ANSWER ({data.waiting.length})</Text>
          {data.waiting.length ? data.waiting.map((r) => <Card key={r.id} r={r} />) : <View style={styles.card}><Text style={styles.muted}>No requests waiting. You'll get a notification when a parent asks for a meeting.</Text></View>}
          {data.answered.length ? <Text style={styles.section}>RECENT</Text> : null}
          {data.answered.map((r) => <Card key={r.id} r={r} />)}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  flex: { flex: 1, marginLeft: 6 },
  flex0: { flex: 1 },
  heading: { ...typography.h2, color: colors.textPrimary },
  label: { ...typography.caption, fontWeight: '700', color: colors.textPrimary, marginTop: spacing.md, marginBottom: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.xs },
  muted: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.sm + 4, marginBottom: spacing.sm },
  optionOn: { borderColor: tint.solid, backgroundColor: tint.soft },
  optionText: { ...typography.body, fontWeight: '700', color: colors.textPrimary, flex: 1 },
  submit: { marginTop: spacing.lg },
  cancel: { ...typography.body, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.md, padding: spacing.sm },
  section: { ...typography.overline, color: colors.textSecondary, marginTop: spacing.sm, marginBottom: spacing.sm, marginLeft: spacing.xs },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm + 4, ...shadow(1) },
  cardTop: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs },
  title: { ...typography.h3, color: colors.textPrimary },
  state: { borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: 3, marginLeft: spacing.xs },
  stateText: { fontSize: 10, fontWeight: '800' },
  parentRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  message: { ...typography.body, color: colors.textPrimary, marginTop: spacing.xs },
  ok: { ...typography.caption, color: colors.success, fontWeight: '700', marginTop: spacing.xs },
  bad: { ...typography.caption, color: colors.danger, fontWeight: '700', marginTop: spacing.xs },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  btn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, borderRadius: radius.md },
  btnText: { color: '#fff', fontWeight: '800' },
});
