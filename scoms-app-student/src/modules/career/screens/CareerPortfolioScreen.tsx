import React, { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Button } from '../../../components/Button';
import { TextField } from '../../../components/TextField';
import { queryKeys } from '../../../services/api/queryKeys';
import { longDate, parseDayMonthYear } from '../../../utils/dates';
import {
  ACHIEVEMENT_CATEGORIES,
  Achievement,
  AchievementCategory,
  addAchievement,
  fetchAchievements,
  fetchResume,
  saveResume,
} from '../services/careerService';

const tint = moduleColors.career_portfolio;
type Tab = 'resume' | 'achievements';

// the same limits the server enforces
const SUMMARY_MAX = 1000;
const SKILL_MAX = 40;
const SKILLS_MAX = 30;
const PROJECT_MAX = 200;
const PROJECTS_MAX = 10;
const TITLE_MAX = 150;
const DESC_MAX = 500;

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** A small "type, then add" list editor — used for skills (chips) and projects (rows). */
function ListEditor({
  label, hint, items, onChange, maxItems, maxLength, chips,
}: { label: string; hint: string; items: string[]; onChange: (next: string[]) => void; maxItems: number; maxLength: number; chips?: boolean }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (!v) return;
    if (items.some((x) => x.toLowerCase() === v.toLowerCase())) { setDraft(''); return; }
    if (items.length >= maxItems) { Alert.alert('Limit reached', `You can list up to ${maxItems}.`); return; }
    onChange([...items, v]);
    setDraft('');
  };
  const remove = (i: number) => onChange(items.filter((_, idx) => idx !== i));

  return (
    <View style={styles.block}>
      <Text style={styles.blockLabel}>{label} <Text style={styles.blockCount}>({items.length}/{maxItems})</Text></Text>
      <View style={styles.addRow}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          placeholder={hint}
          placeholderTextColor={colors.textSecondary}
          style={styles.addInput}
          maxLength={maxLength}
          returnKeyType="done"
          blurOnSubmit={false}
        />
        <TouchableOpacity onPress={add} disabled={!draft.trim()} style={[styles.addBtn, { backgroundColor: tint.solid }, !draft.trim() && styles.off]} accessibilityRole="button" accessibilityLabel={`Add to ${label}`}>
          <Icon name="add" size={22} color="#fff" />
        </TouchableOpacity>
      </View>
      {chips ? (
        <View style={styles.chips}>
          {items.map((s, i) => (
            <View key={s} style={[styles.chip, { backgroundColor: tint.soft }]}>
              <Text style={[styles.chipText, { color: tint.solid }]}>{s}</Text>
              <TouchableOpacity onPress={() => remove(i)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${s}`}>
                <Icon name="close" size={16} color={tint.solid} />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      ) : (
        items.map((p, i) => (
          <View key={p} style={styles.itemRow}>
            <Icon name="folder-open" size={18} color={tint.solid} />
            <Text style={styles.itemText}>{p}</Text>
            <TouchableOpacity onPress={() => remove(i)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${p}`}>
              <Icon name="delete-outline" size={20} color={colors.danger} />
            </TouchableOpacity>
          </View>
        ))
      )}
    </View>
  );
}

function ResumeTab() {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: queryKeys.resume, queryFn: fetchResume });
  const [summary, setSummary] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [projects, setProjects] = useState<string[]>([]);
  const [ready, setReady] = useState(false);

  // fill the form once, from what the server has
  useEffect(() => {
    if (q.data && !ready) {
      setSummary(q.data.summary ?? '');
      setSkills(q.data.skills ?? []);
      setProjects(q.data.projects ?? []);
      setReady(true);
    }
  }, [q.data, ready]);

  const dirty = useMemo(() => {
    if (!q.data) return false;
    return summary.trim() !== (q.data.summary ?? '') || !sameList(skills, q.data.skills ?? []) || !sameList(projects, q.data.projects ?? []);
  }, [q.data, summary, skills, projects]);

  const save = useMutation({
    mutationFn: () => saveResume({ summary: summary.trim(), skills, projects }),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.resume, saved);
      setSummary(saved.summary ?? '');
      Alert.alert('Saved', 'Your resume has been updated.');
    },
    onError: (err: any) => Alert.alert('Could not save', err?.response?.data?.message || 'Please try again.'),
  });

  if (q.isLoading || (q.data && !ready)) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TextField label="About me" value={summary} onChangeText={setSummary} multiline maxLength={SUMMARY_MAX} placeholder="A short summary of your strengths and goals" />
      <Text style={styles.counter}>{summary.length}/{SUMMARY_MAX}</Text>
      <ListEditor label="Skills" hint="e.g. Python, Public speaking" items={skills} onChange={setSkills} maxItems={SKILLS_MAX} maxLength={SKILL_MAX} chips />
      <ListEditor label="Projects" hint="e.g. Weather app — school science fair" items={projects} onChange={setProjects} maxItems={PROJECTS_MAX} maxLength={PROJECT_MAX} />
      <Button label={dirty ? 'Save resume' : 'Saved'} onPress={() => save.mutate()} loading={save.isPending} disabled={!dirty} color={tint.solid} />
      <Text style={styles.footnote}>Placement officers see this when you apply to a posting.</Text>
    </ScrollView>
  );
}

function AchievementForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<AchievementCategory>('OTHER');
  const [dateText, setDateText] = useState('');
  const parsed = dateText.trim() ? parseDayMonthYear(dateText) : null;
  const dateError = parsed && 'error' in parsed ? parsed.error : undefined;
  const day = parsed && 'day' in parsed ? parsed.day : null;

  const add = useMutation({
    mutationFn: () => addAchievement({ title: title.trim(), ...(description.trim() ? { description: description.trim() } : {}), category, awardedDate: day as string }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.achievements });
      Alert.alert('Added', 'The achievement is now in your portfolio.');
      onDone();
    },
    onError: (err: any) => Alert.alert('Could not add', err?.response?.data?.message || 'Please try again.'),
  });

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TextField label="Title" value={title} onChangeText={setTitle} maxLength={TITLE_MAX} placeholder="e.g. First prize — District Science Fair" />
      <TextField label="Details (optional)" value={description} onChangeText={setDescription} multiline maxLength={DESC_MAX} />
      <Text style={styles.blockLabel}>Category</Text>
      <View style={styles.cats}>
        {ACHIEVEMENT_CATEGORIES.map((c) => {
          const on = category === c.value;
          return (
            <TouchableOpacity key={c.value} onPress={() => setCategory(c.value)} style={[styles.cat, on && { backgroundColor: tint.solid, borderColor: tint.solid }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
              <Icon name={c.icon} size={16} color={on ? '#fff' : colors.textSecondary} />
              <Text style={[styles.catText, on && styles.catTextOn]}>{c.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <TextField label="Date awarded (DD-MM-YYYY)" value={dateText} onChangeText={setDateText} keyboardType="numbers-and-punctuation" placeholder="14-08-2026" maxLength={10} error={dateError} />
      <Button label="Add to portfolio" onPress={() => add.mutate()} loading={add.isPending} disabled={!title.trim() || !day} color={tint.solid} />
      <Text style={styles.cancel} onPress={onDone} accessibilityRole="button">Cancel</Text>
    </ScrollView>
  );
}

function AchievementsTab({ onNew }: { onNew: () => void }) {
  const q = useQuery({ queryKey: queryKeys.achievements, queryFn: fetchAchievements });
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  const cat = (v: string) => ACHIEVEMENT_CATEGORIES.find((c) => c.value === v) ?? ACHIEVEMENT_CATEGORIES[4];
  return (
    <FlatList
      contentContainerStyle={styles.content}
      data={q.data}
      keyExtractor={(a: Achievement) => a.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListHeaderComponent={
        <TouchableOpacity onPress={onNew} style={[styles.newBtn, { backgroundColor: tint.solid }]} accessibilityRole="button">
          <Icon name="add" size={20} color="#fff" />
          <Text style={styles.newText}>Add achievement</Text>
        </TouchableOpacity>
      }
      ListEmptyComponent={<EmptyView title="No achievements yet" message="Awards, medals and certificates you add will build your portfolio." />}
      renderItem={({ item }) => {
        const c = cat(item.category);
        return (
          <View style={styles.card}>
            <View style={[styles.cardIcon, { backgroundColor: tint.soft }]}>
              <Icon name={c.icon} size={22} color={tint.solid} />
            </View>
            <View style={styles.cardBody}>
              <Text style={styles.cardTitle}>{item.title}</Text>
              {item.description ? <Text style={styles.cardDesc}>{item.description}</Text> : null}
              <Text style={styles.cardMeta}>{c.label} · {longDate(item.awardedDate)}</Text>
            </View>
          </View>
        );
      }}
    />
  );
}

/** The student's resume (summary, skills, projects) and achievements portfolio. Students only. */
export function CareerPortfolioScreen() {
  const [tab, setTab] = useState<Tab>('resume');
  const [adding, setAdding] = useState(false);

  if (adding) return <AchievementForm onDone={() => setAdding(false)} />;
  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        {(['resume', 'achievements'] as Tab[]).map((t) => {
          const on = tab === t;
          return (
            <TouchableOpacity key={t} onPress={() => setTab(t)} style={[styles.tab, on && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
              <Text style={[styles.tabText, on && { color: tint.solid }]}>{t === 'resume' ? 'Resume' : 'Achievements'}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {tab === 'resume' ? <ResumeTab /> : <AchievementsTab onNew={() => setAdding(true)} />}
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
  counter: { ...typography.caption, color: colors.textSecondary, textAlign: 'right', marginBottom: spacing.sm },
  block: { marginBottom: spacing.lg },
  blockLabel: { ...typography.body, fontWeight: '800', color: colors.textPrimary, marginBottom: spacing.sm },
  blockCount: { ...typography.caption, fontWeight: '400', color: colors.textSecondary },
  addRow: { flexDirection: 'row', alignItems: 'center' },
  addInput: { flex: 1, ...typography.body, color: colors.textPrimary, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  addBtn: { width: 42, height: 42, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginLeft: spacing.sm },
  off: { opacity: 0.4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.full, paddingLeft: 12, paddingRight: 8, paddingVertical: 6, marginRight: spacing.sm, marginBottom: spacing.sm },
  chipText: { ...typography.caption, fontWeight: '700', marginRight: 4 },
  itemRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.sm + 2, marginTop: spacing.sm, ...shadow(1) },
  itemText: { ...typography.body, color: colors.textPrimary, flex: 1, marginHorizontal: spacing.sm },
  footnote: { ...typography.caption, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.md },
  cats: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.md },
  cat: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, paddingVertical: 7, borderRadius: radius.full, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginRight: spacing.sm, marginBottom: spacing.sm },
  catText: { ...typography.caption, fontWeight: '700', color: colors.textSecondary, marginLeft: 4 },
  catTextOn: { color: '#fff' },
  cancel: { ...typography.body, color: colors.textSecondary, textAlign: 'center', padding: spacing.md },
  newBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: radius.lg, paddingVertical: spacing.sm + 2, marginBottom: spacing.md },
  newText: { ...typography.body, fontWeight: '700', color: '#fff', marginLeft: spacing.xs },
  card: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  cardIcon: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  cardBody: { flex: 1 },
  cardTitle: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  cardDesc: { ...typography.caption, color: colors.textSecondary, marginTop: 2, lineHeight: 18 },
  cardMeta: { ...typography.caption, fontSize: 11, color: colors.textSecondary, marginTop: spacing.xs },
});
