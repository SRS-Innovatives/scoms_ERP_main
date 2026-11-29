import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useQuery } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { useParent } from '../../../store/ParentContext';
import { queryKeys } from '../../../services/api/queryKeys';
import { fetchMyHouse } from '../services/recordsService';

const tint = moduleColors.house;
const ordinal = (n: number) => {
  const v = n % 100;
  const s = ['th', 'st', 'nd', 'rd'];
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
/** A house colour comes from the school; fall back if it is not a valid hex. */
const safeColor = (c?: string | null) => (c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : tint.solid);

/** The student's house: standing, points, mentor and the latest point entries. */
export function HouseScreen() {
  const { isParent } = useParent();
  const q = useQuery({ queryKey: queryKeys.house, queryFn: fetchMyHouse });
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;
  if (!q.data) {
    return <EmptyView title="No house yet" message={`${isParent ? 'Your child has' : 'You have'} not been placed in a house. The school office assigns houses.`} />;
  }

  const { house, standings, recentPoints } = q.data;
  const hue = safeColor(house.color);
  const top = Math.max(...standings.map((h) => h.points), 1);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[hue]} />}
    >
      <View style={[styles.hero, { backgroundColor: hue }]}>
        <Text style={styles.heroLabel}>{isParent ? 'MY CHILD’S HOUSE' : 'MY HOUSE'}</Text>
        <Text style={styles.heroName}>{house.name}</Text>
        {house.description ? <Text style={styles.heroDesc} numberOfLines={3}>{house.description}</Text> : null}
        <View style={styles.stats}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{house.rank ? ordinal(house.rank) : '—'}</Text>
            <Text style={styles.statLabel}>of {house.totalHouses}</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{house.points}</Text>
            <Text style={styles.statLabel}>points</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{house.members}</Text>
            <Text style={styles.statLabel}>members</Text>
          </View>
        </View>
        {house.mentorName ? (
          <View style={styles.mentor}>
            <Icon name="school" size={16} color="#fff" />
            <Text style={styles.mentorText}>House mentor: {house.mentorName}</Text>
          </View>
        ) : null}
      </View>

      <Text style={styles.section}>Standings</Text>
      <View style={styles.card}>
        {standings.map((h) => (
          <View key={h.id} style={styles.standRow}>
            <Text style={[styles.rank, h.id === house.id && { color: hue }]}>{h.rank}</Text>
            <View style={styles.standBody}>
              <View style={styles.standTop}>
                <Text style={[styles.standName, h.id === house.id && styles.standMine]} numberOfLines={1}>{h.name}</Text>
                <Text style={styles.standPts}>{h.points}</Text>
              </View>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${Math.max(3, Math.round((h.points / top) * 100))}%`, backgroundColor: safeColor(h.color) }]} />
              </View>
            </View>
          </View>
        ))}
      </View>

      <Text style={styles.section}>Recent points</Text>
      <View style={styles.card}>
        {recentPoints.length === 0 ? (
          <Text style={styles.none}>No points have been awarded yet.</Text>
        ) : (
          recentPoints.map((p) => (
            <View key={p.id} style={styles.pointRow}>
              <Text style={[styles.pointValue, p.points < 0 && styles.pointNeg]}>{p.points > 0 ? `+${p.points}` : p.points}</Text>
              <Text style={styles.pointReason} numberOfLines={2}>{p.reason || 'Points awarded'}</Text>
              <Text style={styles.pointDate}>{day(p.createdAt)}</Text>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  hero: { borderRadius: radius.xl, padding: spacing.lg, ...shadow(2) },
  heroLabel: { ...typography.overline, color: 'rgba(255,255,255,0.8)' },
  heroName: { ...typography.display, color: '#fff', marginTop: 2 },
  heroDesc: { ...typography.body, color: 'rgba(255,255,255,0.9)', marginTop: spacing.xs },
  stats: { flexDirection: 'row', marginTop: spacing.md, backgroundColor: 'rgba(0,0,0,0.18)', borderRadius: radius.lg, paddingVertical: spacing.sm },
  stat: { flex: 1, alignItems: 'center' },
  statValue: { ...typography.h2, color: '#fff' },
  statLabel: { ...typography.caption, color: 'rgba(255,255,255,0.85)' },
  mentor: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.md },
  mentorText: { ...typography.caption, color: '#fff', marginLeft: spacing.xs, fontWeight: '700' },
  section: { ...typography.h3, fontWeight: '700', color: colors.textPrimary, marginTop: spacing.lg, marginBottom: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, ...shadow(1) },
  standRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.xs + 2 },
  rank: { width: 24, ...typography.h3, color: colors.textSecondary, textAlign: 'center' },
  standBody: { flex: 1, marginLeft: spacing.sm },
  standTop: { flexDirection: 'row', justifyContent: 'space-between' },
  standName: { ...typography.body, color: colors.textPrimary, flex: 1 },
  standMine: { fontWeight: '800' },
  standPts: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceMuted, marginTop: 4, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  none: { ...typography.body, color: colors.textSecondary },
  pointRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.xs + 2 },
  pointValue: { width: 48, ...typography.body, fontWeight: '800', color: colors.success },
  pointNeg: { color: colors.danger },
  pointReason: { ...typography.body, color: colors.textPrimary, flex: 1 },
  pointDate: { ...typography.caption, color: colors.textSecondary, marginLeft: spacing.sm },
});
