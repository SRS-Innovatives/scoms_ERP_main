import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { Button } from '../../../components/Button';
import { TextField } from '../../../components/TextField';
import { queryKeys } from '../../../services/api/queryKeys';
import { fetchRequestForm, sendMeetingRequest } from '../services/meetingsService';

const tint = moduleColors.online_meetings ?? moduleColors.ptm;
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const TIMES = Array.from({ length: 23 }, (_, i) => `${pad(8 + Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`); // 08:00 … 19:00
const MAX_SLOTS = 3;

interface Slot { date: string; time: string }

/** a chip-like choice (the student app has no Chip component) */
function Choice({ label, selected, onPress, disabled }: { label: string; selected: boolean; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.choice, selected && { backgroundColor: tint.solid, borderColor: tint.solid }, disabled && styles.choiceOff]}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
    >
      <Text style={[styles.choiceText, selected && styles.choiceTextOn]}>{label}</Text>
    </Pressable>
  );
}

/**
 * "Ask for a meeting" — the parent picks a teacher of the child's class, what it is about, a short message and
 * up to 3 times that suit them. Sundays and school holidays are greyed out (the server refuses them too).
 */
export function RequestMeetingForm({ studentId, onDone, onCancel }: { studentId?: string; onDone: () => void; onCancel: () => void }) {
  const formQuery = useQuery({ queryKey: [...queryKeys.meetings, 'request-form', studentId ?? ''], queryFn: () => fetchRequestForm(studentId), staleTime: 5 * 60_000 });
  const [staffId, setStaffId] = useState<string | null>(null);
  const [topic, setTopic] = useState('STUDIES');
  const [message, setMessage] = useState('');
  const [slots, setSlots] = useState<Slot[]>([]);
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState('16:00');

  const form = formQuery.data;
  const off = useMemo(() => new Map((form?.offDays ?? []).map((o) => [o.date, o.label])), [form]);
  const days = useMemo(() => {
    const out: Date[] = [];
    const t = new Date();
    for (let i = 0; i <= (form?.maxDaysAhead ?? 60); i += 1) out.push(new Date(t.getFullYear(), t.getMonth(), t.getDate() + i));
    return out;
  }, [form?.maxDaysAhead]);

  const send = useMutation({
    mutationFn: () => sendMeetingRequest({
      studentId: form?.child?.id ?? studentId,
      staffId: (staffId ?? form?.teachers[0]?.id)!,
      topic,
      message: message.trim() || undefined,
      preferredTimes: slots.map((s) => new Date(`${s.date}T${s.time}:00`).toISOString()),
    }),
    onSuccess: (msg) => { Alert.alert('Request sent', msg); onDone(); },
    onError: (err: any) => Alert.alert('Not sent', err?.response?.data?.message || 'Please try again.'),
  });

  if (formQuery.isLoading) return <LoadingView />;
  if (formQuery.isError || !form) return <ErrorView onRetry={formQuery.refetch} />;

  const closed = (text: string) => (
    <View style={styles.container}>
      <View style={[styles.card, styles.content]}><Text style={styles.muted}>{text}</Text></View>
      <Text style={styles.cancel} onPress={onCancel}>Back</Text>
    </View>
  );
  if (!form.enabled) return closed('Your school has turned off meeting requests. Please contact the school office.');
  if (!form.teachers.length) return closed('No teachers are linked to your child’s class yet. Please contact the school office.');

  const chosenTeacher = staffId ?? form.teachers[0].id;
  const addSlot = () => {
    if (!day) { Alert.alert('Choose a day', 'Tap a day first, then a time.'); return; }
    const at = new Date(`${day}T${time}:00`);
    if (at.getTime() < Date.now() + 3600_000) { Alert.alert('Too soon', 'Choose a time at least 1 hour from now.'); return; }
    if (slots.some((s) => s.date === day && s.time === time)) return;
    setSlots((s) => [...s, { date: day, time }].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)));
    setDay(null);
  };
  const label = (s: Slot) => new Date(`${s.date}T${s.time}:00`).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={[styles.hero, { backgroundColor: tint.solid }]}>
        <Text style={styles.heroTitle}>Ask for a meeting{form.child ? ` about ${form.child.name}` : ''}</Text>
        <Text style={styles.heroText}>The teacher accepts one of your times (or suggests another) — or replies why not.</Text>
      </View>

      <Text style={styles.label}>Teacher</Text>
      {form.teachers.map((t) => (
        <Pressable key={t.id} onPress={() => setStaffId(t.id)} style={[styles.teacher, chosenTeacher === t.id && { borderColor: tint.solid, backgroundColor: tint.soft }]} accessibilityRole="radio" accessibilityState={{ checked: chosenTeacher === t.id }}>
          <Icon name={chosenTeacher === t.id ? 'radio-button-checked' : 'radio-button-unchecked'} size={20} color={chosenTeacher === t.id ? tint.solid : colors.textSecondary} />
          <View style={styles.flex}>
            <Text style={styles.teacherName}>{t.name}</Text>
            <Text style={styles.muted}>{[t.classTeacher ? 'Class teacher' : null, t.subjects.join(', ') || null].filter(Boolean).join(' · ')}</Text>
          </View>
        </Pressable>
      ))}

      <Text style={styles.label}>About</Text>
      <View style={styles.wrap}>
        {Object.entries(form.topics).map(([k, l]) => <Choice key={k} label={l} selected={topic === k} onPress={() => setTopic(k)} />)}
      </View>

      <TextField label="Message (optional)" value={message} onChangeText={setMessage} placeholder="What would you like to talk about?" maxLength={500} multiline />

      <Text style={styles.label}>Times that suit you ({slots.length}/{MAX_SLOTS})</Text>
      {slots.map((s, i) => (
        <View key={`${s.date}${s.time}`} style={styles.slot}>
          <Icon name="event" size={18} color={tint.solid} />
          <Text style={[styles.flex, styles.slotText]}>{label(s)}</Text>
          <Pressable onPress={() => setSlots((x) => x.filter((_, j) => j !== i))} hitSlop={10} accessibilityLabel="Remove this time"><Icon name="close" size={20} color={colors.textSecondary} /></Pressable>
        </View>
      ))}
      {slots.length < MAX_SLOTS ? (
        <View style={styles.card}>
          <Text style={styles.small}>Day — Sundays and holidays can't be chosen</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {days.map((d) => {
              const key = ymd(d);
              const isOff = off.has(key);
              const on = day === key;
              return (
                <Pressable key={key} disabled={isOff} onPress={() => setDay(key)} style={[styles.day, on && { backgroundColor: tint.solid }, isOff && styles.dayOff]} accessibilityLabel={`${d.toDateString()}${isOff ? `, ${off.get(key)}` : ''}`} accessibilityState={{ selected: on, disabled: isOff }}>
                  <Text style={[styles.dow, on && styles.onDay, isOff && styles.offText]}>{d.toLocaleDateString('en-IN', { weekday: 'short' }).toUpperCase()}</Text>
                  <Text style={[styles.num, on && styles.onDay, isOff && styles.offText]}>{d.getDate()}</Text>
                  <Text style={[styles.mon, on && styles.onDay, isOff && styles.offText]}>{isOff ? 'Off' : d.toLocaleDateString('en-IN', { month: 'short' })}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Text style={styles.small}>Time</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {TIMES.map((t) => <Choice key={t} label={t} selected={time === t} onPress={() => setTime(t)} />)}
          </ScrollView>
          <Pressable onPress={addSlot} style={[styles.addBtn, { borderColor: tint.solid }]} accessibilityRole="button">
            <Icon name="add" size={18} color={tint.solid} />
            <Text style={[styles.addText, { color: tint.solid }]}>Add this time</Text>
          </Pressable>
        </View>
      ) : null}

      <Button label="Send request" onPress={() => send.mutate()} loading={send.isPending} disabled={!slots.length} color={tint.solid} style={styles.submit} />
      <Text style={styles.cancel} onPress={onCancel}>Cancel</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  flex: { flex: 1, marginLeft: spacing.sm },
  hero: { borderRadius: radius.xl, padding: spacing.md, marginBottom: spacing.sm, ...shadow(2) },
  heroTitle: { ...typography.h2, color: '#fff' },
  heroText: { ...typography.caption, color: colors.textOnDarkMuted, marginTop: 2 },
  label: { ...typography.caption, fontWeight: '700', color: colors.textPrimary, marginTop: spacing.md, marginBottom: spacing.sm },
  small: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.xs, marginTop: spacing.xs },
  muted: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.xs },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, ...shadow(1) },
  teacher: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.sm + 4, marginBottom: spacing.sm },
  teacherName: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  choice: { borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: spacing.md, paddingVertical: 7 },
  choiceOff: { opacity: 0.4 },
  choiceText: { ...typography.caption, fontWeight: '700', color: colors.textPrimary },
  choiceTextOn: { color: '#fff' },
  day: { width: 54, paddingVertical: spacing.sm, borderRadius: radius.md, backgroundColor: colors.background, alignItems: 'center', borderWidth: 1, borderColor: colors.border },
  dayOff: { backgroundColor: colors.surfaceMuted, borderColor: colors.surfaceMuted },
  dow: { fontSize: 10, fontWeight: '700', color: colors.textSecondary },
  num: { ...typography.h3, color: colors.textPrimary },
  mon: { fontSize: 11, color: colors.textSecondary },
  onDay: { color: '#fff' },
  offText: { color: colors.disabled },
  slot: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.sm + 4, marginBottom: spacing.sm, ...shadow(1) },
  slotText: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderRadius: radius.md, minHeight: 44, marginTop: spacing.sm },
  addText: { fontWeight: '800', marginLeft: 4 },
  submit: { marginTop: spacing.lg },
  cancel: { ...typography.body, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.md, padding: spacing.sm },
});
