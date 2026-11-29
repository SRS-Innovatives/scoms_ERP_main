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
import { fetchHostel } from '../services/campusService';

const tint = moduleColors.hostel;
const TYPE: Record<string, string> = { BOYS: "Boys' hostel", GIRLS: "Girls' hostel" };

function Row({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <View style={styles.row}>
      <View style={[styles.rowIcon, { backgroundColor: tint.soft }]}>
        <Icon name={icon} size={18} color={tint.solid} />
      </View>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue} numberOfLines={2}>{value}</Text>
    </View>
  );
}

/** The student's (active child's) hostel room and bed. */
export function HostelScreen() {
  const { isParent } = useParent();
  const q = useQuery({ queryKey: queryKeys.hostel, queryFn: fetchHostel });
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;
  if (!q.data) {
    return <EmptyView title="No hostel allocated" message={`${isParent ? 'Your child is' : 'You are'} not staying in the school hostel. Contact the hostel office to apply.`} />;
  }

  const bed = q.data;
  const h = bed.hostel;
  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
    >
      <View style={[styles.hero, { backgroundColor: tint.solid }]}>
        <Text style={styles.heroLabel}>{h?.type ? (TYPE[h.type] ?? h.type).toUpperCase() : 'HOSTEL'}</Text>
        <Text style={styles.heroTitle}>{h?.name ?? 'Hostel'}</Text>
        <View style={styles.room}>
          <View style={styles.roomBox}>
            <Text style={styles.roomValue}>{bed.roomNumber}</Text>
            <Text style={styles.roomLabel}>Room</Text>
          </View>
          <View style={styles.roomBox}>
            <Text style={styles.roomValue}>{bed.bedNumber}</Text>
            <Text style={styles.roomLabel}>Bed</Text>
          </View>
        </View>
      </View>

      <View style={styles.card}>
        {h?.warden ? <Row icon="person" label="Warden" value={h.warden} /> : null}
        {h?.messType ? <Row icon="restaurant" label="Mess" value={h.messType} /> : null}
        <Row icon="payments" label="Monthly hostel fee" value={`₹${Math.round(bed.monthlyFee).toLocaleString('en-IN')}`} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  hero: { borderRadius: radius.xl, padding: spacing.lg, marginBottom: spacing.md, ...shadow(2) },
  heroLabel: { ...typography.overline, color: 'rgba(255,255,255,0.8)' },
  heroTitle: { ...typography.h1, color: '#fff', marginTop: 2 },
  room: { flexDirection: 'row', marginTop: spacing.md },
  roomBox: { flex: 1, alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: radius.lg, paddingVertical: spacing.md, marginRight: spacing.sm },
  roomValue: { ...typography.display, color: '#fff' },
  roomLabel: { ...typography.caption, color: 'rgba(255,255,255,0.85)' },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, ...shadow(1) },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.xs + 2 },
  rowIcon: { width: 34, height: 34, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { ...typography.body, color: colors.textSecondary, marginLeft: spacing.sm, flex: 1 },
  rowValue: { ...typography.body, fontWeight: '700', color: colors.textPrimary, maxWidth: '55%', textAlign: 'right' },
});
