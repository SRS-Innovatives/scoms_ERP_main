import React, { useMemo, useState } from 'react';
import { Alert, FlatList, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Button } from '../../../components/Button';
import { TextField } from '../../../components/TextField';
import { Avatar } from '../../../components/Avatar';
import { queryKeys } from '../../../services/api/queryKeys';
import { localDateKey, longDate, timeLabel } from '../../../utils/dates';
import { Appointment, fetchAppointmentTeachers, fetchAppointments, bookAppointment } from '../services/serviceDeskService';

const tint = moduleColors.appointments;
const PURPOSE_MAX = 300;
const STATUS: Record<string, { text: string; fg: string; bg: string }> = {
  PENDING: { text: 'Waiting for approval', fg: colors.warning, bg: colors.warningLight },
  APPROVED: { text: 'Approved', fg: colors.success, bg: colors.successLight },
  REJECTED: { text: 'Declined', fg: colors.danger, bg: colors.dangerLight },
  COMPLETED: { text: 'Completed', fg: colors.textSecondary, bg: colors.surfaceMuted },
};

/** The next 14 days (today first), as local calendar dates. */
function nextDays(count = 14) {
  const out: { key: string; weekday: string; day: number; month: string }[] = [];
  for (let i = 0; i < count; i += 1) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    out.push({
      key: localDateKey(d),
      weekday: i === 0 ? 'Today' : d.toLocaleDateString('en-IN', { weekday: 'short' }),
      day: d.getDate(),
      month: d.toLocaleDateString('en-IN', { month: 'short' }),
    });
  }
  return out;
}

/** Half-hour slots across the school day: 09:00 … 16:30. */
const SLOTS = Array.from({ length: 16 }, (_, i) => {
  const mins = 9 * 60 + i * 30;
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
});

function BookingForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const teachers = useQuery({ queryKey: queryKeys.appointmentTeachers, queryFn: fetchAppointmentTeachers });
  const days = useMemo(() => nextDays(), []);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [date, setDate] = useState<string>(days[0].key);
  const [time, setTime] = useState<string | null>(null);
  const [purpose, setPurpose] = useState('');

  const book = useMutation({
    mutationFn: () => bookAppointment({ staffId: staffId as string, slotDate: date, slotTime: time as string, ...(purpose.trim() ? { purpose: purpose.trim() } : {}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.appointments });
      Alert.alert('Requested', 'Your request has been sent. You will be notified when the teacher responds.');
      onDone();
    },
    onError: (err: any) => Alert.alert('Could not book', err?.response?.data?.message || 'Please try again.'),
  });

  // a slot earlier today than "now" cannot be requested
  const nowKey = (() => {
    const n = new Date();
    return `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`;
  })();
  const slotPast = (s: string) => date === localDateKey() && s <= nowKey;

  if (teachers.isLoading) return <LoadingView />;
  if (teachers.isError) return <ErrorView onRetry={teachers.refetch} />;
  if (!teachers.data?.length) {
    return <EmptyView title="No teachers available" message="You can book with the teachers of your class once the timetable is set up." />;
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.label}>1. Who would you like to meet?</Text>
      {teachers.data.map((t) => {
        const on = staffId === t.id;
        return (
          <TouchableOpacity key={t.id} onPress={() => setStaffId(t.id)} style={[styles.teacher, on && styles.teacherOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
            <Avatar name={t.name} size={38} />
            <View style={styles.flex}>
              <Text style={styles.teacherName}>{t.name}</Text>
              {t.designation ? <Text style={styles.teacherSub}>{t.designation}</Text> : null}
            </View>
            {on ? <Icon name="check-circle" size={22} color={tint.solid} /> : null}
          </TouchableOpacity>
        );
      })}

      <Text style={styles.label}>2. Pick a day</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {days.map((d) => {
          const on = date === d.key;
          return (
            <TouchableOpacity key={d.key} onPress={() => { setDate(d.key); setTime(null); }} style={[styles.dayChip, on && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
              <Text style={[styles.dayWeek, on && styles.chipTextOn]}>{d.weekday}</Text>
              <Text style={[styles.dayNum, on && styles.chipTextOn]}>{d.day}</Text>
              <Text style={[styles.dayWeek, on && styles.chipTextOn]}>{d.month}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <Text style={styles.label}>3. Pick a time</Text>
      <View style={styles.slotGrid}>
        {SLOTS.map((s) => {
          const past = slotPast(s);
          const on = time === s;
          return (
            <TouchableOpacity key={s} disabled={past} onPress={() => setTime(s)} style={[styles.slot, on && styles.chipOn, past && styles.slotOff]} accessibilityRole="button" accessibilityState={{ selected: on, disabled: past }}>
              <Text style={[styles.slotText, on && styles.chipTextOn]}>{timeLabel(s)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <TextField label="Reason (optional)" value={purpose} onChangeText={setPurpose} multiline maxLength={PURPOSE_MAX} />
      <Button label="Request appointment" onPress={() => book.mutate()} loading={book.isPending} disabled={!staffId || !time} />
      <Text style={styles.cancel} onPress={onDone} accessibilityRole="button">Cancel</Text>
    </ScrollView>
  );
}

/** Counselling / mentoring appointments with the teachers of the student's class. */
export function AppointmentsScreen() {
  const q = useQuery({ queryKey: queryKeys.appointments, queryFn: fetchAppointments });
  const [booking, setBooking] = useState(false);

  if (booking) return <BookingForm onDone={() => setBooking(false)} />;
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={q.data}
      keyExtractor={(a: Appointment) => a.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListHeaderComponent={
        <TouchableOpacity onPress={() => setBooking(true)} style={[styles.newBtn, { backgroundColor: tint.solid }]} accessibilityRole="button">
          <Icon name="event-available" size={20} color="#fff" />
          <Text style={styles.newText}>Book an appointment</Text>
        </TouchableOpacity>
      }
      ListEmptyComponent={<EmptyView title="No appointments yet" message="Request a counselling or mentoring slot with one of your teachers." />}
      renderItem={({ item }) => {
        const st = STATUS[item.status] ?? STATUS.PENDING;
        const who = item.staff ? `${item.staff.firstName} ${item.staff.lastName}`.trim() : 'Teacher';
        return (
          <View style={styles.card}>
            <View style={styles.cardTop}>
              <Text style={styles.cardTitle} numberOfLines={1}>{who}</Text>
              <View style={[styles.badge, { backgroundColor: st.bg }]}>
                <Text style={[styles.badgeText, { color: st.fg }]}>{st.text}</Text>
              </View>
            </View>
            <View style={styles.when}>
              <Icon name="event" size={16} color={colors.textSecondary} />
              <Text style={styles.whenText}>{longDate(item.slotDate)} · {timeLabel(item.slotTime)}</Text>
            </View>
            {item.purpose ? <Text style={styles.purpose} numberOfLines={3}>{item.purpose}</Text> : null}
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, marginLeft: spacing.sm },
  content: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  newBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: radius.lg, paddingVertical: spacing.sm + 2, marginBottom: spacing.md },
  newText: { ...typography.body, fontWeight: '700', color: '#fff', marginLeft: spacing.xs },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { ...typography.body, fontWeight: '700', color: colors.textPrimary, flex: 1, marginRight: spacing.sm },
  badge: { borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { ...typography.caption, fontWeight: '800' },
  when: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs + 2 },
  whenText: { ...typography.caption, color: colors.textPrimary, marginLeft: spacing.xs, fontWeight: '600' },
  purpose: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs },
  label: { ...typography.body, fontWeight: '800', color: colors.textPrimary, marginTop: spacing.md, marginBottom: spacing.sm },
  teacher: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.sm + 2, marginBottom: spacing.xs + 2, borderWidth: 2, borderColor: 'transparent', ...shadow(1) },
  teacherOn: { borderColor: tint.solid },
  teacherName: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  teacherSub: { ...typography.caption, color: colors.textSecondary },
  chipRow: { paddingRight: spacing.md },
  dayChip: { width: 60, alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: spacing.sm, marginRight: spacing.sm, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: tint.solid, borderColor: tint.solid },
  chipTextOn: { color: '#fff' },
  dayWeek: { ...typography.caption, fontSize: 11, color: colors.textSecondary },
  dayNum: { ...typography.h3, color: colors.textPrimary },
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.md },
  slot: { backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.sm + 2, paddingVertical: spacing.sm, marginRight: spacing.sm, marginBottom: spacing.sm, borderWidth: 1, borderColor: colors.border },
  slotOff: { opacity: 0.35 },
  slotText: { ...typography.caption, fontWeight: '700', color: colors.textPrimary },
  cancel: { ...typography.body, color: colors.textSecondary, textAlign: 'center', padding: spacing.md },
});
