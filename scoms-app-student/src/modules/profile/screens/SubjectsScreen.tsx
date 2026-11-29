import React from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useQuery } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { queryKeys } from '../../../services/api/queryKeys';
import { MySubject, fetchMySubjects } from '../services/recordsService';

const tint = moduleColors.subjects;
const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

function SubjectRow({ s }: { s: MySubject }) {
  const assigned = s.faculty !== 'Not yet assigned';
  return (
    <View style={styles.card}>
      <View style={[styles.iconBox, { backgroundColor: tint.soft }]}>
        <Icon name="menu-book" size={22} color={tint.solid} />
      </View>
      <View style={styles.body}>
        <Text style={styles.name} numberOfLines={2}>{s.name}</Text>
        <View style={styles.metaRow}>
          {s.code ? <Text style={styles.meta}>{s.code}</Text> : null}
          {s.credits != null ? <Text style={styles.meta}>{s.credits} credit{s.credits === 1 ? '' : 's'}</Text> : null}
          {s.type ? <Text style={styles.type}>{titleCase(s.type)}</Text> : null}
        </View>
        <View style={styles.teacherRow}>
          <Icon name="person" size={14} color={assigned ? colors.textSecondary : colors.disabled} />
          <Text style={[styles.teacher, !assigned && styles.teacherNone]} numberOfLines={1}>{s.faculty}</Text>
        </View>
      </View>
    </View>
  );
}

/** The student's (active child's) subjects with the teacher for each. */
export function SubjectsScreen() {
  const q = useQuery({ queryKey: queryKeys.subjects, queryFn: fetchMySubjects });
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={q.data}
      keyExtractor={(s) => s.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListHeaderComponent={q.data?.length ? <Text style={styles.count}>{q.data.length} subjects this year</Text> : undefined}
      ListEmptyComponent={<EmptyView title="No subjects yet" message="Subjects appear here once the class timetable is set up." />}
      renderItem={({ item }) => <SubjectRow s={item} />}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  count: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.sm, fontWeight: '700' },
  card: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  iconBox: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  body: { flex: 1 },
  name: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 4 },
  meta: { ...typography.caption, color: colors.textSecondary, marginRight: spacing.sm },
  type: { ...typography.caption, fontWeight: '700', color: tint.solid, backgroundColor: tint.soft, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 1, overflow: 'hidden' },
  teacherRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs + 2 },
  teacher: { ...typography.caption, color: colors.textSecondary, marginLeft: 4, flex: 1 },
  teacherNone: { fontStyle: 'italic', color: colors.disabled },
});
