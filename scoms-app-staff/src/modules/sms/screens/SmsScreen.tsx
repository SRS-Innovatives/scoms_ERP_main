import React, { useMemo, useState } from 'react';
import { Alert, FlatList, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColor, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Button } from '../../../components/Button';
import { Chip, ChipTone } from '../../../components/Chip';
import { TextField } from '../../../components/TextField';
import { queryKeys } from '../../../services/api/queryKeys';
import { timeAgo } from '../../../utils/dates';
import {
  ParentContact,
  fetchBroadcastPreview,
  fetchParentContacts,
  fetchSmsHistory,
  fetchSmsSections,
  maskPhone,
  segmentsOf,
  sendBroadcast,
  sendToParent,
} from '../services/smsService';

const tint = moduleColor('sms');
type Tab = 'send' | 'history';
type Mode = 'class' | 'parent';

/** The numbers on file for one student, labelled. */
const numbersOf = (c: ParentContact) =>
  [
    c.fatherPhone && { label: c.fatherName ? `Father · ${c.fatherName}` : 'Father', phone: c.fatherPhone },
    c.motherPhone && { label: c.motherName ? `Mother · ${c.motherName}` : 'Mother', phone: c.motherPhone },
    c.guardianPhone && { label: c.guardianName ? `Guardian · ${c.guardianName}` : 'Guardian', phone: c.guardianPhone },
  ].filter(Boolean) as { label: string; phone: string }[];

const STATUS_TONE: Record<string, ChipTone> = { SENT: 'success', SIMULATED: 'info', FAILED: 'danger' };

function MessageBox({ value, onChange, max }: { value: string; onChange: (v: string) => void; max: number }) {
  return (
    <View>
      <TextField label="Message" icon="sms" value={value} onChangeText={onChange} multiline maxLength={max} placeholder="Write the message parents will receive" />
      <Text style={styles.counter}>{value.length}/{max} · {segmentsOf(value)} SMS part{segmentsOf(value) === 1 ? '' : 's'}</Text>
    </View>
  );
}

function ClassBroadcast({ sectionId }: { sectionId: string }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const preview = useQuery({ queryKey: [...queryKeys.sms, 'preview', sectionId], queryFn: () => fetchBroadcastPreview(sectionId), staleTime: 15_000 });

  const send = useMutation({
    mutationFn: () => sendBroadcast(sectionId, text.trim()),
    onSuccess: ({ result, message }) => {
      Alert.alert(result.failedCount ? 'Sent, with some failures' : 'Sent', `${message}${result.failedCount ? `\n${result.failedCount} could not be delivered (check the school's SMS credits).` : ''}`);
      setText('');
      queryClient.invalidateQueries({ queryKey: queryKeys.sms });
    },
    onError: (err: any) => Alert.alert('Not sent', err?.response?.data?.message || 'Could not send. Check the internet and try again — nothing is sent twice unless it said "Sent".'),
  });

  if (preview.isLoading) return <LoadingView />;
  if (preview.isError || !preview.data) return <ErrorView onRetry={preview.refetch} />;
  const p = preview.data;
  const blocked = p.recipients === 0 ? 'No parent in this class has a phone number on file.' : p.recipients > p.remainingToday ? `This class needs ${p.recipients} SMS but only ${p.remainingToday} are left in today's limit.` : null;

  const confirm = () =>
    Alert.alert(
      `Send to ${p.recipients} parent${p.recipients === 1 ? '' : 's'}?`,
      `Each message uses the school's SMS credits (${segmentsOf(text.trim())} part${segmentsOf(text.trim()) === 1 ? '' : 's'} each) and cannot be taken back.\n\n“${text.trim().slice(0, 140)}${text.trim().length > 140 ? '…' : ''}”`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: `Send ${p.recipients}`, style: 'destructive', onPress: () => send.mutate() },
      ],
    );

  return (
    <View>
      <View style={styles.preview}>
        <View style={styles.previewCol}>
          <Text style={styles.previewValue}>{p.recipients}</Text>
          <Text style={styles.previewLabel}>will get an SMS</Text>
        </View>
        <View style={styles.previewCol}>
          <Text style={[styles.previewValue, p.skippedNoPhone > 0 && { color: colors.warning }]}>{p.skippedNoPhone}</Text>
          <Text style={styles.previewLabel}>students, no number</Text>
        </View>
        <View style={styles.previewCol}>
          <Text style={styles.previewValue}>{p.remainingToday}</Text>
          <Text style={styles.previewLabel}>left today</Text>
        </View>
      </View>
      <MessageBox value={text} onChange={setText} max={p.maxLength} />
      {blocked ? <Text style={styles.blocked}>{blocked}</Text> : null}
      <Button label={`Send to ${p.recipients} parent${p.recipients === 1 ? '' : 's'}`} icon="send" onPress={confirm} loading={send.isPending} disabled={!text.trim() || !!blocked} color={tint.solid} />
    </View>
  );
}

function OneParent({ sectionId }: { sectionId: string }) {
  const queryClient = useQueryClient();
  const contacts = useQuery({ queryKey: [...queryKeys.sms, 'contacts', sectionId], queryFn: () => fetchParentContacts(sectionId), staleTime: 60_000 });
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<ParentContact | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [text, setText] = useState('');

  const send = useMutation({
    mutationFn: () => sendToParent((picked as ParentContact).studentId, phone as string, text.trim()),
    onSuccess: ({ sent, message }) => {
      Alert.alert(sent ? 'Sent' : 'Not delivered', message);
      if (sent) { setText(''); setPicked(null); setPhone(null); }
      queryClient.invalidateQueries({ queryKey: queryKeys.sms });
    },
    onError: (err: any) => Alert.alert('Not sent', err?.response?.data?.message || 'Could not send. Please try again.'),
  });

  const list = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (contacts.data ?? []).filter((c) => !s || `${c.studentName} ${c.rollNumber}`.toLowerCase().includes(s));
  }, [contacts.data, search]);

  if (contacts.isLoading) return <LoadingView />;
  if (contacts.isError) return <ErrorView onRetry={contacts.refetch} />;

  if (picked) {
    const nums = numbersOf(picked);
    return (
      <View>
        <View style={styles.pickedRow}>
          <View style={styles.flex}>
            <Text style={styles.name}>{picked.studentName}</Text>
            <Text style={styles.meta}>Roll {picked.rollNumber}</Text>
          </View>
          <TouchableOpacity onPress={() => { setPicked(null); setPhone(null); }} accessibilityRole="button"><Text style={styles.change}>Change</Text></TouchableOpacity>
        </View>
        {nums.length === 0 ? (
          <Text style={styles.blocked}>No parent number is on file for this student.</Text>
        ) : (
          <View style={styles.chips}>
            {nums.map((n) => (
              <Chip key={n.phone} label={`${n.label} · ${maskPhone(n.phone)}`} selected={phone === n.phone} onPress={() => setPhone(n.phone)} style={styles.chip} />
            ))}
          </View>
        )}
        <MessageBox value={text} onChange={setText} max={320} />
        <Button label="Send SMS" icon="send" onPress={() => send.mutate()} loading={send.isPending} disabled={!phone || !text.trim()} color={tint.solid} />
      </View>
    );
  }

  return (
    <View>
      <View style={styles.search}>
        <Icon name="search" size={18} color={colors.textSecondary} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Find a student" placeholderTextColor={colors.textSecondary} style={styles.searchInput} />
      </View>
      {list.length === 0 ? <Text style={styles.meta}>No student matches.</Text> : null}
      {list.map((c) => (
        <TouchableOpacity key={c.studentId} onPress={() => { setPicked(c); setPhone(numbersOf(c)[0]?.phone ?? null); }} style={styles.row} accessibilityRole="button" accessibilityLabel={`Message a parent of ${c.studentName}`}>
          <View style={styles.flex}>
            <Text style={styles.name}>{c.studentName}</Text>
            <Text style={styles.meta}>Roll {c.rollNumber} · {numbersOf(c).length ? `${numbersOf(c).length} number${numbersOf(c).length === 1 ? '' : 's'} on file` : 'no number on file'}</Text>
          </View>
          <Icon name="chevron-right" size={20} color={colors.textSecondary} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

function SendTab() {
  const sections = useQuery({ queryKey: [...queryKeys.sms, 'sections'], queryFn: fetchSmsSections, staleTime: 5 * 60_000 });
  const [sectionId, setSectionId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('class');
  const active = sectionId ?? sections.data?.[0]?.id ?? null;

  if (sections.isLoading) return <LoadingView />;
  if (sections.isError) return <ErrorView onRetry={sections.refetch} />;
  if (!sections.data?.length) return <EmptyView icon="sms" title="No classes to message" message="You can message the parents of classes you teach." />;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.label}>Class</Text>
      <View style={styles.chips}>
        {sections.data.map((s) => (
          <Chip key={s.id} label={`${s.name} · ${s.students}`} selected={active === s.id} onPress={() => setSectionId(s.id)} style={styles.chip} />
        ))}
      </View>
      <Text style={styles.label}>Send to</Text>
      <View style={styles.chips}>
        <Chip label="Whole class" selected={mode === 'class'} onPress={() => setMode('class')} style={styles.chip} />
        <Chip label="One parent" selected={mode === 'parent'} onPress={() => setMode('parent')} style={styles.chip} />
      </View>
      {active ? (mode === 'class' ? <ClassBroadcast key={`c-${active}`} sectionId={active} /> : <OneParent key={`p-${active}`} sectionId={active} />) : null}
    </ScrollView>
  );
}

function HistoryTab() {
  const q = useQuery({ queryKey: [...queryKeys.sms, 'history'], queryFn: fetchSmsHistory });
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;
  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={q.data}
      keyExtractor={(h) => h.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListEmptyComponent={<EmptyView icon="history" title="Nothing sent yet" message="Your sent SMS appear here." />}
      renderItem={({ item }) => (
        <View style={styles.card}>
          <View style={styles.cardTop}>
            <Text style={styles.name}>{maskPhone(item.recipientPhone)}</Text>
            <Chip label={item.status === 'SIMULATED' ? 'Test mode' : item.status.toLowerCase()} tone={STATUS_TONE[item.status] ?? 'neutral'} />
          </View>
          <Text style={styles.msg} numberOfLines={3}>{item.message}</Text>
          <Text style={styles.meta}>{timeAgo(item.createdAt)}{item.purpose === 'ATTENDANCE_ALERT' ? ' · absence alert' : ''}</Text>
        </View>
      )}
    />
  );
}

/** SMS to parents: a whole class (one SMS per parent number) or one parent. Teachers and HODs; hidden by default. */
export function SmsScreen() {
  const [tab, setTab] = useState<Tab>('send');
  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        {(['send', 'history'] as Tab[]).map((t) => {
          const on = tab === t;
          return (
            <TouchableOpacity key={t} onPress={() => setTab(t)} style={[styles.tab, on && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
              <Text style={[styles.tabText, on && { color: tint.solid }]}>{t === 'send' ? 'Send' : 'History'}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {tab === 'send' ? <SendTab /> : <HistoryTab />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  flex: { flex: 1 },
  tabs: { flexDirection: 'row', margin: spacing.md, marginBottom: 0, backgroundColor: colors.surfaceMuted, borderRadius: radius.lg, padding: 4 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radius.md },
  tabOn: { backgroundColor: colors.surface, ...shadow(1) },
  tabText: { ...typography.body, fontWeight: '700', color: colors.textSecondary },
  label: { ...typography.caption, fontWeight: '700', color: colors.textSecondary, marginBottom: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.md },
  chip: { marginRight: spacing.sm, marginBottom: spacing.sm },
  preview: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: spacing.md, marginBottom: spacing.md, ...shadow(1) },
  previewCol: { flex: 1, alignItems: 'center' },
  previewValue: { ...typography.h2, fontWeight: '800', color: tint.solid },
  previewLabel: { ...typography.caption, color: colors.textSecondary, textAlign: 'center' },
  counter: { ...typography.caption, color: colors.textSecondary, textAlign: 'right', marginBottom: spacing.sm },
  blocked: { ...typography.caption, fontWeight: '700', color: colors.danger, marginBottom: spacing.sm },
  search: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  searchInput: { flex: 1, ...typography.body, color: colors.textPrimary, paddingVertical: spacing.sm, marginLeft: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.xs + 2, ...shadow(1) },
  pickedRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.primaryLight, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md },
  change: { ...typography.caption, fontWeight: '800', color: colors.primary },
  name: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  meta: { ...typography.caption, color: colors.textSecondary },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  msg: { ...typography.body, color: colors.textPrimary, marginTop: spacing.xs },
});
