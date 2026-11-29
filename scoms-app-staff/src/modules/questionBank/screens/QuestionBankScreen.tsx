import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColor, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Button } from '../../../components/Button';
import { Chip, ChipTone } from '../../../components/Chip';
import { TextField } from '../../../components/TextField';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import { queryKeys } from '../../../services/api/queryKeys';
import {
  APP_QUESTION_TYPES,
  DIFFICULTIES,
  Difficulty,
  GeneratedPaper,
  MySubject,
  Question,
  QuestionType,
  createQuestion,
  fetchMySubjects,
  fetchQuestionPage,
  formatPaper,
  generatePaper,
  typeLabel,
} from '../services/questionBankService';

const tint = moduleColor('question_bank');
type Tab = 'bank' | 'paper';
const LEVEL_TONE: Record<string, ChipTone> = { EASY: 'success', MEDIUM: 'warning', HARD: 'danger' };
const levelLabel = (d: string) => DIFFICULTIES.find((x) => x.value === d)?.label ?? d;
const subjectLabel = (s: MySubject) => `${s.name}${s.course?.name ? ` · ${s.course.name}` : ''}`;

function QuestionForm({ subjects, onDone }: { subjects: MySubject[]; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? '');
  const [type, setType] = useState<QuestionType>('MCQ');
  const [difficulty, setDifficulty] = useState<Difficulty>('MEDIUM');
  const [marks, setMarks] = useState('1');
  const [text, setText] = useState('');
  const [options, setOptions] = useState(['', '', '', '']);
  const [correct, setCorrect] = useState<number | null>(null); // MCQ: which option is right
  const [tf, setTf] = useState<'True' | 'False'>('True');
  const [answer, setAnswer] = useState('');
  const [chapter, setChapter] = useState('');
  const [explanation, setExplanation] = useState('');

  const filled = options.map((o) => o.trim());
  const mcqOk = type !== 'MCQ' || (filled.filter(Boolean).length >= 2 && correct !== null && !!filled[correct] && new Set(filled.filter(Boolean).map((o) => o.toLowerCase())).size === filled.filter(Boolean).length);
  const answerText = type === 'MCQ' ? (correct !== null ? filled[correct] : '') : type === 'TRUE_FALSE' ? tf : answer.trim();
  const marksNum = Number(marks);
  const ready = !!subjectId && !!text.trim() && !!answerText && mcqOk && Number.isFinite(marksNum) && marksNum > 0 && marksNum <= 100;

  const save = useMutation({
    mutationFn: () =>
      createQuestion({
        subjectId,
        type,
        difficulty,
        marks: marksNum,
        questionText: text.trim(),
        ...(type === 'MCQ' ? { options: filled.filter(Boolean) } : {}),
        correctAnswer: answerText,
        ...(chapter.trim() ? { chapter: chapter.trim() } : {}),
        ...(explanation.trim() ? { explanation: explanation.trim() } : {}),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.questionBank });
      Alert.alert('Added', 'The question is in your bank.');
      onDone();
    },
    onError: (err: any) => Alert.alert('Not saved', err?.response?.data?.message || 'Could not save the question. Please try again.'),
  });

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>Subject</Text>
        <View style={styles.chips}>
          {subjects.map((s) => (
            <Chip key={s.id} label={subjectLabel(s)} selected={subjectId === s.id} onPress={() => setSubjectId(s.id)} style={styles.chip} />
          ))}
        </View>
        <Text style={styles.label}>Type</Text>
        <View style={styles.chips}>
          {APP_QUESTION_TYPES.map((t) => (
            <Chip key={t.value} label={t.label} selected={type === t.value} onPress={() => setType(t.value)} style={styles.chip} />
          ))}
        </View>
        <Text style={styles.label}>Difficulty</Text>
        <View style={styles.chips}>
          {DIFFICULTIES.map((d) => (
            <Chip key={d.value} label={d.label} selected={difficulty === d.value} onPress={() => setDifficulty(d.value)} style={styles.chip} />
          ))}
        </View>

        <TextField label="Question" icon="help-outline" value={text} onChangeText={setText} multiline maxLength={2000} />

        {type === 'MCQ' ? (
          <View style={styles.optionsBox}>
            <Text style={styles.label}>Options — tap the circle beside the right one</Text>
            {options.map((o, i) => (
              <View key={i} style={styles.optionRow}>
                <TouchableOpacity onPress={() => setCorrect(i)} hitSlop={8} accessibilityRole="radio" accessibilityState={{ checked: correct === i }} accessibilityLabel={`Option ${String.fromCharCode(65 + i)} is correct`}>
                  <Icon name={correct === i ? 'check-circle' : 'radio-button-unchecked'} size={26} color={correct === i ? colors.success : colors.disabled} />
                </TouchableOpacity>
                <TextInput
                  value={o}
                  onChangeText={(v) => setOptions((prev) => prev.map((x, j) => (j === i ? v : x)))}
                  placeholder={`Option ${String.fromCharCode(65 + i)}`}
                  placeholderTextColor={colors.textSecondary}
                  style={styles.optionInput}
                  maxLength={300}
                />
              </View>
            ))}
          </View>
        ) : type === 'TRUE_FALSE' ? (
          <View style={styles.chips}>
            {(['True', 'False'] as const).map((v) => (
              <Chip key={v} label={`Answer: ${v}`} selected={tf === v} onPress={() => setTf(v)} style={styles.chip} />
            ))}
          </View>
        ) : (
          <TextField label="Model answer" icon="check" value={answer} onChangeText={setAnswer} multiline maxLength={2000} />
        )}

        <TextField label="Marks" icon="grade" value={marks} onChangeText={setMarks} keyboardType="decimal-pad" maxLength={5} />
        <TextField label="Chapter (optional)" icon="bookmark-border" value={chapter} onChangeText={setChapter} maxLength={150} />
        <TextField label="Explanation (optional)" icon="notes" value={explanation} onChangeText={setExplanation} multiline maxLength={1000} />
        <Button label="Add to question bank" icon="check" onPress={() => save.mutate()} loading={save.isPending} disabled={!ready} />
        <Button label="Cancel" variant="secondary" onPress={onDone} style={styles.gapTop} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function BankTab({ subjects, onAdd }: { subjects: MySubject[]; onAdd: () => void }) {
  const [subjectId, setSubjectId] = useState<string | undefined>(undefined);
  const [difficulty, setDifficulty] = useState<Difficulty | undefined>(undefined);
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim(), 350);

  const list = useInfiniteQuery({
    queryKey: [...queryKeys.questionBank, 'list', subjectId ?? 'all', difficulty ?? 'all', q],
    queryFn: ({ pageParam }) => fetchQuestionPage(pageParam, { subjectId, difficulty, q: q.length >= 2 ? q : undefined }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  });
  const rows = useMemo(() => (list.data?.pages ?? []).flatMap((p) => p.items), [list.data]);
  const total = list.data?.pages[0]?.total;

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={rows}
      keyExtractor={(x) => x.id}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => { list.refetch(); }} colors={[tint.solid]} />}
      onEndReached={() => { if (list.hasNextPage && !list.isFetchingNextPage) list.fetchNextPage(); }}
      onEndReachedThreshold={0.4}
      ListHeaderComponent={
        <View>
          <Button label="Add a question" icon="add-circle-outline" onPress={onAdd} style={styles.addBtn} />
          <View style={styles.search}>
            <Icon name="search" size={18} color={colors.textSecondary} />
            <TextInput value={search} onChangeText={setSearch} placeholder="Search questions" placeholderTextColor={colors.textSecondary} style={styles.searchInput} />
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            <Chip label="All subjects" selected={!subjectId} onPress={() => setSubjectId(undefined)} style={styles.chip} />
            {subjects.map((s) => (
              <Chip key={s.id} label={s.name} selected={subjectId === s.id} onPress={() => setSubjectId(s.id)} style={styles.chip} />
            ))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            <Chip label="Any level" selected={!difficulty} onPress={() => setDifficulty(undefined)} style={styles.chip} />
            {DIFFICULTIES.map((d) => (
              <Chip key={d.value} label={d.label} selected={difficulty === d.value} onPress={() => setDifficulty(d.value)} style={styles.chip} />
            ))}
          </ScrollView>
          {total !== undefined ? <Text style={styles.count}>{total} question{total === 1 ? '' : 's'}</Text> : null}
        </View>
      }
      ListEmptyComponent={
        list.isLoading ? <LoadingView /> : list.isError ? <ErrorView onRetry={list.refetch} /> : <EmptyView icon="quiz" title="No questions" message="Questions you add for your subjects appear here." />
      }
      ListFooterComponent={list.isFetchingNextPage ? <ActivityIndicator style={styles.spin} color={tint.solid} /> : undefined}
      renderItem={({ item }) => <QuestionCard q={item} />}
    />
  );
}

function QuestionCard({ q }: { q: Question }) {
  const [show, setShow] = useState(false);
  return (
    <TouchableOpacity onPress={() => setShow((v) => !v)} activeOpacity={0.85} style={styles.card} accessibilityRole="button" accessibilityLabel={show ? 'Hide the answer' : 'Show the answer'}>
      <View style={styles.cardTop}>
        <Chip label={levelLabel(q.difficulty)} tone={LEVEL_TONE[q.difficulty] ?? 'neutral'} />
        <Text style={styles.cardMeta}>{typeLabel(q.type)} · {q.marks} mark{q.marks === 1 ? '' : 's'}</Text>
      </View>
      <Text style={styles.qText}>{q.questionText}</Text>
      {(q.options ?? []).map((o, i) => (
        <Text key={o} style={[styles.option, show && o === q.correctAnswer && styles.optionRight]}>{String.fromCharCode(65 + i)}. {o}</Text>
      ))}
      {show ? (
        <View style={styles.answer}>
          <Text style={styles.answerLabel}>ANSWER</Text>
          <Text style={styles.answerText}>{q.correctAnswer}</Text>
          {q.explanation ? <Text style={styles.explain}>{q.explanation}</Text> : null}
        </View>
      ) : (
        <Text style={styles.reveal}>Tap to show the answer</Text>
      )}
      <Text style={styles.cardMeta}>{[q.subject?.name, q.chapter].filter(Boolean).join(' · ')}</Text>
    </TouchableOpacity>
  );
}

function Stepper({ label, value, onChange, tone }: { label: string; value: number; onChange: (n: number) => void; tone: string }) {
  return (
    <View style={styles.stepRow}>
      <Text style={[styles.stepLabel, { color: tone }]}>{label}</Text>
      <View style={styles.stepper}>
        <TouchableOpacity onPress={() => onChange(Math.max(0, value - 1))} disabled={value <= 0} style={styles.stepBtn} accessibilityRole="button" accessibilityLabel={`Fewer ${label} questions`}>
          <Icon name="remove" size={22} color={value <= 0 ? colors.disabled : colors.primary} />
        </TouchableOpacity>
        <Text style={styles.stepValue}>{value}</Text>
        <TouchableOpacity onPress={() => onChange(Math.min(50, value + 1))} disabled={value >= 50} style={styles.stepBtn} accessibilityRole="button" accessibilityLabel={`More ${label} questions`}>
          <Icon name="add" size={22} color={value >= 50 ? colors.disabled : colors.primary} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function PaperTab({ subjects }: { subjects: MySubject[] }) {
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? '');
  const [easy, setEasy] = useState(5);
  const [medium, setMedium] = useState(5);
  const [hard, setHard] = useState(2);
  const [paper, setPaper] = useState<GeneratedPaper | null>(null);
  const subject = subjects.find((s) => s.id === subjectId);

  const gen = useMutation({
    mutationFn: () => generatePaper({ subjectId, easyCount: easy, mediumCount: medium, hardCount: hard }),
    onSuccess: setPaper,
    onError: (err: any) => Alert.alert('Could not make a paper', err?.response?.data?.message || 'Please try again.'),
  });

  const share = async (withAnswers: boolean) => {
    if (!paper || !subject) return;
    try {
      await Share.share({ message: formatPaper(subject.name, paper, withAnswers) });
    } catch {
      Alert.alert("Couldn't share", 'Sharing is not available right now.');
    }
  };

  if (paper && subject) {
    const short = Object.entries(paper.shortfall);
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        <View style={[styles.paperHead, { backgroundColor: tint.solid }]}>
          <Text style={styles.paperTitle}>{subject.name}</Text>
          <Text style={styles.paperSub}>{paper.totalQuestions} questions · {paper.totalMarks} marks</Text>
        </View>
        {short.length ? (
          <Text style={styles.warn}>The bank has fewer than you asked for: {short.map(([k, n]) => `${n} more ${levelLabel(k).toLowerCase()}`).join(', ')}. Add questions to fill the gap.</Text>
        ) : null}
        {paper.questions.map((q, i) => (
          <View key={q.id} style={styles.card}>
            <View style={styles.cardTop}>
              <Text style={styles.qNum}>Q{i + 1}</Text>
              <Text style={styles.cardMeta}>{levelLabel(q.difficulty)} · {q.marks} mark{q.marks === 1 ? '' : 's'}</Text>
            </View>
            <Text style={styles.qText}>{q.questionText}</Text>
            {(q.options ?? []).map((o, j) => <Text key={o} style={styles.option}>{String.fromCharCode(65 + j)}. {o}</Text>)}
          </View>
        ))}
        <Button label="Share the paper" icon="share" onPress={() => share(false)} color={tint.solid} />
        <Button label="Share with answers (for you)" variant="secondary" icon="vpn-key" onPress={() => share(true)} style={styles.gapTop} />
        <Button label="Draw a different paper" variant="secondary" icon="shuffle" onPress={() => gen.mutate()} loading={gen.isPending} style={styles.gapTop} />
        <Text style={styles.cancel} onPress={() => setPaper(null)} accessibilityRole="button">Change the settings</Text>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.label}>Subject</Text>
      <View style={styles.chips}>
        {subjects.map((s) => (
          <Chip key={s.id} label={subjectLabel(s)} selected={subjectId === s.id} onPress={() => setSubjectId(s.id)} style={styles.chip} />
        ))}
      </View>
      <Text style={styles.label}>How many questions?</Text>
      <View style={styles.stepBox}>
        <Stepper label="Easy" value={easy} onChange={setEasy} tone={colors.success} />
        <Stepper label="Medium" value={medium} onChange={setMedium} tone={colors.warning} />
        <Stepper label="Hard" value={hard} onChange={setHard} tone={colors.danger} />
      </View>
      <Text style={styles.hint}>Questions are picked at random from your bank, so each paper is different.</Text>
      <Button label="Make a paper" icon="auto-awesome" onPress={() => gen.mutate()} loading={gen.isPending} disabled={!subjectId || easy + medium + hard === 0} color={tint.solid} />
    </ScrollView>
  );
}

/** My question bank, and a random question-paper maker. Teachers and HODs (for subjects they teach). */
export function QuestionBankScreen() {
  const [tab, setTab] = useState<Tab>('bank');
  const [adding, setAdding] = useState(false);
  const subjects = useQuery({ queryKey: [...queryKeys.questionBank, 'subjects'], queryFn: fetchMySubjects, staleTime: 10 * 60_000 });

  if (subjects.isLoading) return <LoadingView />;
  if (subjects.isError) return <ErrorView onRetry={subjects.refetch} />;
  if (!subjects.data?.length) return <EmptyView icon="quiz" title="No subjects yet" message="The question bank works from the subjects you are assigned to teach." />;
  if (adding) return <QuestionForm subjects={subjects.data} onDone={() => setAdding(false)} />;

  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        {(['bank', 'paper'] as Tab[]).map((t) => {
          const on = tab === t;
          return (
            <TouchableOpacity key={t} onPress={() => setTab(t)} style={[styles.tab, on && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
              <Text style={[styles.tabText, on && { color: tint.solid }]}>{t === 'bank' ? 'Questions' : 'Make a paper'}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {tab === 'bank' ? <BankTab subjects={subjects.data} onAdd={() => setAdding(true)} /> : <PaperTab subjects={subjects.data} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  form: { padding: spacing.md, paddingBottom: spacing.xl },
  gapTop: { marginTop: spacing.sm },
  spin: { marginVertical: spacing.md },
  tabs: { flexDirection: 'row', margin: spacing.md, marginBottom: 0, backgroundColor: colors.surfaceMuted, borderRadius: radius.lg, padding: 4 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radius.md },
  tabOn: { backgroundColor: colors.surface, ...shadow(1) },
  tabText: { ...typography.body, fontWeight: '700', color: colors.textSecondary },
  label: { ...typography.caption, fontWeight: '700', color: colors.textSecondary, marginBottom: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.md },
  chip: { marginRight: spacing.sm, marginBottom: spacing.sm },
  filterRow: { paddingRight: spacing.md, marginBottom: spacing.xs },
  addBtn: { marginBottom: spacing.md },
  search: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  searchInput: { flex: 1, ...typography.body, color: colors.textPrimary, paddingVertical: spacing.sm, marginLeft: spacing.xs },
  count: { ...typography.caption, fontWeight: '700', color: colors.textSecondary, marginVertical: spacing.sm },
  optionsBox: { marginBottom: spacing.md },
  optionRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs + 2 },
  optionInput: { flex: 1, ...typography.body, color: colors.textPrimary, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, marginLeft: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardMeta: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs },
  qNum: { ...typography.body, fontWeight: '800', color: tint.solid },
  qText: { ...typography.body, fontWeight: '600', color: colors.textPrimary, marginTop: spacing.sm },
  option: { ...typography.body, color: colors.textPrimary, marginTop: 3, paddingLeft: spacing.sm },
  optionRight: { color: colors.success, fontWeight: '800' },
  reveal: { ...typography.caption, color: tint.solid, fontWeight: '700', marginTop: spacing.sm },
  answer: { backgroundColor: colors.successLight, borderRadius: radius.md, padding: spacing.sm + 2, marginTop: spacing.sm },
  answerLabel: { ...typography.overline, color: colors.success },
  answerText: { ...typography.body, fontWeight: '700', color: colors.textPrimary, marginTop: 1 },
  explain: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs },
  stepBox: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
  stepLabel: { ...typography.body, fontWeight: '800' },
  stepper: { flexDirection: 'row', alignItems: 'center' },
  stepBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceMuted },
  stepValue: { ...typography.h3, minWidth: 44, textAlign: 'center', color: colors.textPrimary },
  hint: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.md },
  paperHead: { borderRadius: radius.xl, padding: spacing.lg, marginBottom: spacing.md, alignItems: 'center', ...shadow(2) },
  paperTitle: { ...typography.h2, color: '#fff' },
  paperSub: { ...typography.caption, color: 'rgba(255,255,255,0.9)', marginTop: 2 },
  warn: { ...typography.caption, fontWeight: '700', color: colors.warning, backgroundColor: colors.warningLight, borderRadius: radius.md, padding: spacing.sm + 2, marginBottom: spacing.sm },
  cancel: { ...typography.body, color: colors.textSecondary, textAlign: 'center', padding: spacing.md },
});
