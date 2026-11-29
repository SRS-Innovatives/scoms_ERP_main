import React, { useState } from 'react';
import { Alert, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { queryKeys } from '../../../services/api/queryKeys';
import { daysFromToday, longDate, shortDate } from '../../../utils/dates';
import { MyApplication, Posting, PostingType, applyToPosting, fetchMyApplications, fetchPostings } from '../services/careerService';

const tint = moduleColors.placements;
type Tab = 'openings' | 'applications';
type Filter = 'ALL' | PostingType;

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'INTERNSHIP', label: 'Internships' },
  { key: 'PLACEMENT', label: 'Placements' },
];
const TYPE_LABEL: Record<string, string> = { INTERNSHIP: 'Internship', PLACEMENT: 'Placement' };
const STATUS: Record<string, { text: string; fg: string; bg: string }> = {
  APPLIED: { text: 'Applied', fg: colors.warning, bg: colors.warningLight },
  SHORTLISTED: { text: 'Shortlisted', fg: colors.primary, bg: colors.primaryLight },
  SELECTED: { text: 'Selected', fg: colors.success, bg: colors.successLight },
  REJECTED: { text: 'Not selected', fg: colors.danger, bg: colors.dangerLight },
};
const statusOf = (s: string) => STATUS[s] ?? STATUS.APPLIED;

function deadlineInfo(p: Posting): { text: string; urgent: boolean } | null {
  if (!p.applicationDeadline) return null;
  if (p.deadlinePassed) return { text: 'Applications closed', urgent: true };
  const left = daysFromToday(p.applicationDeadline);
  if (left <= 0) return { text: 'Last day to apply — today', urgent: true };
  if (left <= 3) return { text: `${left} day${left === 1 ? '' : 's'} left to apply`, urgent: true };
  return { text: `Apply before ${shortDate(p.applicationDeadline)}`, urgent: false };
}

function Detail({ icon, text }: { icon: string; text: string | null }) {
  if (!text) return null;
  return (
    <View style={styles.detail}>
      <Icon name={icon} size={15} color={colors.textSecondary} />
      <Text style={styles.detailText}>{text}</Text>
    </View>
  );
}

function PostingCard({ p, applying, onApply }: { p: Posting; applying: boolean; onApply: () => void }) {
  const [more, setMore] = useState(false);
  const dl = deadlineInfo(p);
  const app = p.myApplication;
  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <View style={styles.flex}>
          <Text style={styles.title}>{p.title}</Text>
          <Text style={styles.company}>{p.company}</Text>
        </View>
        <View style={[styles.typeChip, { backgroundColor: tint.soft }]}>
          <Text style={[styles.typeText, { color: tint.solid }]}>{TYPE_LABEL[p.type] ?? p.type}</Text>
        </View>
      </View>

      <Detail icon="place" text={p.location} />
      <Detail icon="payments" text={p.compensation} />
      <Detail icon="school" text={p.eligibility ? `Eligibility: ${p.eligibility}` : null} />

      {p.description ? (
        <TouchableOpacity onPress={() => setMore((v) => !v)} accessibilityRole="button" accessibilityLabel={more ? 'Show less' : 'Read more'}>
          <Text style={styles.desc} numberOfLines={more ? undefined : 3}>{p.description}</Text>
          <Text style={[styles.more, { color: tint.solid }]}>{more ? 'Show less' : 'Read more'}</Text>
        </TouchableOpacity>
      ) : null}

      <View style={styles.footer}>
        {dl ? <Text style={[styles.deadline, dl.urgent && styles.deadlineUrgent]}>{dl.text}</Text> : <View />}
        {app ? (
          <View style={[styles.badge, { backgroundColor: statusOf(app.status).bg }]}>
            <Text style={[styles.badgeText, { color: statusOf(app.status).fg }]}>{statusOf(app.status).text}</Text>
          </View>
        ) : p.deadlinePassed ? null : (
          <TouchableOpacity onPress={onApply} disabled={applying} style={[styles.apply, { backgroundColor: tint.solid }, applying && styles.applyBusy]} accessibilityRole="button" accessibilityLabel={`Apply to ${p.title} at ${p.company}`}>
            <Text style={styles.applyText}>{applying ? 'Applying…' : 'Apply'}</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

function Openings() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [applyingId, setApplyingId] = useState<string | null>(null);
  // one list for every filter: switching chips is instant and costs no extra request
  const q = useQuery({ queryKey: queryKeys.postings, queryFn: () => fetchPostings() });

  const apply = useMutation({
    mutationFn: applyToPosting,
    onMutate: (id: string) => setApplyingId(id),
    onSuccess: (message) => {
      Alert.alert('Applied', message);
      queryClient.invalidateQueries({ queryKey: queryKeys.postings });
      queryClient.invalidateQueries({ queryKey: queryKeys.myApplications });
    },
    onError: (err: any) => Alert.alert('Could not apply', err?.response?.data?.message || 'Please try again.'),
    onSettled: () => setApplyingId(null),
  });

  const list = (q.data ?? []).filter((p) => filter === 'ALL' || p.type === filter);
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  const confirmApply = (p: Posting) =>
    Alert.alert('Apply?', `Send your application for ${p.title} at ${p.company}? Your school profile and resume are shared with the placement cell.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Apply', onPress: () => apply.mutate(p.id) },
    ]);

  return (
    <FlatList
      contentContainerStyle={styles.content}
      data={list}
      keyExtractor={(p) => p.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListHeaderComponent={
        <View style={styles.filters}>
          {FILTERS.map((f) => {
            const on = filter === f.key;
            return (
              <TouchableOpacity key={f.key} onPress={() => setFilter(f.key)} style={[styles.filter, on && { backgroundColor: tint.solid, borderColor: tint.solid }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
                <Text style={[styles.filterText, on && styles.filterTextOn]}>{f.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      }
      ListEmptyComponent={<EmptyView title="No openings right now" message="New internships and placement drives posted by your school appear here." />}
      renderItem={({ item }) => <PostingCard p={item} applying={applyingId === item.id} onApply={() => confirmApply(item)} />}
    />
  );
}

function Applications() {
  const q = useQuery({ queryKey: queryKeys.myApplications, queryFn: fetchMyApplications });
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <FlatList
      contentContainerStyle={styles.content}
      data={q.data}
      keyExtractor={(a: MyApplication) => a.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListEmptyComponent={<EmptyView title="No applications yet" message="Postings you apply to will be tracked here, with their status." />}
      renderItem={({ item }) => {
        const st = statusOf(item.status);
        return (
          <View style={styles.card}>
            <View style={styles.top}>
              <View style={styles.flex}>
                <Text style={styles.title}>{item.jobPosting?.title ?? 'Posting'}</Text>
                <Text style={styles.company}>{item.jobPosting?.company ?? ''}</Text>
              </View>
              <View style={[styles.badge, { backgroundColor: st.bg }]}>
                <Text style={[styles.badgeText, { color: st.fg }]}>{st.text}</Text>
              </View>
            </View>
            <Text style={styles.applied}>Applied {longDate(item.appliedAt)}</Text>
          </View>
        );
      }}
    />
  );
}

/** Internships and placement drives posted by the school, and the student's applications. Students only. */
export function PlacementsScreen() {
  const [tab, setTab] = useState<Tab>('openings');
  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        {(['openings', 'applications'] as Tab[]).map((t) => {
          const on = tab === t;
          return (
            <TouchableOpacity key={t} onPress={() => setTab(t)} style={[styles.tab, on && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
              <Text style={[styles.tabText, on && { color: tint.solid }]}>{t === 'openings' ? 'Openings' : 'My applications'}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {tab === 'openings' ? <Openings /> : <Applications />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  tabs: { flexDirection: 'row', margin: spacing.md, marginBottom: 0, backgroundColor: colors.surfaceMuted, borderRadius: radius.lg, padding: 4 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radius.md },
  tabOn: { backgroundColor: colors.surface, ...shadow(1) },
  tabText: { ...typography.body, fontWeight: '700', color: colors.textSecondary },
  filters: { flexDirection: 'row', marginBottom: spacing.sm },
  filter: { paddingHorizontal: spacing.md, paddingVertical: 7, borderRadius: radius.full, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginRight: spacing.sm },
  filterText: { ...typography.caption, fontWeight: '700', color: colors.textSecondary },
  filterTextOn: { color: '#fff' },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  top: { flexDirection: 'row', alignItems: 'flex-start' },
  title: { ...typography.body, fontWeight: '800', color: colors.textPrimary },
  company: { ...typography.caption, color: colors.textSecondary, marginTop: 1 },
  typeChip: { borderRadius: radius.sm, paddingHorizontal: 9, paddingVertical: 3, marginLeft: spacing.sm },
  typeText: { ...typography.caption, fontWeight: '800' },
  detail: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs + 2 },
  detailText: { ...typography.caption, color: colors.textPrimary, marginLeft: spacing.xs, flex: 1 },
  desc: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.sm, lineHeight: 18 },
  more: { ...typography.caption, fontWeight: '700', marginTop: 2 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md },
  deadline: { ...typography.caption, color: colors.textSecondary, flex: 1, marginRight: spacing.sm },
  deadlineUrgent: { color: colors.danger, fontWeight: '700' },
  apply: { borderRadius: radius.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  applyBusy: { opacity: 0.6 },
  applyText: { ...typography.body, fontWeight: '800', color: '#fff' },
  badge: { borderRadius: radius.full, paddingHorizontal: 12, paddingVertical: 4 },
  badgeText: { ...typography.caption, fontWeight: '800' },
  applied: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.sm },
});
