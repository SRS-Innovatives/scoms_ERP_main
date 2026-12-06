import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColor, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Button } from '../../../components/Button';
import { Chip, ChipTone } from '../../../components/Chip';
import { ChainBadge } from '../../../components/ChainBadge';
import { TextField } from '../../../components/TextField';
import { queryKeys } from '../../../services/api/queryKeys';
import { parseDayMonthYear, shortDate, startOfToday } from '../../../utils/dates';
import {
  CATEGORIES,
  Expense,
  ExpenseCategory,
  ExpenseStatus,
  STATUS_FILTERS,
  categoryLabel,
  createExpense,
  deleteExpense,
  fetchExpensePage,
  fetchSummary,
  parseAmount,
  rupees,
} from '../services/expensesService';

const tint = moduleColor('expenses');
const TONE: Record<string, { label: string; tone: ChipTone }> = {
  PENDING: { label: 'Pending', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'info' },
  PAID: { label: 'Paid', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
};
const dmy = (d: Date) => `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
/** The stored calendar day, read from its text so no time zone moves it. */
const dayOf = (iso: string) => shortDate(new Date(`${iso.slice(0, 10)}T12:00:00`));

function LogForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('OTHER');
  const [amountText, setAmountText] = useState('');
  const [dateText, setDateText] = useState(dmy(startOfToday()));
  const [description, setDescription] = useState('');

  const amount = amountText.trim() ? parseAmount(amountText) : null;
  const amountError = amountText.trim() && amount === null ? 'Enter an amount like 2500 or 2500.50' : undefined;
  const parsed = parseDayMonthYear(dateText); // an expense is never dated in the future
  const dateError = 'error' in parsed ? parsed.error : undefined;
  const day = 'day' in parsed ? parsed.day : null;

  const save = useMutation({
    mutationFn: () => createExpense({ title: title.trim(), category, amount: amount as number, expenseDate: day as string, ...(description.trim() ? { description: description.trim() } : {}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses });
      Alert.alert('Logged', 'The expense is recorded and waits for the school office to decide it.');
      onDone();
    },
    onError: (err: any) => Alert.alert('Not saved', err?.response?.data?.message || 'Could not log the expense. Please try again.'),
  });

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <TextField label="What was it for?" icon="receipt" value={title} onChangeText={setTitle} maxLength={150} placeholder="e.g. Electricity bill — October" />
        <Text style={styles.label}>Category</Text>
        <View style={styles.chips}>
          {CATEGORIES.map((c) => (
            <Chip key={c.value} label={c.label} selected={category === c.value} onPress={() => setCategory(c.value)} style={styles.chip} />
          ))}
        </View>
        <TextField label="Amount (₹)" icon="currency-rupee" value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" maxLength={12} error={amountError} />
        <TextField label="Date (DD-MM-YYYY)" icon="event" value={dateText} onChangeText={setDateText} keyboardType="numbers-and-punctuation" maxLength={10} error={dateError} />
        <TextField label="Details (optional)" icon="notes" value={description} onChangeText={setDescription} multiline maxLength={500} />
        <Button label="Log expense" icon="check" onPress={() => save.mutate()} loading={save.isPending} disabled={!title.trim() || amount === null || !day} />
        <Button label="Cancel" variant="secondary" onPress={onDone} style={styles.gapTop} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function SummaryTiles() {
  const q = useQuery({ queryKey: [...queryKeys.expenses, 'summary'], queryFn: fetchSummary, staleTime: 30_000 });
  if (!q.data) return q.isError ? <Text style={styles.warn}>Totals could not be loaded.</Text> : <View style={styles.tilesPlaceholder} />;
  const tiles: { key: ExpenseStatus; label: string; value: { count: number; amount: number }; fg: string; bg: string }[] = [
    { key: 'PENDING', label: 'Pending', value: q.data.pending, fg: colors.warning, bg: colors.warningLight },
    { key: 'APPROVED', label: 'Approved', value: q.data.approved, fg: colors.info, bg: colors.infoLight },
    { key: 'PAID', label: 'Paid', value: q.data.paid, fg: colors.success, bg: colors.successLight },
    { key: 'REJECTED', label: 'Rejected', value: q.data.rejected, fg: colors.danger, bg: colors.dangerLight },
  ];
  return (
    <View style={styles.tiles}>
      {tiles.map((t) => (
        <View key={t.key} style={[styles.tile, { backgroundColor: t.bg }]}>
          <Text style={[styles.tileAmount, { color: t.fg }]} numberOfLines={1} adjustsFontSizeToFit>{rupees(t.value.amount)}</Text>
          <Text style={[styles.tileLabel, { color: t.fg }]}>{t.label} · {t.value.count}</Text>
        </View>
      ))}
    </View>
  );
}

/** Expenses logged for the school: totals by status, the list, and logging a new one. Accountants. */
export function ExpensesScreen() {
  const queryClient = useQueryClient();
  const [logging, setLogging] = useState(false);
  const [filter, setFilter] = useState<ExpenseStatus | 'ALL'>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);

  const list = useInfiniteQuery({
    queryKey: [...queryKeys.expenses, 'list', filter],
    queryFn: ({ pageParam }) => fetchExpensePage(pageParam, filter),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });
  const rows = useMemo(() => (list.data?.pages ?? []).flatMap((p) => p.items), [list.data]);

  const remove = useMutation({
    mutationFn: deleteExpense,
    onMutate: (id: string) => setBusyId(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.expenses }),
    onError: (err: any) => Alert.alert('Not deleted', err?.response?.data?.message || 'Could not delete the expense.'),
    onSettled: () => setBusyId(null),
  });
  const confirmDelete = (e: Expense) =>
    Alert.alert('Delete this expense?', `“${e.title}” (${rupees(e.amount)}) is removed. Only your own pending entries can be deleted.`, [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove.mutate(e.id) },
    ]);

  if (logging) return <LogForm onDone={() => setLogging(false)} />;

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={rows}
      keyExtractor={(e) => e.id}
      refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => { list.refetch(); queryClient.invalidateQueries({ queryKey: [...queryKeys.expenses, 'summary'] }); }} colors={[tint.solid]} />}
      onEndReached={() => { if (list.hasNextPage && !list.isFetchingNextPage) list.fetchNextPage(); }}
      onEndReachedThreshold={0.4}
      ListHeaderComponent={
        <View>
          <SummaryTiles />
          <Button label="Log an expense" icon="add-circle-outline" onPress={() => setLogging(true)} style={styles.addBtn} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            {STATUS_FILTERS.map((f) => (
              <Chip key={f.value} label={f.label} selected={filter === f.value} onPress={() => setFilter(f.value)} style={styles.chip} />
            ))}
          </ScrollView>
        </View>
      }
      ListFooterComponent={list.isFetchingNextPage ? <ActivityIndicator style={styles.spin} color={tint.solid} /> : undefined}
      ListEmptyComponent={list.isLoading ? <LoadingView /> : list.isError ? <ErrorView onRetry={list.refetch} /> : <EmptyView icon="receipt-long" title="No expenses" message="Expenses you log appear here until the school office decides them." />}
      renderItem={({ item }) => {
        const t = TONE[item.status] ?? TONE.PENDING;
        return (
          <View style={styles.card}>
            <View style={styles.cardTop}>
              <View style={styles.flex}>
                <Text style={styles.title}>{item.title}</Text>
                <Text style={styles.meta}>{categoryLabel(item.category)} · {dayOf(item.expenseDate)}{item.vendor ? ` · ${item.vendor.name}` : ''}</Text>
              </View>
              <View style={styles.right}>
                <Text style={styles.amount}>{rupees(item.amount)}</Text>
                <Chip label={t.label} tone={t.tone} />
              </View>
            </View>
            {item.description ? <Text style={styles.desc} numberOfLines={3}>{item.description}</Text> : null}
            {item.status === 'PENDING' ? <ChainBadge chain={item.approvalChain} style={{ marginTop: 6 }} /> : null}
            {item.status === 'REJECTED' && item.rejectionReason ? <Text style={styles.rejected}>Rejected: {item.rejectionReason}</Text> : null}
            {item.canDelete ? (
              <TouchableOpacity onPress={() => confirmDelete(item)} disabled={busyId === item.id} style={styles.delete} accessibilityRole="button" accessibilityLabel={`Delete ${item.title}`}>
                <Icon name="delete-outline" size={18} color={colors.danger} />
                <Text style={styles.deleteText}>{busyId === item.id ? 'Deleting…' : 'Delete'}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  form: { padding: spacing.md, paddingBottom: spacing.xl },
  flex: { flex: 1, marginRight: spacing.sm },
  gapTop: { marginTop: spacing.sm },
  spin: { marginVertical: spacing.md },
  addBtn: { marginBottom: spacing.sm },
  label: { ...typography.caption, fontWeight: '700', color: colors.textSecondary, marginBottom: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.md },
  chip: { marginRight: spacing.sm, marginBottom: spacing.sm },
  filterRow: { paddingRight: spacing.md, marginBottom: spacing.xs },
  warn: { ...typography.caption, color: colors.danger, marginBottom: spacing.sm },
  tilesPlaceholder: { height: 124 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.sm },
  tile: { width: '48%', borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, marginRight: '2%' },
  tileAmount: { ...typography.h3, fontWeight: '800' },
  tileLabel: { ...typography.caption, fontWeight: '700', marginTop: 2 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start' },
  right: { alignItems: 'flex-end' },
  title: { ...typography.body, fontWeight: '800', color: colors.textPrimary },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: 1 },
  amount: { ...typography.body, fontWeight: '800', color: colors.textPrimary, marginBottom: 4 },
  desc: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs, lineHeight: 18 },
  rejected: { ...typography.caption, fontWeight: '700', color: colors.danger, marginTop: spacing.xs },
  delete: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: spacing.sm, paddingVertical: 4 },
  deleteText: { ...typography.caption, fontWeight: '800', color: colors.danger, marginLeft: 4 },
});
