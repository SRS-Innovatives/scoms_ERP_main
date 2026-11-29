import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { useParent } from '../../../store/ParentContext';
import { queryKeys } from '../../../services/api/queryKeys';
import { BookLoan, fetchLibrary, renewLoan } from '../services/campusService';

const tint = moduleColors.library;
const DAY = 86_400_000;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/** Whole days from today to the due date (negative = overdue), by calendar date. */
function daysLeft(dueIso: string): number {
  const due = new Date(dueIso);
  const a = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
  const now = new Date();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((a - b) / DAY);
}

function dueBadge(left: number): { text: string; fg: string; bg: string } {
  if (left < 0) return { text: `Overdue by ${-left} day${left === -1 ? '' : 's'}`, fg: colors.danger, bg: colors.dangerLight };
  if (left === 0) return { text: 'Due today', fg: colors.warning, bg: colors.warningLight };
  if (left <= 3) return { text: `Due in ${left} day${left === 1 ? '' : 's'}`, fg: colors.warning, bg: colors.warningLight };
  return { text: `Due ${day(new Date(Date.now() + left * DAY).toISOString())}`, fg: colors.success, bg: colors.successLight };
}

function CurrentLoan({ loan, canRenew, renewing, onRenew }: { loan: BookLoan; canRenew: boolean; renewing: boolean; onRenew: () => void }) {
  const left = daysLeft(loan.dueDate);
  const badge = dueBadge(left);
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={[styles.iconBox, { backgroundColor: tint.soft }]}>
          <Icon name="menu-book" size={22} color={tint.solid} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.title} numberOfLines={2}>{loan.book?.title ?? 'Book'}</Text>
          {loan.book?.author ? <Text style={styles.author} numberOfLines={1}>{loan.book.author}</Text> : null}
        </View>
      </View>
      <View style={styles.metaRow}>
        <View style={[styles.badge, { backgroundColor: badge.bg }]}>
          <Text style={[styles.badgeText, { color: badge.fg }]}>{badge.text}</Text>
        </View>
        <Text style={styles.meta}>Issued {day(loan.issuedAt)}</Text>
      </View>
      {loan.fineAmount > 0 && !loan.finePaid ? (
        <View style={styles.fine}>
          <Icon name="warning" size={16} color={colors.danger} />
          <Text style={styles.fineText}>Fine {rupees(loan.fineAmount)} — pay at the library desk</Text>
        </View>
      ) : null}
      {canRenew ? (
        left < 0 ? (
          <Text style={styles.note}>Overdue books must be returned at the library desk before renewal.</Text>
        ) : (
          <TouchableOpacity onPress={onRenew} disabled={renewing} style={[styles.renew, renewing && styles.renewOff]} accessibilityRole="button" accessibilityLabel={`Renew ${loan.book?.title ?? 'book'}`}>
            {renewing ? <ActivityIndicator size="small" color={tint.solid} /> : <Icon name="autorenew" size={18} color={tint.solid} />}
            <Text style={styles.renewText}>{renewing ? 'Renewing…' : 'Renew for 14 days'}</Text>
          </TouchableOpacity>
        )
      ) : null}
    </View>
  );
}

/** The student's (active child's) library loans: what is out now, due dates, fines, history. */
export function LibraryScreen() {
  const { isParent } = useParent();
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: queryKeys.library, queryFn: fetchLibrary });
  const [renewingId, setRenewingId] = useState<string | null>(null);

  const renew = useMutation({
    mutationFn: renewLoan,
    onMutate: (id: string) => setRenewingId(id),
    onSuccess: (message) => {
      Alert.alert('Renewed', message);
      queryClient.invalidateQueries({ queryKey: queryKeys.library });
    },
    onError: (err: any) => Alert.alert('Could not renew', err?.response?.data?.message || 'Please try again, or visit the library desk.'),
    onSettled: () => setRenewingId(null),
  });

  const { current, history } = useMemo(() => {
    const all = q.data ?? [];
    return {
      current: all.filter((l) => l.status === 'ISSUED').sort((a, b) => +new Date(a.dueDate) - +new Date(b.dueDate)),
      history: all.filter((l) => l.status !== 'ISSUED'),
    };
  }, [q.data]);

  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;
  if (!q.data?.length) return <EmptyView title="No library records" message="Books borrowed from the school library will appear here." />;

  const owed = current.reduce((sum, l) => sum + (l.finePaid ? 0 : l.fineAmount), 0);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
    >
      <View style={[styles.summary, { backgroundColor: tint.solid }]}>
        <View style={styles.sumItem}>
          <Text style={styles.sumValue}>{current.length}</Text>
          <Text style={styles.sumLabel}>borrowed now</Text>
        </View>
        <View style={styles.sumItem}>
          <Text style={styles.sumValue}>{current.filter((l) => daysLeft(l.dueDate) < 0).length}</Text>
          <Text style={styles.sumLabel}>overdue</Text>
        </View>
        <View style={styles.sumItem}>
          <Text style={styles.sumValue}>{rupees(owed)}</Text>
          <Text style={styles.sumLabel}>fines due</Text>
        </View>
      </View>

      <Text style={styles.section}>Borrowed now</Text>
      {current.length === 0 ? (
        <Text style={styles.none}>{isParent ? 'Your child has' : 'You have'} no books out right now.</Text>
      ) : (
        current.map((l) => (
          <CurrentLoan key={l.id} loan={l} canRenew={!isParent} renewing={renewingId === l.id} onRenew={() => renew.mutate(l.id)} />
        ))
      )}

      {history.length ? (
        <>
          <Text style={styles.section}>Returned</Text>
          <View style={styles.histCard}>
            {history.map((l) => (
              <View key={l.id} style={styles.histRow}>
                <View style={styles.flex}>
                  <Text style={styles.histTitle} numberOfLines={1}>{l.book?.title ?? 'Book'}</Text>
                  <Text style={styles.meta}>
                    {day(l.issuedAt)}{l.returnedAt ? ` → ${day(l.returnedAt)}` : ''}
                  </Text>
                </View>
                {l.fineAmount > 0 ? (
                  <Text style={[styles.histFine, l.finePaid && styles.histFinePaid]}>
                    {l.finePaid ? `Fine ${rupees(l.fineAmount)} paid` : `Fine ${rupees(l.fineAmount)}`}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  flex: { flex: 1 },
  summary: { flexDirection: 'row', borderRadius: radius.xl, paddingVertical: spacing.md, ...shadow(2) },
  sumItem: { flex: 1, alignItems: 'center' },
  sumValue: { ...typography.h2, color: '#fff' },
  sumLabel: { ...typography.caption, color: 'rgba(255,255,255,0.85)' },
  section: { ...typography.h3, fontWeight: '700', color: colors.textPrimary, marginTop: spacing.lg, marginBottom: spacing.sm },
  none: { ...typography.body, color: colors.textSecondary },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  row: { flexDirection: 'row', alignItems: 'center' },
  iconBox: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  title: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  author: { ...typography.caption, color: colors.textSecondary, marginTop: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm },
  badge: { borderRadius: radius.full, paddingHorizontal: 12, paddingVertical: 4 },
  badgeText: { ...typography.caption, fontWeight: '800' },
  meta: { ...typography.caption, color: colors.textSecondary },
  fine: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.dangerLight, borderRadius: radius.md, padding: spacing.sm, marginTop: spacing.sm },
  fineText: { ...typography.caption, color: colors.danger, fontWeight: '700', marginLeft: spacing.xs, flex: 1 },
  note: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.sm },
  renew: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: tint.solid, borderRadius: radius.md, paddingVertical: spacing.sm, marginTop: spacing.sm },
  renewOff: { opacity: 0.6 },
  renewText: { ...typography.body, fontWeight: '700', color: tint.solid, marginLeft: spacing.xs },
  histCard: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: spacing.md, ...shadow(1) },
  histRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm + 2, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  histTitle: { ...typography.body, fontWeight: '600', color: colors.textPrimary },
  histFine: { ...typography.caption, fontWeight: '700', color: colors.danger, marginLeft: spacing.sm },
  histFinePaid: { color: colors.success },
});
