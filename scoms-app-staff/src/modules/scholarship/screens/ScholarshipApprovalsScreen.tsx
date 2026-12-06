import React, { useState } from 'react';
import { Alert, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColor, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Avatar } from '../../../components/Avatar';
import { Button } from '../../../components/Button';
import { Chip } from '../../../components/Chip';
import { TextField } from '../../../components/TextField';
import { ChainBadge } from '../../../components/ChainBadge';
import { queryKeys } from '../../../services/api/queryKeys';
import { shortDate } from '../../../utils/dates';
import { ScholarshipApplication, ScholarshipStatus, fetchScholarships, reviewScholarship } from '../services/scholarshipService';

const tint = moduleColor('scholarship_approvals');
const FILTERS: { key: ScholarshipStatus; label: string }[] = [
  { key: 'PENDING', label: 'Pending' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'REJECTED', label: 'Rejected' },
];
const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const nameOf = (a: ScholarshipApplication) => `${a.student.firstName} ${a.student.lastName}`.trim();

function Card({ a, busy, onApprove, onReject }: { a: ScholarshipApplication; busy: boolean; onApprove: () => void; onReject: (reason: string) => void }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const inChain = a.status === 'PENDING' && !!a.approvalChain;
  const pending = a.status === 'PENDING' && !inChain; // in a chain it is decided in My Approvals
  const fee = a.feeAssignment;

  return (
    <View style={[styles.card, pending && styles.cardActionable]}>
      <View style={styles.top}>
        <Avatar name={nameOf(a)} size={44} />
        <View style={styles.flex}>
          <Text style={styles.name} numberOfLines={1}>{nameOf(a)}</Text>
          <Text style={styles.meta} numberOfLines={1}>Roll {a.student.rollNumber}{a.student.section ? ` · ${a.student.section.name}` : ''}</Text>
        </View>
        <Text style={styles.amount}>{rupees(a.amount)}</Text>
      </View>

      <Text style={styles.scheme}>{a.scheme.name}</Text>
      <Text style={styles.reason}>{a.reason}</Text>
      {a.referenceNo ? <Text style={styles.sub}>Reference: {a.referenceNo}</Text> : null}
      <Text style={styles.sub}>Applied {shortDate(a.createdAt)}</Text>

      {fee ? (
        <View style={styles.fee}>
          <Text style={styles.feeTitle}>{fee.feeStructure?.name ?? 'Fee'}</Text>
          <Text style={styles.feeText}>Total {rupees(fee.totalAmount)} · already conceded {rupees(fee.discountAmount)} · due {rupees(fee.dueAmount)}</Text>
        </View>
      ) : null}

      {inChain ? (
        <ChainBadge chain={a.approvalChain} showSteps style={styles.rejectBox} />
      ) : pending ? (
        rejecting ? (
          <View style={styles.rejectBox}>
            <TextField label="Reason for rejecting (shown to the student)" value={reason} onChangeText={setReason} multiline maxLength={500} />
            <View style={styles.actions}>
              <Button label="Back" variant="secondary" onPress={() => { setRejecting(false); setReason(''); }} style={styles.actionBtn} />
              <Button label="Reject" variant="danger" onPress={() => onReject(reason.trim())} loading={busy} disabled={!reason.trim()} style={styles.actionBtn} />
            </View>
          </View>
        ) : (
          <View style={styles.actions}>
            <Button label="Reject" variant="danger" icon="close" onPress={() => setRejecting(true)} disabled={busy} style={styles.actionBtn} />
            <Button label="Approve" icon="check" color={colors.success} onPress={onApprove} loading={busy} style={styles.actionBtn} />
          </View>
        )
      ) : a.reviewRemarks ? (
        <Text style={styles.remarks}>“{a.reviewRemarks}”</Text>
      ) : null}
    </View>
  );
}

/** Scholarship / concession applications from the students of the class I am the class teacher of. */
export function ScholarshipApprovalsScreen() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<ScholarshipStatus>('PENDING');
  const [busyId, setBusyId] = useState<string | null>(null);
  const q = useQuery({ queryKey: [...queryKeys.scholarships, filter], queryFn: () => fetchScholarships(filter) });

  const review = useMutation({
    mutationFn: ({ id, decision, remarks }: { id: string; decision: 'APPROVE' | 'REJECT'; remarks?: string }) => reviewScholarship(id, decision, remarks),
    onMutate: ({ id }) => setBusyId(id),
    onSuccess: (message) => {
      Alert.alert('Done', message);
      queryClient.invalidateQueries({ queryKey: queryKeys.scholarships });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll });
    },
    onError: (err: any) => Alert.alert('Not saved', err?.response?.data?.message || 'Could not save the decision. Please try again.'),
    onSettled: () => setBusyId(null),
  });

  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  // the server says so when you are not a class teacher — then there is never anything to show
  const notClassTeacher = /not the class teacher/i.test(q.data?.message ?? '');
  const approve = (a: ScholarshipApplication) =>
    Alert.alert(
      'Approve this scholarship?',
      `${rupees(a.amount)} is taken off ${nameOf(a)}’s fee straight away and cannot be undone here. The student is notified.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Approve', onPress: () => review.mutate({ id: a.id, decision: 'APPROVE' }) },
      ],
    );

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.list}
      data={q.data?.items}
      keyExtractor={(a) => a.id}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListHeaderComponent={
        notClassTeacher ? undefined : (
          <View style={styles.filters}>
            {FILTERS.map((f) => (
              <Chip key={f.key} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} style={styles.filter} />
            ))}
          </View>
        )
      }
      ListEmptyComponent={
        notClassTeacher ? (
          <EmptyView icon="school" title="Class teachers only" message="Scholarship applications are decided by each student’s class teacher. You are not the class teacher of any class." />
        ) : (
          <EmptyView icon="verified" title={filter === 'PENDING' ? 'Nothing waiting' : `No ${filter.toLowerCase()} applications`} message="Applications from your class appear here." />
        )
      }
      renderItem={({ item }) => (
        <Card
          a={item}
          busy={busyId === item.id}
          onApprove={() => approve(item)}
          onReject={(remarks) => review.mutate({ id: item.id, decision: 'REJECT', remarks })}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  list: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  flex: { flex: 1, marginHorizontal: spacing.sm },
  filters: { flexDirection: 'row', marginBottom: spacing.sm },
  filter: { marginRight: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  cardActionable: { borderLeftWidth: 4, borderLeftColor: tint.solid },
  top: { flexDirection: 'row', alignItems: 'center' },
  name: { ...typography.body, fontWeight: '800', color: colors.textPrimary },
  meta: { ...typography.caption, color: colors.textSecondary },
  amount: { ...typography.h3, fontWeight: '800', color: tint.solid },
  scheme: { ...typography.body, fontWeight: '700', color: tint.solid, marginTop: spacing.sm },
  reason: { ...typography.body, color: colors.textPrimary, marginTop: 2 },
  sub: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  fee: { backgroundColor: colors.surfaceMuted, borderRadius: radius.md, padding: spacing.sm + 2, marginTop: spacing.sm },
  feeTitle: { ...typography.caption, fontWeight: '800', color: colors.textPrimary },
  feeText: { ...typography.caption, color: colors.textSecondary, marginTop: 1 },
  actions: { flexDirection: 'row', marginTop: spacing.md },
  actionBtn: { flex: 1, marginHorizontal: 4 },
  rejectBox: { marginTop: spacing.md },
  remarks: { ...typography.caption, fontStyle: 'italic', color: colors.textSecondary, marginTop: spacing.sm },
});
