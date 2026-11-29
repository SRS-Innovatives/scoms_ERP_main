import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColor, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Button } from '../../../components/Button';
import { Chip } from '../../../components/Chip';
import { TextField } from '../../../components/TextField';
import { PickerStudent, StudentPicker } from '../../../components/StudentPicker';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import { queryKeys } from '../../../services/api/queryKeys';
import { parseDayMonthYear, shortDate } from '../../../utils/dates';
import {
  CONDITIONS,
  Condition,
  LabAsset,
  LabIssue,
  calibrationState,
  conditionOf,
  createLabAsset,
  fetchIssues,
  fetchLabAssetPage,
  isIssuable,
  issueEquipment,
  returnEquipment,
  searchLabStudents,
} from '../services/labService';

const tint = moduleColor('lab');
type Tab = 'equipment' | 'issued';
type Mode = { kind: 'list' } | { kind: 'add' } | { kind: 'issue'; asset: LabAsset };

function Stepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <View style={styles.stepper}>
      <TouchableOpacity onPress={() => onChange(Math.max(min, value - 1))} disabled={value <= min} style={styles.stepBtn} accessibilityRole="button" accessibilityLabel="One less">
        <Icon name="remove" size={22} color={value <= min ? colors.disabled : colors.primary} />
      </TouchableOpacity>
      <Text style={styles.stepValue}>{value}</Text>
      <TouchableOpacity onPress={() => onChange(Math.min(max, value + 1))} disabled={value >= max} style={styles.stepBtn} accessibilityRole="button" accessibilityLabel="One more">
        <Icon name="add" size={22} color={value >= max ? colors.disabled : colors.primary} />
      </TouchableOpacity>
    </View>
  );
}

function AddForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [tag, setTag] = useState('');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [qty, setQty] = useState(1);
  const [condition, setCondition] = useState<Condition>('GOOD');
  const [dueText, setDueText] = useState('');
  const parsed = dueText.trim() ? parseDayMonthYear(dueText, { allowFuture: true }) : null;
  const dueError = parsed && 'error' in parsed ? parsed.error : undefined;
  const due = parsed && 'day' in parsed ? parsed.day : undefined;

  const save = useMutation({
    mutationFn: () => createLabAsset({ assetTag: tag.trim(), name: name.trim(), ...(location.trim() ? { location: location.trim() } : {}), quantity: qty, condition, ...(due ? { calibrationDueDate: due } : {}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.lab });
      Alert.alert('Added', 'The equipment is in the register.');
      onDone();
    },
    onError: (err: any) => Alert.alert('Not saved', err?.response?.data?.message || 'Could not add the equipment. Please try again.'),
  });

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <TextField label="Item name" icon="science" value={name} onChangeText={setName} maxLength={150} placeholder="e.g. Compound microscope" />
        <TextField label="Asset tag (unique)" icon="label" value={tag} onChangeText={setTag} autoCapitalize="characters" maxLength={60} placeholder="e.g. LAB-MIC-014" />
        <TextField label="Where it is kept (optional)" icon="place" value={location} onChangeText={setLocation} maxLength={150} />
        <Text style={styles.label}>How many units?</Text>
        <Stepper value={qty} min={1} max={500} onChange={setQty} />
        <Text style={[styles.label, styles.gapTop]}>Condition</Text>
        <View style={styles.chips}>
          {CONDITIONS.filter((c) => c.value !== 'DISPOSED').map((c) => (
            <Chip key={c.value} label={c.label} selected={condition === c.value} onPress={() => setCondition(c.value)} style={styles.chip} />
          ))}
        </View>
        <TextField label="Calibration due (optional, DD-MM-YYYY)" icon="event" value={dueText} onChangeText={setDueText} keyboardType="numbers-and-punctuation" placeholder="31-03-2027" maxLength={10} error={dueError} />
        <Button label="Add to register" icon="check" onPress={() => save.mutate()} loading={save.isPending} disabled={!tag.trim() || !name.trim() || !!dueError} />
        <Button label="Cancel" variant="secondary" onPress={onDone} style={styles.gapTop} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function IssueForm({ asset, onDone }: { asset: LabAsset; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [student, setStudent] = useState<PickerStudent | null>(null);
  const [qty, setQty] = useState(1);
  const [remarks, setRemarks] = useState('');

  const issue = useMutation({
    mutationFn: () => issueEquipment({ assetId: asset.id, studentId: (student as PickerStudent).id, quantity: qty, ...(remarks.trim() ? { remarks: remarks.trim() } : {}) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.lab });
      Alert.alert('Issued', `${qty} × ${asset.name} to ${student?.firstName}.`);
      onDone();
    },
    onError: (err: any) => Alert.alert('Not issued', err?.response?.data?.message || 'Could not issue the equipment. Please try again.'),
  });

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <View style={styles.issueHead}>
          <Text style={styles.name}>{asset.name}</Text>
          <Text style={styles.meta}>{asset.assetTag} · {asset.availableQuantity} of {asset.quantity} free</Text>
        </View>
        <StudentPicker value={student} onChange={setStudent} search={searchLabStudents} scope="lab" label="Issue to" />
        <Text style={styles.label}>How many?</Text>
        <Stepper value={qty} min={1} max={Math.max(1, asset.availableQuantity)} onChange={setQty} />
        <View style={styles.gapTop} />
        <TextField label="Remarks (optional)" icon="notes" value={remarks} onChangeText={setRemarks} maxLength={200} placeholder="e.g. For the practical on Friday" />
        <Button label={`Issue ${qty}`} icon="outbox" onPress={() => issue.mutate()} loading={issue.isPending} disabled={!student || asset.availableQuantity < 1} />
        <Button label="Cancel" variant="secondary" onPress={onDone} style={styles.gapTop} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function AssetCard({ a, onIssue }: { a: LabAsset; onIssue: () => void }) {
  const cond = conditionOf(a.condition);
  const cal = calibrationState(a.calibrationDueDate);
  const free = a.availableQuantity;
  const canIssue = isIssuable(a.condition) && free > 0;
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <View style={styles.flex}>
          <Text style={styles.name}>{a.name}</Text>
          <Text style={styles.meta}>{a.assetTag}{a.location ? ` · ${a.location}` : ''}</Text>
        </View>
        <Chip label={cond.label} tone={cond.tone} />
      </View>
      <View style={styles.stockRow}>
        <Text style={[styles.stock, free === 0 && styles.stockNone]}>{free} of {a.quantity} free</Text>
        {a.issuedQuantity > 0 ? <Text style={styles.meta}>{a.issuedQuantity} out with students</Text> : null}
      </View>
      {cal.kind !== 'none' ? (
        <View style={styles.calRow}>
          <Icon name="tune" size={14} color={cal.kind === 'overdue' ? colors.danger : cal.kind === 'soon' ? colors.warning : colors.textSecondary} />
          <Text style={[styles.cal, cal.kind === 'overdue' && styles.calBad, cal.kind === 'soon' && styles.calSoon]}>
            {cal.kind === 'overdue' ? `Calibration overdue by ${-cal.days} day${cal.days === -1 ? '' : 's'}` : cal.kind === 'soon' ? `Calibration due in ${cal.days} day${cal.days === 1 ? '' : 's'}` : `Calibration due ${shortDate(new Date(`${(a.calibrationDueDate as string).slice(0, 10)}T12:00:00`))}`}
          </Text>
        </View>
      ) : null}
      <TouchableOpacity onPress={onIssue} disabled={!canIssue} style={[styles.issueBtn, !canIssue && styles.issueOff]} accessibilityRole="button" accessibilityLabel={`Issue ${a.name} to a student`}>
        <Icon name="outbox" size={18} color={canIssue ? tint.solid : colors.disabled} />
        <Text style={[styles.issueText, !canIssue && { color: colors.disabled }]}>{!isIssuable(a.condition) ? `${cond.label} — cannot be issued` : free === 0 ? 'None free' : 'Issue to a student'}</Text>
      </TouchableOpacity>
    </View>
  );
}

function EquipmentTab({ onAdd, onIssue }: { onAdd: () => void; onIssue: (a: LabAsset) => void }) {
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim(), 350);
  const list = useInfiniteQuery({
    queryKey: [...queryKeys.lab, 'assets', q],
    queryFn: ({ pageParam }) => fetchLabAssetPage(pageParam, q),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });
  const rows = useMemo(() => (list.data?.pages ?? []).flatMap((p) => p.items), [list.data]);

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={rows}
      keyExtractor={(a) => a.id}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => { list.refetch(); }} colors={[tint.solid]} />}
      onEndReached={() => { if (list.hasNextPage && !list.isFetchingNextPage) list.fetchNextPage(); }}
      onEndReachedThreshold={0.4}
      ListHeaderComponent={
        <View>
          <Button label="Add equipment" icon="add-circle-outline" onPress={onAdd} style={styles.addBtn} />
          <View style={styles.search}>
            <Icon name="search" size={18} color={colors.textSecondary} />
            <TextInput value={search} onChangeText={setSearch} placeholder="Search by name or tag" placeholderTextColor={colors.textSecondary} style={styles.searchInput} />
          </View>
        </View>
      }
      ListFooterComponent={list.isFetchingNextPage ? <ActivityIndicator style={styles.spin} color={tint.solid} /> : undefined}
      ListEmptyComponent={list.isLoading ? <LoadingView /> : list.isError ? <ErrorView onRetry={list.refetch} /> : <EmptyView icon="science" title="No equipment" message={q ? `Nothing matches “${q}”.` : 'Lab equipment you add appears here.'} />}
      renderItem={({ item }) => <AssetCard a={item} onIssue={() => onIssue(item)} />}
    />
  );
}

function IssuedTab() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<'out' | 'returned'>('out');
  const [busyId, setBusyId] = useState<string | null>(null);
  const q = useQuery({ queryKey: [...queryKeys.lab, 'issues', status], queryFn: () => fetchIssues(status) });

  const giveBack = useMutation({
    mutationFn: returnEquipment,
    onMutate: (id: string) => setBusyId(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.lab }),
    onError: (err: any) => Alert.alert('Not saved', err?.response?.data?.message || 'Could not mark it returned. Please try again.'),
    onSettled: () => setBusyId(null),
  });
  const confirmReturn = (i: LabIssue) =>
    Alert.alert('Mark as returned?', `${i.quantity} × ${i.asset.name} from ${i.student.firstName} ${i.student.lastName} is back in the lab.`, [
      { text: 'Not yet', style: 'cancel' },
      { text: 'Returned', onPress: () => giveBack.mutate(i.id) },
    ]);

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={q.data}
      keyExtractor={(i) => i.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListHeaderComponent={
        <View style={styles.chips}>
          <Chip label="Still out" selected={status === 'out'} onPress={() => setStatus('out')} style={styles.chip} />
          <Chip label="Returned" selected={status === 'returned'} onPress={() => setStatus('returned')} style={styles.chip} />
        </View>
      }
      ListEmptyComponent={q.isLoading ? <LoadingView /> : q.isError ? <ErrorView onRetry={q.refetch} /> : <EmptyView icon="inventory-2" title={status === 'out' ? 'Nothing is out' : 'Nothing returned yet'} message="Equipment you issue to students is tracked here." />}
      renderItem={({ item }) => (
        <View style={styles.card}>
          <View style={styles.cardTop}>
            <View style={styles.flex}>
              <Text style={styles.name}>{item.quantity} × {item.asset.name}</Text>
              <Text style={styles.meta}>{item.student.firstName} {item.student.lastName} · Roll {item.student.rollNumber}{item.student.section ? ` · ${item.student.section.name}` : ''}</Text>
            </View>
          </View>
          <Text style={styles.meta}>Issued {shortDate(item.issuedAt)}{item.returnedAt ? ` · returned ${shortDate(item.returnedAt)}` : ''}</Text>
          {item.remarks ? <Text style={styles.remarks}>{item.remarks}</Text> : null}
          {!item.returnedAt ? (
            <Button label="Mark returned" icon="assignment-turned-in" variant="secondary" onPress={() => confirmReturn(item)} loading={busyId === item.id} style={styles.gapTop} />
          ) : null}
        </View>
      )}
    />
  );
}

/** The science lab's equipment register: stock, calibration, issuing to my students and taking it back. Teachers and HODs. */
export function LabScreen() {
  const [tab, setTab] = useState<Tab>('equipment');
  const [mode, setMode] = useState<Mode>({ kind: 'list' });

  if (mode.kind === 'add') return <AddForm onDone={() => setMode({ kind: 'list' })} />;
  if (mode.kind === 'issue') return <IssueForm asset={mode.asset} onDone={() => setMode({ kind: 'list' })} />;
  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        {(['equipment', 'issued'] as Tab[]).map((t) => {
          const on = tab === t;
          return (
            <TouchableOpacity key={t} onPress={() => setTab(t)} style={[styles.tab, on && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
              <Text style={[styles.tabText, on && { color: tint.solid }]}>{t === 'equipment' ? 'Equipment' : 'Issued'}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {tab === 'equipment' ? <EquipmentTab onAdd={() => setMode({ kind: 'add' })} onIssue={(asset) => setMode({ kind: 'issue', asset })} /> : <IssuedTab />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1, marginRight: spacing.sm },
  content: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  form: { padding: spacing.md, paddingBottom: spacing.xl },
  gapTop: { marginTop: spacing.sm },
  spin: { marginVertical: spacing.md },
  addBtn: { marginBottom: spacing.sm },
  tabs: { flexDirection: 'row', margin: spacing.md, marginBottom: 0, backgroundColor: colors.surfaceMuted, borderRadius: radius.lg, padding: 4 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radius.md },
  tabOn: { backgroundColor: colors.surface, ...shadow(1) },
  tabText: { ...typography.body, fontWeight: '700', color: colors.textSecondary },
  label: { ...typography.caption, fontWeight: '700', color: colors.textSecondary, marginBottom: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.sm },
  chip: { marginRight: spacing.sm, marginBottom: spacing.sm },
  search: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  searchInput: { flex: 1, ...typography.body, color: colors.textPrimary, paddingVertical: spacing.sm, marginLeft: spacing.xs },
  stepper: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', backgroundColor: colors.surface, borderRadius: radius.lg, padding: 4, ...shadow(1) },
  stepBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceMuted },
  stepValue: { ...typography.h3, minWidth: 56, textAlign: 'center', color: colors.textPrimary },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start' },
  name: { ...typography.body, fontWeight: '800', color: colors.textPrimary },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: 1 },
  remarks: { ...typography.caption, fontStyle: 'italic', color: colors.textSecondary, marginTop: spacing.xs },
  stockRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm },
  stock: { ...typography.body, fontWeight: '800', color: colors.success },
  stockNone: { color: colors.danger },
  calRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs },
  cal: { ...typography.caption, color: colors.textSecondary, marginLeft: 4 },
  calBad: { color: colors.danger, fontWeight: '800' },
  calSoon: { color: colors.warning, fontWeight: '700' },
  issueBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: tint.solid, borderRadius: radius.md, paddingVertical: spacing.sm, marginTop: spacing.md },
  issueOff: { borderColor: colors.border },
  issueText: { ...typography.body, fontWeight: '700', color: tint.solid, marginLeft: spacing.xs },
  issueHead: { backgroundColor: colors.primaryLight, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md },
});
