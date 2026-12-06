import React from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { colors, moduleColors, radius, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Card } from '../../../components/Card';
import { fetchAttendanceSummary } from '../services/attendanceService';
import { queryKeys } from '../../../services/api/queryKeys';

/** Green from 75 %, amber from 60 %, red below — the usual school minimum is 75 %. */
const toneOf = (pct: number) => (pct >= 75 ? colors.success : pct >= 60 ? colors.warning : colors.danger);

export function AttendanceScreen() {
  const { data, isLoading, isError, refetch, isRefetching } = useQuery({
    queryKey: queryKeys.attendance,
    queryFn: fetchAttendanceSummary,
  });

  if (isLoading) return <LoadingView />;
  if (isError || !data) return <ErrorView onRetry={refetch} />;
  // nothing marked yet: the server answers 100 % for 0 of 0 — say what is really true
  if (!data.totalClasses) {
    return <EmptyView icon="event-available" title="No attendance recorded yet" message="Attendance appears here once teachers start marking it." />;
  }
  const pct = Math.round(data.percentage);
  const tone = toneOf(pct);

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={data.subjectBreakdown}
      keyExtractor={(item) => item.subject}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { refetch(); }} colors={[colors.primary]} />}
      ListHeaderComponent={
        <>
          <Card style={styles.summaryCard}>
            <Text style={[styles.percentage, { color: tone }]}>{pct}%</Text>
            <Text style={styles.subtitle}>Overall attendance</Text>
            <View style={styles.track}><View style={[styles.fill, { width: `${Math.min(100, pct)}%`, backgroundColor: tone }]} /></View>
            {pct < 75 ? <Text style={[styles.note, { color: tone }]}>Below 75% — please speak to the class teacher.</Text> : null}
            <View style={styles.row}>
              <Stat value={data.presentCount} label="Present" color={colors.success} />
              <Stat value={data.absentCount} label="Absent" color={colors.danger} />
              <Stat value={data.totalClasses} label="Total" color={colors.textPrimary} />
            </View>
          </Card>
          {data.subjectBreakdown.length > 0 ? <Text style={styles.section}>BY SUBJECT</Text> : null}
        </>
      }
      renderItem={({ item }) => {
        const p = Math.round(item.percentage);
        return (
          <Card style={styles.subjectCard}>
            <View style={styles.subjectRow}>
              <Text style={styles.subjectName} numberOfLines={1}>{item.subject}</Text>
              <Text style={[styles.subjectPercent, { color: toneOf(p) }]}>{p}%</Text>
            </View>
            <View style={styles.trackSmall}><View style={[styles.fill, { width: `${Math.min(100, p)}%`, backgroundColor: toneOf(p) }]} /></View>
            <Text style={styles.subjectMeta}>{item.present} of {item.total} classes attended</Text>
          </Card>
        );
      }}
    />
  );
}

function Stat({ value, label, color }: { value: number; label: string; color: string }) {
  return (
    <View style={styles.statBlock}>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  summaryCard: { marginBottom: spacing.md, borderTopWidth: 4, borderTopColor: moduleColors.attendance.solid },
  percentage: { ...typography.h1, fontSize: 44, textAlign: 'center' },
  subtitle: { ...typography.body, color: colors.textSecondary, textAlign: 'center', marginBottom: spacing.md },
  track: { height: 10, borderRadius: radius.full, backgroundColor: colors.surfaceMuted, overflow: 'hidden', marginBottom: spacing.sm },
  trackSmall: { height: 6, borderRadius: radius.full, backgroundColor: colors.surfaceMuted, overflow: 'hidden', marginTop: spacing.sm },
  fill: { height: '100%', borderRadius: radius.full },
  note: { ...typography.caption, fontWeight: '700', textAlign: 'center', marginBottom: spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-around', marginTop: spacing.sm },
  statBlock: { alignItems: 'center', minWidth: 72 },
  statValue: { ...typography.h2 },
  statLabel: { ...typography.caption, color: colors.textSecondary },
  section: { ...typography.overline, color: colors.textSecondary, marginBottom: spacing.sm, marginLeft: spacing.xs },
  subjectCard: { marginBottom: spacing.sm },
  subjectRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  subjectName: { ...typography.h3, color: colors.textPrimary, flex: 1, marginRight: spacing.sm },
  subjectPercent: { ...typography.h3, fontWeight: '800' },
  subjectMeta: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs },
});
