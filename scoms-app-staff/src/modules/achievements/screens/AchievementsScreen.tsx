import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColor, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Button } from '../../../components/Button';
import { TextField } from '../../../components/TextField';
import { Chip } from '../../../components/Chip';
import { PickerStudent, StudentPicker } from '../../../components/StudentPicker';
import { queryKeys } from '../../../services/api/queryKeys';
import { parseDayMonthYear } from '../../../utils/dates';
import {
  ACHIEVEMENT_CATEGORIES,
  AchievementCategory,
  StaffAchievement,
  addAchievement,
  fetchAchievementPage,
  searchMyStudents,
} from '../services/achievementsService';

const tint = moduleColor('achievements');
const categoryOf = (v: string) => ACHIEVEMENT_CATEGORIES.find((c) => c.value === v) ?? ACHIEVEMENT_CATEGORIES[4];
const awarded = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};
const studentName = (a: StaffAchievement) => (a.student ? `${a.student.firstName} ${a.student.lastName}`.trim() : 'Student');

function AchievementForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [student, setStudent] = useState<PickerStudent | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<AchievementCategory>('OTHER');
  const [dateText, setDateText] = useState('');
  const parsed = dateText.trim() ? parseDayMonthYear(dateText) : null;
  const dateError = parsed && 'error' in parsed ? parsed.error : undefined;
  const day = parsed && 'day' in parsed ? parsed.day : null;

  const save = useMutation({
    mutationFn: () =>
      addAchievement({
        studentId: (student as PickerStudent).id,
        title: title.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        category,
        awardedDate: day as string,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.achievements });
      Alert.alert('Recorded', 'The achievement is in the student’s portfolio and they have been notified.');
      onDone();
    },
    onError: (err: any) => Alert.alert('Not saved', err?.response?.data?.message || 'Could not record the achievement. Please try again.'),
  });

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <StudentPicker value={student} onChange={setStudent} search={searchMyStudents} scope="achievements" />
        <TextField label="Achievement" icon="emoji-events" value={title} onChangeText={setTitle} maxLength={150} placeholder="e.g. First prize — District Science Fair" />
        <TextField label="Details (optional)" icon="notes" value={description} onChangeText={setDescription} multiline maxLength={500} />
        <Text style={styles.label}>Category</Text>
        <View style={styles.chips}>
          {ACHIEVEMENT_CATEGORIES.map((c) => (
            <Chip key={c.value} label={c.label} selected={category === c.value} onPress={() => setCategory(c.value)} style={styles.chip} />
          ))}
        </View>
        <TextField label="Date awarded (DD-MM-YYYY)" icon="event" value={dateText} onChangeText={setDateText} keyboardType="numbers-and-punctuation" placeholder="14-08-2026" maxLength={10} error={dateError} />
        <Button label="Record achievement" icon="check" onPress={() => save.mutate()} loading={save.isPending} disabled={!student || !title.trim() || !day} />
        <Button label="Cancel" variant="secondary" onPress={onDone} style={styles.gapTop} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Awards, medals and certificates of the students I teach; add one for a student of mine. Teachers and HODs. */
export function AchievementsScreen() {
  const [adding, setAdding] = useState(false);
  const q = useInfiniteQuery({
    queryKey: queryKeys.achievements,
    queryFn: ({ pageParam }) => fetchAchievementPage(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });
  const rows = useMemo(() => (q.data?.pages ?? []).flatMap((p) => p.items), [q.data]);

  if (adding) return <AchievementForm onDone={() => setAdding(false)} />;
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.list}
      data={rows}
      keyExtractor={(a) => a.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      onEndReached={() => { if (q.hasNextPage && !q.isFetchingNextPage) q.fetchNextPage(); }}
      onEndReachedThreshold={0.4}
      ListHeaderComponent={<Button label="Record an achievement" icon="add-circle-outline" onPress={() => setAdding(true)} style={styles.addBtn} />}
      ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator style={styles.spin} color={tint.solid} /> : undefined}
      ListEmptyComponent={<EmptyView icon="emoji-events" title="No achievements yet" message="Awards and certificates you record for your students appear here." />}
      renderItem={({ item }) => {
        const c = categoryOf(item.category);
        return (
          <View style={styles.card}>
            <View style={[styles.iconBox, { backgroundColor: tint.soft }]}>
              <Icon name={c.icon} size={22} color={tint.solid} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.title}>{item.title}</Text>
              <Text style={styles.who}>{studentName(item)}{item.student?.section ? ` · ${item.student.section.name}` : ''}</Text>
              {item.description ? <Text style={styles.desc} numberOfLines={3}>{item.description}</Text> : null}
              <Text style={styles.meta}>{c.label} · {awarded(item.awardedDate)}</Text>
            </View>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  list: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  form: { padding: spacing.md, paddingBottom: spacing.xl },
  addBtn: { marginBottom: spacing.md },
  gapTop: { marginTop: spacing.sm },
  spin: { marginVertical: spacing.md },
  label: { ...typography.caption, fontWeight: '700', color: colors.textSecondary, marginBottom: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.md },
  chip: { marginRight: spacing.sm, marginBottom: spacing.sm },
  flex: { flex: 1 },
  card: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  iconBox: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  title: { ...typography.body, fontWeight: '800', color: colors.textPrimary },
  who: { ...typography.caption, fontWeight: '700', color: tint.solid, marginTop: 1 },
  desc: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs, lineHeight: 18 },
  meta: { ...typography.caption, fontSize: 11, color: colors.textSecondary, marginTop: spacing.xs },
});
