import React, { useState } from 'react';
import { ActivityIndicator, Alert, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColor, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Button } from '../../../components/Button';
import { TextField } from '../../../components/TextField';
import { ChainBadge } from '../../../components/ChainBadge';
import { queryKeys } from '../../../services/api/queryKeys';
import { shortDate } from '../../../utils/dates';
import { ApprovalDecisionLog, ApprovalItem, decideApproval, fetchApprovalHistory, fetchApprovals } from '../services/approvalsService';

const tint = moduleColor('approvals');
const TYPE_ICONS: Record<string, string> = { STAFF_LEAVE: 'event-available', STUDENT_LEAVE: 'school', EXPENSE: 'receipt-long', FEE_CONCESSION: 'card-giftcard', STUDENT_EXIT: 'logout', PURCHASE_ORDER: 'shopping-cart' };

/** Earlier decisions on a request (loaded when opened). */
function History({ id }: { id: string }) {
  const q = useQuery({ queryKey: [...queryKeys.approvals, 'history', id], queryFn: () => fetchApprovalHistory(id) });
  if (q.isLoading) return <ActivityIndicator color={tint.solid} style={styles.historyLoading} />;
  const log: ApprovalDecisionLog[] = q.data ?? [];
  if (!log.length) return <Text style={styles.sub}>No decisions yet.</Text>;
  return (
    <View style={styles.history}>
      {log.map((l, i) => (
        <Text key={i} style={styles.historyLine}>
          <Text style={l.decision === 'APPROVED' ? styles.approved : styles.rejected}>{l.decision === 'APPROVED' ? 'Approved' : 'Rejected'}</Text>
          {` by ${l.decidedBy || l.role} · ${shortDate(l.decidedAt)}${l.comment ? ` — “${l.comment}”` : ''}`}
        </Text>
      ))}
    </View>
  );
}

function Card({ item, busy, onApprove, onReject }: { item: ApprovalItem; busy: boolean; onApprove: () => void; onReject: (reason: string) => void }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const last = item.step >= item.totalSteps;

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <View style={styles.iconWrap}><Icon name={TYPE_ICONS[item.type] || 'approval'} size={22} color={tint.solid} /></View>
        <View style={styles.flex}>
          <Text style={styles.type}>{item.typeLabel.toUpperCase()}</Text>
          <Text style={styles.title}>{item.title}</Text>
        </View>
      </View>
      <Text style={styles.detail}>{item.detail}</Text>
      <ChainBadge chain={item} showSteps style={styles.badge} />
      <View style={styles.metaRow}>
        <Text style={styles.sub}>Since {shortDate(item.startedAt)}</Text>
        {item.step > 1 ? (
          <TouchableOpacity onPress={() => setShowHistory((v) => !v)} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.link}>{showHistory ? 'Hide' : 'Earlier decisions'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {showHistory ? <History id={item.id} /> : null}

      {rejecting ? (
        <View style={styles.rejectBox}>
          <TextField label="Reason for rejecting (the person who asked will see it)" value={reason} onChangeText={setReason} multiline maxLength={500} />
          <View style={styles.actions}>
            <Button label="Back" variant="secondary" onPress={() => { setRejecting(false); setReason(''); }} style={styles.actionBtn} />
            <Button label="Reject" variant="danger" onPress={() => onReject(reason.trim())} loading={busy} disabled={!reason.trim()} style={styles.actionBtn} />
          </View>
        </View>
      ) : (
        <View style={styles.actions}>
          <Button label="Reject" variant="danger" icon="close" onPress={() => setRejecting(true)} disabled={busy} style={styles.actionBtn} />
          <Button label={last ? 'Approve' : 'Approve & send on'} icon="check" color={colors.success} onPress={onApprove} loading={busy} style={styles.actionBtn} />
        </View>
      )}
    </View>
  );
}

/**
 * My Approvals — requests in the school's approval chains (Institute Admin → Workflow Engine)
 * waiting at a step for my role: staff leave, student leave, expenses, fee concessions.
 * Approving sends it on to the next person; the last approval completes it.
 */
export function ApprovalsScreen() {
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);
  const q = useQuery({ queryKey: queryKeys.approvals, queryFn: fetchApprovals });

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.approvals });
    queryClient.invalidateQueries({ queryKey: queryKeys.studentLeave });
    queryClient.invalidateQueries({ queryKey: queryKeys.scholarships });
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll });
  };

  const decide = useMutation({
    mutationFn: ({ id, decision, comment }: { id: string; decision: 'APPROVED' | 'REJECTED'; comment?: string }) => decideApproval(id, decision, comment),
    onMutate: ({ id }) => setBusyId(id),
    onSuccess: (message) => { Alert.alert('Done', message); refreshAll(); },
    // e.g. someone else decided it a moment ago — show the server's words and reload the list
    onError: (err: any) => { Alert.alert('Not saved', err?.response?.data?.message || 'Could not save the decision. Please try again.'); refreshAll(); },
    onSettled: () => setBusyId(null),
  });

  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  const approve = (item: ApprovalItem) => {
    const last = item.step >= item.totalSteps;
    Alert.alert(
      last ? 'Approve this request?' : 'Approve and send on?',
      last
        ? `${item.title}\n\nThis is the last step — the request is approved and the person who asked is told.`
        : `${item.title}\n\nIt goes to ${item.steps[item.step]?.label ?? 'the next approver'} next (step ${item.step + 1} of ${item.totalSteps}).`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Approve', onPress: () => decide.mutate({ id: item.id, decision: 'APPROVED' }) },
      ],
    );
  };

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.list}
      data={q.data}
      keyExtractor={(a) => a.id}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListHeaderComponent={
        q.data?.length ? <Text style={styles.intro}>Approving sends a request on to the next person; the last approval completes it. Rejecting ends it.</Text> : undefined
      }
      ListEmptyComponent={
        <EmptyView icon="task-alt" title="Nothing waiting for you" message="Requests that need your approval in the school’s approval chains appear here." />
      }
      renderItem={({ item }) => (
        <Card
          item={item}
          busy={busyId === item.id}
          onApprove={() => approve(item)}
          onReject={(comment) => decide.mutate({ id: item.id, decision: 'REJECTED', comment })}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  list: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  intro: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.sm },
  flex: { flex: 1, marginLeft: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, borderLeftWidth: 4, borderLeftColor: tint.solid, ...shadow(1) },
  top: { flexDirection: 'row', alignItems: 'center' },
  iconWrap: { width: 42, height: 42, borderRadius: radius.md, backgroundColor: tint.soft, alignItems: 'center', justifyContent: 'center' },
  type: { ...typography.caption, fontWeight: '800', color: tint.solid, letterSpacing: 0.5 },
  title: { ...typography.body, fontWeight: '800', color: colors.textPrimary },
  detail: { ...typography.body, color: colors.textPrimary, marginTop: spacing.sm },
  badge: { marginTop: spacing.sm },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.sm },
  sub: { ...typography.caption, color: colors.textSecondary },
  link: { ...typography.caption, fontWeight: '700', color: tint.solid },
  history: { marginTop: spacing.xs, backgroundColor: colors.surfaceMuted, borderRadius: radius.md, padding: spacing.sm },
  historyLoading: { marginTop: spacing.sm, alignSelf: 'flex-start' },
  historyLine: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  approved: { color: colors.success, fontWeight: '800' },
  rejected: { color: colors.danger, fontWeight: '800' },
  actions: { flexDirection: 'row', marginTop: spacing.md },
  actionBtn: { flex: 1, marginHorizontal: 4 },
  rejectBox: { marginTop: spacing.md },
});
