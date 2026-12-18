import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, RefreshControl, ScrollView, SectionList, StyleSheet, Switch, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  Meeting, cancelMeeting, fetchMeetingClasses, fetchMeetingStudents, fetchMeetings, fetchRequestCount, scheduleMeeting, startMeeting, startOpen,
} from '../services/meetingsService';
import { MeetingRequests } from '../components/MeetingRequests';

const tint = moduleColor('online_meetings');
const when = (d: string) => new Date(d).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const TIMES = Array.from({ length: 25 }, (_, i) => `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`); // 08:00 … 20:00
const DURATIONS = [15, 30, 45, 60];
const STATE: Record<Meeting['state'], { label: string; color: string; bg: string }> = {
  LIVE: { label: 'Now', color: colors.success, bg: colors.successLight },
  UPCOMING: { label: 'Upcoming', color: colors.primary, bg: colors.primaryLight },
  CANCELLED: { label: 'Cancelled', color: colors.danger, bg: colors.dangerLight },
  ENDED: { label: 'Ended', color: colors.textSecondary, bg: colors.surfaceMuted },
};

/** Schedule: whole class or one parent, class, (student), title, date, time, length, SMS */
function ScheduleForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const classesQuery = useQuery({ queryKey: [...queryKeys.meetings, 'classes'], queryFn: fetchMeetingClasses, staleTime: 10 * 60_000 });
  const [kind, setKind] = useState<'CLASS' | 'PARENT'>('CLASS');
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [studentId, setStudentId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(ymd(startOfToday()));
  const [time, setTime] = useState('16:00');
  const [mins, setMins] = useState(30);
  const [sendSms, setSendSms] = useState(false);
  const studentsQuery = useQuery({
    queryKey: [...queryKeys.meetings, 'students', sectionId],
    queryFn: () => fetchMeetingStudents(sectionId!),
    enabled: kind === 'PARENT' && !!sectionId,
    staleTime: 10 * 60_000,
  });
  const save = useMutation({
    mutationFn: () => scheduleMeeting({
      kind, sectionId: sectionId!, studentId: kind === 'PARENT' ? studentId! : undefined, title: title.trim(),
      scheduledAt: new Date(`${date}T${time}:00`).toISOString(), durationMins: mins, provider: 'JITSI', sendSms,
    }),
    onSuccess: (message) => { Alert.alert('Meeting scheduled', message); onDone(); },
    onError: (err: any) => Alert.alert('Not scheduled', err?.response?.data?.message || 'Please try again.'),
  });

  if (classesQuery.isLoading) return <LoadingView />;
  if (classesQuery.isError) return <ErrorView onRetry={classesQuery.refetch} />;
  const classes = classesQuery.data ?? [];
  const ready = !!sectionId && !!title.trim() && (kind === 'CLASS' || !!studentId);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.label}>Who is invited</Text>
      <View style={styles.row}>
        <Chip label="Whole class" selected={kind === 'CLASS'} onPress={() => setKind('CLASS')} />
        <Chip label="One parent" selected={kind === 'PARENT'} onPress={() => setKind('PARENT')} />
      </View>
      <Text style={styles.label}>Class</Text>
      {classes.length === 0 ? <Text style={styles.muted}>You have no classes to hold meetings for yet.</Text> : (
        <View style={styles.wrap}>
          {classes.map((c) => <Chip key={c.id} label={`${c.name} (${c.students})`} selected={sectionId === c.id} onPress={() => { setSectionId(c.id); setStudentId(null); }} />)}
        </View>
      )}
      {kind === 'PARENT' && sectionId ? (
        <>
          <Text style={styles.label}>Student</Text>
          {studentsQuery.isLoading ? <ActivityIndicator color={tint.solid} /> : (
            <View style={styles.wrap}>
              {(studentsQuery.data ?? []).map((s) => <Chip key={s.id} label={`${s.rollNumber ? `${s.rollNumber} · ` : ''}${s.name}`} selected={studentId === s.id} onPress={() => setStudentId(s.id)} />)}
            </View>
          )}
        </>
      ) : null}
      <TextField label="Title" value={title} onChangeText={setTitle} placeholder={kind === 'CLASS' ? 'e.g. Term 1 progress meeting' : 'e.g. About homework'} maxLength={150} />
      <Text style={styles.label}>Date</Text>
      <DateStrip value={date} onChange={setDate} />
      <Text style={styles.label}>Time</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {TIMES.map((t) => <Chip key={t} label={t} selected={time === t} onPress={() => setTime(t)} />)}
      </ScrollView>
      <Text style={styles.label}>Length</Text>
      <View style={styles.row}>{DURATIONS.map((d) => <Chip key={d} label={`${d} min`} selected={mins === d} onPress={() => setMins(d)} />)}</View>
      <View style={styles.smsRow}>
        <Text style={styles.smsText}>Also send an SMS to the parents</Text>
        <Switch value={sendSms} onValueChange={setSendSms} />
      </View>
      <Text style={styles.muted}>A free Jitsi video room is made for the meeting. Parents get a notification and join from their app.</Text>
      <Button label="Schedule & tell parents" onPress={() => save.mutate()} loading={save.isPending} disabled={!ready} color={tint.solid} style={styles.submit} />
      <Text style={styles.cancel} onPress={onCancel}>Cancel</Text>
    </ScrollView>
  );
}

/**
 * Online Meetings (staff) — the video parent-teacher meetings this teacher holds: a whole class or one
 * parent. Start opens the room in the phone's browser / app (from 30 minutes before).
 */
export function MeetingsScreen() {
  const queryClient = useQueryClient();
  const [scheduling, setScheduling] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const { data, isLoading, isError, refetch, isRefetching } = useQuery({ queryKey: queryKeys.meetings, queryFn: fetchMeetings, staleTime: 60_000 });
  // parents' requests: the badge is one count; the list loads only on the Requests tab
  const countQuery = useQuery({ queryKey: [...queryKeys.meetings, 'request-count'], queryFn: fetchRequestCount, staleTime: 30_000 });
  const [tab, setTab] = useState<'meetings' | 'requests'>('meetings');
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const reload = () => queryClient.invalidateQueries({ queryKey: queryKeys.meetings });

  if (scheduling) return <ScheduleForm onCancel={() => setScheduling(false)} onDone={() => { setScheduling(false); reload(); }} />;
  const waiting = countQuery.data ?? 0;
  const tabs = (
    <View style={styles.tabs}>
      {([['meetings', 'Meetings'], ['requests', 'Parent requests']] as const).map(([k, l]) => (
        <Pressable key={k} onPress={() => setTab(k)} style={[styles.tab, tab === k && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
          <Text style={[styles.tabText, tab === k && { color: tint.solid }]}>{l}</Text>
          {k === 'requests' && waiting > 0 ? <View style={styles.badge}><Text style={styles.badgeText}>{waiting}</Text></View> : null}
        </Pressable>
      ))}
    </View>
  );
  if (tab === 'requests') {
    return (
      <MeetingRequests
        onChanged={reload}
        header={(
          <View style={[styles.hero, { backgroundColor: tint.solid }]}>
            <Text style={styles.heroTitle}>Online Meetings</Text>
            <Text style={styles.heroText}>Parents asking you for a meeting — accept a time or decline with a reason.</Text>
            {tabs}
          </View>
        )}
      />
    );
  }
  if (isLoading) return <LoadingView />;
  if (isError || !data) return <ErrorView onRetry={refetch} />;

  const start = async (m: Meeting) => {
    setBusy(m.id);
    try { await Linking.openURL((await startMeeting(m.id)).url); } catch (err: any) { Alert.alert('Not yet', err?.response?.data?.message || 'Could not open the meeting.'); } finally { setBusy(null); }
  };
  const cancel = (m: Meeting) => Alert.alert('Cancel this meeting?', `${m.title}\nEveryone invited will be told.`, [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Cancel meeting', style: 'destructive', onPress: async () => { setBusy(m.id); try { await cancelMeeting(m.id); reload(); } catch (err: any) { Alert.alert('Error', err?.response?.data?.message || 'Could not cancel.'); } finally { setBusy(null); } } },
  ]);

  const sections = [{ title: 'Upcoming', data: data.upcoming, past: false }, ...(data.past.length ? [{ title: 'Past', data: data.past, past: true }] : [])];
  return (
    <SectionList
      style={styles.container}
      contentContainerStyle={styles.content}
      sections={sections}
      keyExtractor={(m) => m.id}
      stickySectionHeadersEnabled={false}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { refetch(); }} colors={[tint.solid]} />}
      ListHeaderComponent={
        <View style={[styles.hero, { backgroundColor: tint.solid }]}>
          <Text style={styles.heroTitle}>Online Meetings</Text>
          <Text style={styles.heroText}>Video parent meetings — a whole class or one parent.</Text>
          <Pressable style={styles.heroBtn} onPress={() => setScheduling(true)} accessibilityRole="button">
            <Icon name="add" size={20} color={tint.solid} />
            <Text style={[styles.heroBtnText, { color: tint.solid }]}>Schedule meeting</Text>
          </Pressable>
          {tabs}
        </View>
      }
      renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title.toUpperCase()}</Text>}
      renderSectionFooter={({ section }) => (section.data.length === 0 ? <View style={styles.card}><Text style={styles.muted}>No meetings planned.</Text></View> : null)}
      renderItem={({ item: m, section }) => {
        const st = STATE[m.state];
        const open = startOpen(m);
        return (
          <View style={[styles.card, section.past && { opacity: 0.8 }]}>
            <View style={styles.cardTop}>
              <Icon name={m.kind === 'CLASS' ? 'groups' : 'person'} size={22} color={tint.solid} />
              <View style={styles.flex}>
                <Text style={styles.title} numberOfLines={2}>{m.title}</Text>
                <Text style={styles.muted}>{when(m.scheduledAt)} · {m.durationMins} min</Text>
              </View>
              <View style={[styles.state, { backgroundColor: st.bg }]}><Text style={[styles.stateText, { color: st.color }]}>{st.label}</Text></View>
            </View>
            <Text style={styles.muted}>{m.kind === 'CLASS' ? `Whole class · ${m.class.name}` : `${m.student?.name} · ${m.class.name}`} · {m.joinedParents}/{m.invitedFamilies} joined</Text>
            {!section.past && m.state !== 'CANCELLED' ? (
              <View style={styles.actions}>
                <Pressable onPress={() => start(m)} disabled={!open || busy === m.id} style={[styles.startBtn, { backgroundColor: open ? colors.success : colors.disabled }]} accessibilityRole="button">
                  {busy === m.id ? <ActivityIndicator color="#fff" /> : <Icon name="videocam" size={18} color="#fff" />}
                  <Text style={styles.startText}>{open ? 'Start' : 'Opens 30 min before'}</Text>
                </Pressable>
                <Pressable onPress={() => cancel(m)} style={styles.cancelBtn} accessibilityRole="button"><Text style={styles.cancelBtnText}>Cancel</Text></Pressable>
              </View>
            ) : null}
            {m.state === 'CANCELLED' ? <Text style={styles.cancelled}>Cancelled{m.cancelReason ? ` — ${m.cancelReason}` : ''}</Text> : null}
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  flex: { flex: 1, marginLeft: spacing.sm },
  label: { ...typography.caption, fontWeight: '700', color: colors.textPrimary, marginTop: spacing.md, marginBottom: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm, paddingBottom: 2 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  muted: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  smsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md },
  smsText: { ...typography.body, color: colors.textPrimary, flex: 1 },
  submit: { marginTop: spacing.lg },
  cancel: { ...typography.body, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.md, padding: spacing.sm },
  hero: { borderRadius: radius.xl, padding: spacing.md, marginBottom: spacing.md, ...shadow(2) },
  heroTitle: { ...typography.h2, color: '#fff' },
  heroText: { ...typography.caption, color: colors.textOnDarkMuted, marginTop: 2 },
  heroBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderRadius: radius.md, paddingVertical: spacing.sm + 4, marginTop: spacing.md },
  heroBtnText: { fontWeight: '800', fontSize: 15, marginLeft: 6 },
  section: { ...typography.overline, color: colors.textSecondary, marginTop: spacing.sm, marginBottom: spacing.sm, marginLeft: spacing.xs },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm + 4, ...shadow(1) },
  cardTop: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs },
  title: { ...typography.h3, color: colors.textPrimary },
  state: { borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: 3 },
  stateText: { fontSize: 10, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  startBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, borderRadius: radius.md },
  startText: { color: '#fff', fontWeight: '800' },
  cancelBtn: { paddingHorizontal: spacing.md, minHeight: 44, borderRadius: radius.md, backgroundColor: colors.dangerLight, justifyContent: 'center' },
  cancelBtnText: { color: colors.danger, fontWeight: '700' },
  cancelled: { ...typography.caption, color: colors.danger, fontWeight: '700', marginTop: spacing.xs },
  tabs: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: radius.md, padding: 3, marginTop: spacing.md },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 38, borderRadius: radius.sm },
  tabOn: { backgroundColor: '#fff' },
  tabText: { fontWeight: '800', color: '#fff', fontSize: 13 },
  badge: { minWidth: 18, paddingHorizontal: 5, height: 18, borderRadius: 9, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
});
