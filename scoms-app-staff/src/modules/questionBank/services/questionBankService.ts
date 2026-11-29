import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

export type QuestionType = 'MCQ' | 'MULTIPLE_CORRECT' | 'TRUE_FALSE' | 'FILL_BLANK' | 'SHORT_ANSWER' | 'LONG_ANSWER';
export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';

export const DIFFICULTIES: { value: Difficulty; label: string }[] = [
  { value: 'EASY', label: 'Easy' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'HARD', label: 'Hard' },
];
/** The types the app can create (the website has the rest). */
export const APP_QUESTION_TYPES: { value: QuestionType; label: string }[] = [
  { value: 'MCQ', label: 'Multiple choice' },
  { value: 'TRUE_FALSE', label: 'True / False' },
  { value: 'SHORT_ANSWER', label: 'Short answer' },
];
export const typeLabel = (t: string): string =>
  ({ MCQ: 'Multiple choice', MULTIPLE_CORRECT: 'Multiple correct', TRUE_FALSE: 'True / False', FILL_BLANK: 'Fill in the blank', SHORT_ANSWER: 'Short answer', LONG_ANSWER: 'Long answer' } as Record<string, string>)[t] ?? t;

/** GET /questions/my-subjects — only the subjects I am assigned to teach. */
export interface MySubject {
  id: string;
  name: string;
  code: string | null;
  course: { name: string | null } | null;
}

export async function fetchMySubjects(): Promise<MySubject[]> {
  const { data } = await apiClient.get<ApiEnvelope<MySubject[]>>('/questions/my-subjects');
  return data.data ?? [];
}

export interface Question {
  id: string;
  subjectId: string;
  chapter: string | null;
  topic: string | null;
  type: QuestionType | string;
  difficulty: Difficulty | string;
  questionText: string;
  explanation: string | null;
  marks: number;
  options: string[] | null;
  correctAnswer: string;
  createdAt?: string;
  subject?: { name: string; code: string | null } | null;
}

export const QUESTION_PAGE_SIZE = 30;

export interface QuestionPage {
  items: Question[];
  page: number;
  totalPages: number;
  total: number;
}

export interface QuestionFilter {
  subjectId?: string;
  difficulty?: Difficulty;
  q?: string;
}

/** One page of the bank, filtered on the server — never the whole bank at once. */
export async function fetchQuestionPage(page: number, filter: QuestionFilter): Promise<QuestionPage> {
  const { data } = await apiClient.get<ApiEnvelope<Question[]>>('/questions', {
    params: { page, limit: QUESTION_PAGE_SIZE, ...(filter.subjectId && { subjectId: filter.subjectId }), ...(filter.difficulty && { difficulty: filter.difficulty }), ...(filter.q && { q: filter.q }) },
  });
  return { items: data.data ?? [], page, totalPages: data.meta?.totalPages ?? 1, total: data.meta?.total ?? (data.data ?? []).length };
}

export interface NewQuestion {
  subjectId: string;
  type: QuestionType;
  difficulty: Difficulty;
  marks: number;
  questionText: string;
  options?: string[];
  correctAnswer: string;
  chapter?: string;
  explanation?: string;
}

export async function createQuestion(input: NewQuestion): Promise<Question> {
  const { data } = await apiClient.post<ApiEnvelope<Question>>('/questions', input);
  return data.data;
}

export interface GeneratedPaper {
  totalQuestions: number;
  totalMarks: number;
  questions: Question[];
  /** how many questions the bank could not supply, per level — e.g. { HARD: 2 } */
  shortfall: Partial<Record<Difficulty, number>>;
}

export async function generatePaper(input: { subjectId: string; easyCount: number; mediumCount: number; hardCount: number }): Promise<GeneratedPaper> {
  const { data } = await apiClient.post<ApiEnvelope<GeneratedPaper>>('/questions/generate-paper', input);
  return data.data;
}

/** The paper as plain text to share (WhatsApp, e-mail, a printing shop). Answers only when asked for. */
export function formatPaper(subject: string, paper: Pick<GeneratedPaper, 'questions' | 'totalMarks'>, withAnswers: boolean): string {
  const lines: string[] = [`${subject} — Question Paper`, `Total marks: ${paper.totalMarks}`, ''];
  paper.questions.forEach((q, i) => {
    lines.push(`${i + 1}. ${q.questionText}  [${q.marks} mark${q.marks === 1 ? '' : 's'}]`);
    (q.options ?? []).forEach((o, j) => lines.push(`   ${String.fromCharCode(65 + j)}. ${o}`));
    if (withAnswers) lines.push(`   Answer: ${q.correctAnswer}`);
    lines.push('');
  });
  return lines.join('\n').trimEnd();
}
