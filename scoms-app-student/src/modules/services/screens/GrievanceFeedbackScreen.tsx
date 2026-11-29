import React, { useState } from 'react';
import { Alert, FlatList, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Button } from '../../../components/Button';
import { TextField } from '../../../components/TextField';
import { useParent } from '../../../store/ParentContext';
import { queryKeys } from '../../../services/api/queryKeys';
import { longDate } from '../../../utils/dates';
import { FeedbackSubject, Grievance, fetchFeedbackSubjects, fetchGrievances, submitFeedback, submitGrievance } from '../services/serviceDeskService';

const tint = moduleColors.grievance_feedback;
type Tab = 'grievances' | 'feedback';
const SUBJECT_MAX = 150;
const DESCRIPTION_MAX = 2000;
const COMMENT_MAX = 1000;

const STATUS: Record<string, { text: string; fg: string; bg: string }> = {
  SUBMITTED: { text: 'Received', fg: colors.warning, bg: colors.warningLight },
  UNDER_REVIEW: { text: 'Under review', fg: colors.primary, bg: colors.primaryLight },
  RESOLVED: { text: 'Resolved', fg: colors.success, bg: colors.successLight },
};

function GrievanceForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const send = useMutation({
    mutationFn: () => submitGrievance(subject.trim(), description.trim()),
    onSuccess: (message) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.grievances });
      Alert.alert('Submitted', message);
      onDone();
    },
    onError: (err: any) => Alert.alert('Could not submit', err?.response?.data?.message || 'Please try again.'),
  });
  const ready = subject.trim().length > 0 && description.trim().length > 0;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.privacy}>
        <Icon name="lock" size={18} color={tint.solid} />
        <Text style={styles.privacyText}>Your grievance goes only to the Student Cell. It is kept confidential.</Text>
      </View>
      <TextField label="Subject" value={subject} onChangeText={setSubject} maxLength={SUBJECT_MAX} />
      <TextField label="What happened?" value={description} onChangeText={setDescription} multiline maxLength={DESCRIPTION_MAX} />
      <Text style={styles.counter}>{description.length}/{DESCRIPTION_MAX}</Text>
      <Button label="Submit grievance" onPress={() => send.mutate()} loading={send.isPending} disabled={!ready} />
      <Text style={styles.cancel} onPress={onDone} accessibilityRole="button">Cancel</Text>
    </ScrollView>
  );
}

function GrievanceList({ canWrite, onNew }: { canWrite: boolean; onNew: () => void }) {
  const q = useQuery({ queryKey: queryKeys.grievances, queryFn: fetchGrievances });
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <FlatList
      contentContainerStyle={styles.content}
      data={q.data}
      keyExtractor={(g: Grievance) => g.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListHeaderComponent={
        canWrite ? (
          <TouchableOpacity onPress={onNew} style={[styles.newBtn, { backgroundColor: tint.solid }]} accessibilityRole="button">
            <Icon name="add" size={20} color="#fff" />
            <Text style={styles.newText}>New grievance</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.note}>Grievances are raised by the student. You can follow their progress here.</Text>
        )
      }
      ListEmptyComponent={<EmptyView title="No grievances" message="Anything raised with the Student Cell will be tracked here." />}
      renderItem={({ item }) => {
        const st = STATUS[item.status] ?? STATUS.SUBMITTED;
        return (
          <View style={styles.card}>
            <View style={styles.cardTop}>
              <Text style={styles.cardTitle} numberOfLines={2}>{item.subject}</Text>
              <View style={[styles.badge, { backgroundColor: st.bg }]}>
                <Text style={[styles.badgeText, { color: st.fg }]}>{st.text}</Text>
              </View>
            </View>
            <Text style={styles.cardDesc} numberOfLines={4}>{item.description}</Text>
            <Text style={styles.cardDate}>Raised {longDate(item.createdAt)}</Text>
            {item.resolution ? (
              <View style={styles.resolution}>
                <Text style={styles.resolutionLabel}>RESPONSE</Text>
                <Text style={styles.resolutionText}>{item.resolution}</Text>
              </View>
            ) : null}
          </View>
        );
      }}
    />
  );
}

function Stars({ value, onChange, size = 30 }: { value: number; onChange?: (n: number) => void; size?: number }) {
  return (
    <View style={styles.stars}>
      {[1, 2, 3, 4, 5].map((n) => (
        <TouchableOpacity key={n} disabled={!onChange} onPress={() => onChange?.(n)} hitSlop={4} accessibilityRole="button" accessibilityLabel={`${n} star${n === 1 ? '' : 's'}`}>
          <Icon name={n <= value ? 'star' : 'star-border'} size={size} color={n <= value ? '#F59E0B' : colors.disabled} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

function FeedbackList({ canWrite }: { canWrite: boolean }) {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: queryKeys.feedbackSubjects, queryFn: fetchFeedbackSubjects, enabled: canWrite });
  const [openId, setOpenId] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [comments, setComments] = useState('');

  const send = useMutation({
    mutationFn: (subjectId: string) => submitFeedback(subjectId, rating, comments),
    onSuccess: (message, subjectId) => {
      queryClient.setQueryData<FeedbackSubject[]>(queryKeys.feedbackSubjects, (old) =>
        old?.map((s) => (s.id === subjectId ? { ...s, alreadySubmitted: true, myRating: rating } : s)));
      Alert.alert('Thank you', message);
      setOpenId(null);
      setRating(0);
      setComments('');
    },
    onError: (err: any) => Alert.alert('Could not submit', err?.response?.data?.message || 'Please try again.'),
  });

  if (!canWrite) {
    return <EmptyView title="Feedback is given by students" message="Course feedback is anonymous and is submitted by the student." />;
  }
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <FlatList
      contentContainerStyle={styles.content}
      data={q.data}
      keyExtractor={(s: FeedbackSubject) => s.id}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListHeaderComponent={
        <View style={styles.privacy}>
          <Icon name="visibility-off" size={18} color={tint.solid} />
          <Text style={styles.privacyText}>Anonymous. Teachers and the school never see who gave which rating.</Text>
        </View>
      }
      ListEmptyComponent={<EmptyView title="No subjects" message="Subjects you can rate will appear here." />}
      renderItem={({ item }) => {
        const open = openId === item.id;
        return (
          <View style={styles.card}>
            <View style={styles.cardTop}>
              <Text style={styles.cardTitle} numberOfLines={2}>{item.name}</Text>
              {item.alreadySubmitted ? <Stars value={item.myRating ?? 0} size={18} /> : null}
            </View>
            {item.alreadySubmitted ? (
              <Text style={styles.done}>Feedback given — thank you</Text>
            ) : open ? (
              <View>
                <Text style={styles.rateLabel}>How was this subject?</Text>
                <Stars value={rating} onChange={setRating} />
                <TextField label="Comments (optional)" value={comments} onChangeText={setComments} multiline maxLength={COMMENT_MAX} />
                <Button label="Submit feedback" onPress={() => send.mutate(item.id)} loading={send.isPending} disabled={rating < 1} />
                <Text style={styles.cancel} onPress={() => { setOpenId(null); setRating(0); setComments(''); }} accessibilityRole="button">Cancel</Text>
              </View>
            ) : (
              <TouchableOpacity onPress={() => { setOpenId(item.id); setRating(0); setComments(''); }} style={styles.rateBtn} accessibilityRole="button" accessibilityLabel={`Rate ${item.name}`}>
                <Icon name="rate-review" size={18} color={tint.solid} />
                <Text style={[styles.rateBtnText, { color: tint.solid }]}>Give feedback</Text>
              </TouchableOpacity>
            )}
          </View>
        );
      }}
    />
  );
}

/** Grievances (confidential, raised with the Student Cell) and anonymous course feedback. */
export function GrievanceFeedbackScreen() {
  const { isParent } = useParent();
  const [tab, setTab] = useState<Tab>('grievances');
  const [writing, setWriting] = useState(false);

  if (writing) return <GrievanceForm onDone={() => setWriting(false)} />;
  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        {(['grievances', 'feedback'] as Tab[]).map((t) => {
          const on = tab === t;
          return (
            <TouchableOpacity key={t} onPress={() => setTab(t)} style={[styles.tab, on && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
              <Text style={[styles.tabText, on && { color: tint.solid }]}>{t === 'grievances' ? 'Grievances' : 'Feedback'}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {tab === 'grievances' ? <GrievanceList canWrite={!isParent} onNew={() => setWriting(true)} /> : <FeedbackList canWrite={!isParent} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  tabs: { flexDirection: 'row', margin: spacing.md, marginBottom: 0, backgroundColor: colors.surfaceMuted, borderRadius: radius.lg, padding: 4 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radius.md },
  tabOn: { backgroundColor: colors.surface, ...shadow(1) },
  tabText: { ...typography.body, fontWeight: '700', color: colors.textSecondary },
  privacy: { flexDirection: 'row', alignItems: 'center', backgroundColor: tint.soft, borderRadius: radius.md, padding: spacing.sm + 2, marginBottom: spacing.md },
  privacyText: { ...typography.caption, color: colors.textPrimary, marginLeft: spacing.sm, flex: 1 },
  note: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.md },
  newBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: radius.lg, paddingVertical: spacing.sm + 2, marginBottom: spacing.md },
  newText: { ...typography.body, fontWeight: '700', color: '#fff', marginLeft: spacing.xs },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { ...typography.body, fontWeight: '700', color: colors.textPrimary, flex: 1, marginRight: spacing.sm },
  cardDesc: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs, lineHeight: 18 },
  cardDate: { ...typography.caption, fontSize: 11, color: colors.textSecondary, marginTop: spacing.xs },
  badge: { borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { ...typography.caption, fontWeight: '800' },
  resolution: { marginTop: spacing.sm, backgroundColor: colors.successLight, borderRadius: radius.md, padding: spacing.sm + 2 },
  resolutionLabel: { ...typography.overline, color: colors.success },
  resolutionText: { ...typography.body, color: colors.textPrimary, marginTop: 2 },
  stars: { flexDirection: 'row', marginVertical: spacing.xs },
  rateLabel: { ...typography.caption, fontWeight: '700', color: colors.textSecondary, marginTop: spacing.sm },
  rateBtn: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm },
  rateBtnText: { ...typography.body, fontWeight: '700', marginLeft: spacing.xs },
  done: { ...typography.caption, color: colors.success, fontWeight: '700', marginTop: spacing.xs },
  counter: { ...typography.caption, color: colors.textSecondary, textAlign: 'right', marginBottom: spacing.sm },
  cancel: { ...typography.body, color: colors.textSecondary, textAlign: 'center', padding: spacing.md },
});
