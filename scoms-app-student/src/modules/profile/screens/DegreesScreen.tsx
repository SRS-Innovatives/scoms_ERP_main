import React from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useQuery } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { queryKeys } from '../../../services/api/queryKeys';
import { DegreeRecord, fetchMyDegrees } from '../services/recordsService';

const tint = moduleColors.degrees;
const STATUS: Record<DegreeRecord['status'], { text: string; fg: string; bg: string; hint: string }> = {
  ISSUED: { text: 'Issued', fg: colors.success, bg: colors.successLight, hint: 'Your degree has been issued.' },
  PENDING: { text: 'In progress', fg: colors.warning, bg: colors.warningLight, hint: 'The university is processing this degree.' },
  REVOKED: { text: 'Revoked', fg: colors.danger, bg: colors.dangerLight, hint: 'Please contact the college office.' },
};
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : null);

function Line({ icon, text }: { icon: string; text: string | null }) {
  if (!text) return null;
  return (
    <View style={styles.line}>
      <Icon name={icon} size={16} color={colors.textSecondary} />
      <Text style={styles.lineText}>{text}</Text>
    </View>
  );
}

/** Degree and convocation records (colleges / universities). */
export function DegreesScreen() {
  const q = useQuery({ queryKey: queryKeys.degrees, queryFn: fetchMyDegrees });
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={q.data}
      keyExtractor={(d) => d.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListEmptyComponent={<EmptyView title="No degree records yet" message="Your degree and convocation details appear here once the college adds them." />}
      renderItem={({ item }) => {
        const st = STATUS[item.status] ?? STATUS.PENDING;
        return (
          <View style={styles.card}>
            <View style={styles.top}>
              <View style={[styles.iconBox, { backgroundColor: tint.soft }]}>
                <Icon name="workspace-premium" size={26} color={tint.solid} />
              </View>
              <View style={[styles.badge, { backgroundColor: st.bg }]}>
                <Text style={[styles.badgeText, { color: st.fg }]}>{st.text}</Text>
              </View>
            </View>
            <Text style={styles.name}>{item.degreeName}</Text>
            <Text style={styles.hint}>{st.hint}</Text>
            <View style={styles.lines}>
              <Line icon="tag" text={item.degreeNumber ? `Degree no. ${item.degreeNumber}` : null} />
              <Line icon="event" text={date(item.convocationDate) ? `Convocation: ${date(item.convocationDate)}` : null} />
              <Line icon="check-circle" text={date(item.issuedDate) ? `Issued: ${date(item.issuedDate)}` : null} />
              <Line icon="account-balance" text={item.issuingInstitution ? `Conferred by ${item.issuingInstitution.name}` : null} />
            </View>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md, ...shadow(1) },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  iconBox: { width: 48, height: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  badge: { borderRadius: radius.full, paddingHorizontal: 12, paddingVertical: 4 },
  badgeText: { ...typography.caption, fontWeight: '800' },
  name: { ...typography.h3, fontWeight: '700', color: colors.textPrimary, marginTop: spacing.sm },
  hint: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  lines: { marginTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
  line: { flexDirection: 'row', alignItems: 'center', paddingVertical: 3 },
  lineText: { ...typography.caption, color: colors.textPrimary, marginLeft: spacing.xs, flex: 1 },
});
