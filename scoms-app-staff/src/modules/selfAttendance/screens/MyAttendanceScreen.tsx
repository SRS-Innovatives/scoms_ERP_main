import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useQuery } from '@tanstack/react-query';
import { colors, moduleColor, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { queryKeys } from '../../../services/api/queryKeys';
import { ymd } from '../../../utils/dates';
import { StaffDay, fetchMyAttendance } from '../services/myAttendanceService';

const tint = moduleColor('my_attendance');
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const STATUS: Record<string, { label: string; color: string; soft: string }> = {
  PRESENT: { label: 'Present', color: colors.success, soft: colors.successLight },
  LATE: { label: 'Late', color: colors.warning, soft: colors.warningLight },
  ABSENT: { label: 'Absent', color: colors.danger, soft: colors.dangerLight },
  HALF_DAY: { label: 'Half day', color: colors.info, soft: colors.infoLight },
  LEAVE: { label: 'On leave', color: colors.primary, soft: colors.primarySoft },
};
const statusOf = (s: string) => STATUS[s] ?? { label: s, color: colors.textSecondary, soft: colors.surfaceMuted };

// one ready-made style per status, so the calendar cells carry no inline style objects
const dayBg = StyleSheet.create(Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, { backgroundColor: v.soft }])));
const dayInk = StyleSheet.create(Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, { color: v.color }])));
const dayRing = StyleSheet.create(Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, { borderColor: v.color }])));

/** The calendar day of a stored date (it is midnight UTC — read the text, not the local time zone). */
const dayKey = (iso: string) => iso.slice(0, 10);
const monthName = (year: number, month: number) => new Date(year, month, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const longDay = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
};

/** Days of the month as a Monday-first grid: leading blanks, then 1..n. */
function gridFor(year: number, month: number): (number | null)[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  const count = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= count; d += 1) cells.push(d);
  return cells;
}

function Summary({ label, value, color, soft }: { label: string; value: number; color: string; soft: string }) {
  return (
    <View style={[styles.sum, { backgroundColor: soft }]}>
      <Text style={[styles.sumValue, { color }]}>{value}</Text>
      <Text style={[styles.sumLabel, { color }]}>{label}</Text>
    </View>
  );
}

/** My own attendance: a month at a time, with a punctuality score. Any staff role. */
export function MyAttendanceScreen() {
  const now = new Date();
  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [picked, setPicked] = useState<string | null>(null);
  const isCurrent = cursor.year === now.getFullYear() && cursor.month === now.getMonth();
  const todayKey = ymd(now);

  const q = useQuery({
    queryKey: [...queryKeys.myAttendance, cursor.year, cursor.month],
    queryFn: () => fetchMyAttendance(cursor.year, cursor.month),
    // a finished month never changes under you; the current one can
    staleTime: isCurrent ? 60_000 : 10 * 60_000,
  });

  const byDay = useMemo(() => {
    const map = new Map<string, StaffDay>();
    (q.data?.records ?? []).forEach((r) => map.set(dayKey(r.date), r));
    return map;
  }, [q.data]);
  const cells = useMemo(() => gridFor(cursor.year, cursor.month), [cursor]);

  const move = (delta: number) => {
    setPicked(null);
    setCursor((c) => {
      const d = new Date(c.year, c.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };
  const keyOf = (day: number) => `${cursor.year}-${String(cursor.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const pickedRecord = picked ? byDay.get(picked) : undefined;

  const header = (
    <View style={styles.monthBar}>
      <TouchableOpacity onPress={() => move(-1)} style={styles.navBtn} accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={8}>
        <Icon name="chevron-left" size={26} color={colors.primary} />
      </TouchableOpacity>
      <Text style={styles.monthTitle}>{monthName(cursor.year, cursor.month)}</Text>
      <TouchableOpacity onPress={() => move(1)} disabled={isCurrent} style={[styles.navBtn, isCurrent && styles.navOff]} accessibilityRole="button" accessibilityLabel="Next month" hitSlop={8}>
        <Icon name="chevron-right" size={26} color={isCurrent ? colors.disabled : colors.primary} />
      </TouchableOpacity>
    </View>
  );

  if (q.isLoading) return <View style={styles.container}>{header}<LoadingView /></View>;
  if (q.isError || !q.data) return <View style={styles.container}>{header}<ErrorView onRetry={q.refetch} /></View>;

  const d = q.data;
  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
    >
      {header}

      <View style={[styles.hero, { backgroundColor: tint.solid }]}>
        <Text style={styles.heroLabel}>PUNCTUALITY</Text>
        <Text style={styles.heroValue}>{d.totalMarked ? `${d.punctualityRate}%` : '—'}</Text>
        <Text style={styles.heroSub}>
          {d.totalMarked ? `${d.presentCount} of ${d.totalMarked} marked day${d.totalMarked === 1 ? '' : 's'} present` : 'Nothing marked for this month yet'}
        </Text>
      </View>

      <View style={styles.sums}>
        <Summary label="On time" value={d.presentCount - d.lateCount} color={STATUS.PRESENT.color} soft={STATUS.PRESENT.soft} />
        <Summary label="Late" value={d.lateCount} color={STATUS.LATE.color} soft={STATUS.LATE.soft} />
        <Summary label="Absent" value={d.absentCount} color={STATUS.ABSENT.color} soft={STATUS.ABSENT.soft} />
        <Summary label="Leave" value={d.leaveCount + d.halfDayCount} color={STATUS.LEAVE.color} soft={STATUS.LEAVE.soft} />
      </View>

      <View style={styles.calendar}>
        <View style={styles.weekRow}>
          {WEEKDAYS.map((w) => (
            <Text key={w} style={styles.weekday}>{w}</Text>
          ))}
        </View>
        <View style={styles.grid}>
          {cells.map((day, i) => {
            if (day === null) return <View key={`b${i}`} style={styles.cell} />;
            const key = keyOf(day);
            const rec = byDay.get(key);
            const st = rec ? statusOf(rec.status) : null;
            const future = key > todayKey;
            const sel = picked === key;
            return (
              <TouchableOpacity
                key={key}
                style={styles.cell}
                disabled={!rec}
                onPress={() => setPicked(sel ? null : key)}
                accessibilityRole="button"
                accessibilityLabel={`${longDay(key)}${st ? `, ${st.label}` : ''}`}
              >
                <View style={[styles.day, st && dayBg[rec?.status ?? ''], key === todayKey && styles.today, sel && [styles.selected, dayRing[rec?.status ?? ''] ?? styles.selectedDefault]]}>
                  <Text style={[styles.dayNum, future && styles.dayFuture, st && [styles.dayMarked, dayInk[rec?.status ?? '']]]}>{day}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {pickedRecord && picked ? (
        <View style={[styles.detail, { borderLeftColor: statusOf(pickedRecord.status).color }]}>
          <Text style={styles.detailDay}>{longDay(picked)}</Text>
          <Text style={[styles.detailStatus, { color: statusOf(pickedRecord.status).color }]}>{statusOf(pickedRecord.status).label}</Text>
          {pickedRecord.checkInTime || pickedRecord.checkOutTime ? (
            <Text style={styles.detailTimes}>
              {pickedRecord.checkInTime ? `In ${pickedRecord.checkInTime}` : ''}{pickedRecord.checkInTime && pickedRecord.checkOutTime ? '  ·  ' : ''}{pickedRecord.checkOutTime ? `Out ${pickedRecord.checkOutTime}` : ''}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text style={styles.hint}>Tap a coloured day for its details.</Text>
      )}

      <View style={styles.legend}>
        {Object.entries(STATUS).map(([k, s]) => (
          <View key={k} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: s.color }]} />
            <Text style={styles.legendText}>{s.label}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.md, paddingBottom: spacing.sm },
  monthTitle: { ...typography.h3, fontWeight: '800', color: colors.textPrimary },
  navBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, ...shadow(1) },
  navOff: { opacity: 0.5 },
  hero: { borderRadius: radius.xl, padding: spacing.lg, alignItems: 'center', ...shadow(2) },
  heroLabel: { ...typography.overline, color: 'rgba(255,255,255,0.8)' },
  heroValue: { fontSize: 44, fontWeight: '800', color: '#fff', marginTop: 2 },
  heroSub: { ...typography.caption, color: 'rgba(255,255,255,0.9)', marginTop: 2 },
  sums: { flexDirection: 'row', marginTop: spacing.md },
  sum: { flex: 1, alignItems: 'center', borderRadius: radius.lg, paddingVertical: spacing.sm + 2, marginRight: spacing.sm },
  sumValue: { ...typography.h2 },
  sumLabel: { ...typography.caption, fontWeight: '700' },
  calendar: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.sm, marginTop: spacing.md, ...shadow(1) },
  weekRow: { flexDirection: 'row' },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', ...typography.caption, fontWeight: '700', color: colors.textSecondary, paddingVertical: spacing.xs },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', padding: 2 },
  day: { width: '88%', height: '88%', borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: 0 },
  today: { borderWidth: 1.5, borderColor: colors.primary },
  selected: { borderWidth: 2 },
  selectedDefault: { borderColor: tint.solid },
  dayMarked: { fontWeight: '800' },
  dayNum: { ...typography.body, color: colors.textPrimary },
  dayFuture: { color: colors.disabled },
  detail: { backgroundColor: colors.surface, borderRadius: radius.lg, borderLeftWidth: 4, padding: spacing.md, marginTop: spacing.md, ...shadow(1) },
  detailDay: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  detailStatus: { ...typography.body, fontWeight: '800', marginTop: 2 },
  detailTimes: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  hint: { ...typography.caption, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.md },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: spacing.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', marginHorizontal: spacing.sm, marginVertical: 2 },
  legendDot: { width: 10, height: 10, borderRadius: 5, marginRight: 4 },
  legendText: { ...typography.caption, color: colors.textSecondary },
});
