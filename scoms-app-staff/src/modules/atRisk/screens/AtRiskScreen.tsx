import React, { useEffect, useState } from 'react';
import { Alert, BackHandler, FlatList, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { colors, moduleColor, radius, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Card } from '../../../components/Card';
import { Chip, ChipTone } from '../../../components/Chip';
import { Button } from '../../../components/Button';
import { RiskLevel, RiskRow, addRiskNote, fetchAtRisk, fetchAtRiskStudent, messageParents } from '../services/atRiskService';
import { useSecureWhileFocused } from '../../../hooks/useSecureScreen';

const tint = moduleColor('early_warning');
const LEVEL: Record<RiskLevel, { label: string; tone: ChipTone }> = {
  AT_RISK: { label: 'At risk', tone: 'danger' },
  WATCH: { label: 'Watch', tone: 'warning' },
  OK: { label: 'OK', tone: 'success' },
};
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

/**
 * Students at risk (early warning): the class teacher's own class (Principal / VP: the whole school),
 * with the reasons in plain words. No fee information. Tap a student to record what was done or to
 * message the parents in their app.
 */
export function AtRiskScreen() {
  useSecureWhileFocused(); // no screenshots on this screen (Android)
  const [level, setLevel] = useState<RiskLevel | undefined>(undefined);
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['atRisk', level ?? 'ALL'], queryFn: () => fetchAtRisk(level) });

  if (q.isLoading) return <LoadingView />;
  if (q.isError || !q.data) return <ErrorView onRetry={q.refetch} />;
  const d = q.data;
  if (d.notClassTeacher) return <EmptyView icon="groups" title="For class teachers" message="This list shows the students of your own class. You are not the class teacher of any section." />;

  return (
    <View style={styles.screen}>
      <View style={styles.filters}>
        <Chip label={`All (${d.summary.AT_RISK + d.summary.WATCH})`} selected={!level} onPress={() => setLevel(undefined)} />
        <Chip label={`At risk (${d.summary.AT_RISK})`} selected={level === 'AT_RISK'} onPress={() => setLevel('AT_RISK')} />
        <Chip label={`Watch (${d.summary.WATCH})`} selected={level === 'WATCH'} onPress={() => setLevel('WATCH')} />
      </View>
      <FlatList
        contentContainerStyle={styles.content}
        data={d.items}
        keyExtractor={(r) => r.studentId}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
        ListEmptyComponent={<EmptyView icon="sentiment-satisfied" title="No students flagged" message="Nobody in your class needs attention right now." />}
        ListFooterComponent={d.lastRunAt ? <Text style={styles.footer}>Checked every night · last {new Date(d.lastRunAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</Text> : undefined}
        renderItem={({ item }) => <RiskCard row={item} onPress={() => setOpen(item.studentId)} />}
      />
      {open && <StudentSheet studentId={open} onClose={() => setOpen(null)} />}
    </View>
  );
}

function RiskCard({ row, onPress }: { row: RiskRow; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`${row.name}, ${LEVEL[row.level].label}`}>
      <Card style={styles.card}>
        <View style={styles.row}>
          <View style={styles.flex}>
            <Text style={styles.name}>{row.name}</Text>
            <Text style={styles.meta}>{row.className}{row.rollNumber ? ` · Roll ${row.rollNumber}` : ''}</Text>
          </View>
          <Chip label={LEVEL[row.level].label} tone={LEVEL[row.level].tone} />
        </View>
        {row.reasons.map((r) => <Text key={r.text} style={styles.reason}>• {r.text}</Text>)}
        <Text style={styles.meta}>
          {row.lastAction ? `${row.lastAction.label} · ${day(row.lastAction.at)}` : 'Nothing recorded yet'}
          {row.followUpAt ? ` · follow up ${day(row.followUpAt)}` : ''}
        </Text>
      </Card>
    </TouchableOpacity>
  );
}

function StudentSheet({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['atRisk', 'student', studentId], queryFn: () => fetchAtRiskStudent(studentId) });
  const [action, setAction] = useState('CALLED_PARENT');
  const [note, setNote] = useState('');
  const [followUp, setFollowUp] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<'' | 'note' | 'msg'>('');

  const refresh = () => { qc.invalidateQueries({ queryKey: ['atRisk'] }); };
  // Android back closes the panel (as the Modal did)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  }, [onClose]);
  const save = async () => {
    setBusy('note');
    try {
      await addRiskNote(studentId, { action, note: note.trim() || undefined, followUpAt: followUp == null ? null : inDays(followUp) });
      setNote(''); setFollowUp(null); refresh();
      Alert.alert('Saved');
    } catch (err: any) {
      Alert.alert('Could not save', err?.response?.data?.message || 'Please try again.');
    } finally { setBusy(''); }
  };
  const send = async () => {
    setBusy('msg');
    try {
      await messageParents(studentId, message.trim());
      setMessage(''); refresh();
      Alert.alert('Sent', 'The parents will see it in their app.');
    } catch (err: any) {
      Alert.alert('Could not send', err?.response?.data?.message || 'Please try again.');
    } finally { setBusy(''); }
  };

  const d = q.data;
  const r = d?.risk;
  return (
    // a full-screen panel inside this (screenshot-protected) screen — an Android Modal is a separate window the
    // protection would not cover
    <View style={styles.sheet}>
      <View style={styles.sheetHeader}>
        <View style={styles.flex}>
          <Text style={styles.sheetTitle}>{r?.name ?? 'Student'}</Text>
          {r ? <Text style={styles.meta}>{r.admissionNumber} · {r.className}</Text> : null}
        </View>
        <TouchableOpacity onPress={onClose} accessibilityLabel="Close" hitSlop={12}><Icon name="close" size={26} color={colors.textPrimary} /></TouchableOpacity>
      </View>
      {q.isLoading ? <LoadingView /> : !d ? <ErrorView onRetry={q.refetch} /> : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {r && (
            <Card style={styles.card}>
              <View style={styles.row}><Chip label={LEVEL[r.level].label} tone={LEVEL[r.level].tone} /><Text style={styles.meta}>  since {day(r.levelSince)}</Text></View>
              {r.reasons.map((x) => <Text key={x.text} style={styles.reason}>• {x.text}</Text>)}
            </Card>
          )}

          <Card style={styles.card}>
            <Text style={styles.section}>WHAT I DID</Text>
            <View style={styles.chips}>{d.actions.map((a) => <Chip key={a.value} label={a.label} selected={action === a.value} onPress={() => setAction(a.value)} />)}</View>
            <TextInput style={styles.input} multiline placeholder="What happened / what was agreed" placeholderTextColor={colors.textSecondary} value={note} onChangeText={setNote} />
            <Text style={styles.meta}>Follow up</Text>
            <View style={styles.chips}>
              {[[null, 'No date'], [3, 'In 3 days'], [7, 'In a week'], [14, 'In 2 weeks']].map(([n, l]) => (
                <Chip key={String(l)} label={String(l)} selected={followUp === n} onPress={() => setFollowUp(n as number | null)} />
              ))}
            </View>
            <Button label="Save" icon="check" onPress={save} loading={busy === 'note'} disabled={action === 'NOTE' && !note.trim()} color={tint.solid} style={styles.button} />
          </Card>

          <Card style={styles.card}>
            <Text style={styles.section}>MESSAGE THE PARENTS (IN THEIR APP)</Text>
            {d.parents.some((p) => p.hasApp) ? (
              <>
                <Text style={styles.meta}>To: {d.parents.map((p) => p.name).join(', ')}</Text>
                <TextInput style={styles.input} multiline maxLength={500} placeholder="e.g. Please meet me on Monday at 10 AM." placeholderTextColor={colors.textSecondary} value={message} onChangeText={setMessage} />
                <Button label="Send" icon="send" onPress={send} loading={busy === 'msg'} disabled={message.trim().length < 5} color={tint.solid} style={styles.button} />
              </>
            ) : <Text style={styles.meta}>No parent login is linked — please ask the office to contact them.</Text>}
          </Card>

          <Text style={styles.section}>HISTORY</Text>
          {d.notes.length ? d.notes.map((n) => (
            <Card key={n.id} style={styles.card}>
              <Text style={styles.name}>{n.label}</Text>
              {n.note ? <Text style={styles.reason}>{n.note}</Text> : null}
              <Text style={styles.meta}>{new Date(n.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · {n.by}</Text>
            </Card>
          )) : <Text style={styles.meta}>Nothing recorded yet.</Text>}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.md, paddingTop: spacing.md },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  card: { marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  name: { ...typography.h3, color: colors.textPrimary },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs },
  reason: { ...typography.body, color: colors.textPrimary, marginTop: spacing.xs },
  footer: { ...typography.caption, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.sm },
  section: { ...typography.overline, color: colors.textSecondary, marginBottom: spacing.sm, marginTop: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  input: { minHeight: 70, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.sm, textAlignVertical: 'top', color: colors.textPrimary, ...typography.body, marginBottom: spacing.sm },
  button: { marginTop: spacing.xs },
  sheet: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.background, zIndex: 10 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', padding: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, backgroundColor: colors.surface },
  sheetTitle: { ...typography.h2, color: colors.textPrimary },
});
