import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Award, BookOpen, GraduationCap, Loader2, Printer, School, Trophy, UserX, Users } from 'lucide-react';
import DataTable from '../../components/common/DataTable';
import ErrorState from '../../components/common/ErrorState';
import FormSection from '../../components/common/FormSection';
import SummaryCard from '../../components/common/SummaryCard';
import { useNotification } from '../../context/NotificationContext';
import examService from '../../services/examService';

/**
 * Reports → Exam Result Report: one exam's pass %, class-wise results with toppers, subject-wise results (weakest
 * first), grade spread and failed students. Same pass rule as the Complete Marks Report: a subject is failed below
 * its own pass mark; an absence is not a fail. All entered marks count — the page says when some are unpublished.
 */

const percent = (v) => (v == null ? '—' : `${v}%`);

const Pill = ({ tone, children }) => {
  const tones = {
    danger: 'bg-danger-100 text-danger-800 dark:bg-danger-950/60 dark:text-danger-300',
    warning: 'bg-warning-100 text-warning-800 dark:bg-warning-950/60 dark:text-warning-300',
    success: 'bg-success-100 text-success-800 dark:bg-success-950/60 dark:text-success-300',
  };
  return <span className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${tones[tone]}`}>{children}</span>;
};

const passTone = (p) => (p == null ? 'warning' : p >= 75 ? 'success' : p >= 50 ? 'warning' : 'danger');

export const ExamResultReportPage = () => {
  const { notifyError } = useNotification();
  const [exams, setExams] = useState(null);
  const [examId, setExamId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [classes, setClasses] = useState([]);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const loadExams = useCallback(() => {
    examService.getExams()
      .then((r) => {
        const list = r.data || [];
        setExams(list);
        if (list.length) { setExamId(list[0].id); setLoading(true); }
      })
      .catch((err) => { notifyError(`Could not load exams: ${err.message}`); setError(true); });
  }, [notifyError]);

  useEffect(() => { loadExams(); }, [loadExams]);

  useEffect(() => {
    if (!examId) return;
    examService.getResultReport(examId, sectionId)
      .then((r) => {
        setReport(r.data);
        if (r.data.classes) setClasses(r.data.classes);
        setError(false);
      })
      .catch((err) => { notifyError(`Could not load the result report: ${err.message}`); setError(true); })
      .finally(() => setLoading(false));
  }, [examId, sectionId, notifyError]);

  const pickExam = (id) => { setLoading(true); setSectionId(''); setClasses([]); setExamId(id); };
  const pickClass = (id) => { setLoading(true); setSectionId(id); };

  if (error && !report && !exams) return <ErrorState onRetry={() => { setError(false); loadExams(); }} />;
  if (!exams) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;

  const inputCls = 'p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold';

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Exam Result Report</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Pass %, class-wise and subject-wise results, grade spread and failed students. A subject is failed below its own pass mark; an absence is not a fail.</p>
      </div>
      {report && (
        <button type="button" onClick={() => window.print()} className="no-print inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">
          <Printer className="w-4 h-4" /> Print
        </button>
      )}
    </div>
  );

  if (!exams.length) {
    return (
      <div className="space-y-6">
        {header}
        <div className="py-16 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
          <GraduationCap className="w-10 h-10 mx-auto mb-3 text-slate-300" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">No exams yet</p>
          <p className="text-xs text-slate-500 mt-1">Create an exam in Examination → Exam Setup and enter marks; the results appear here.</p>
        </div>
      </div>
    );
  }

  const s = report?.summary;
  const draft = report && report.published.subjects > 0 && report.published.published < report.published.subjects;

  const sectionColumns = [
    { header: 'Class', key: 'className', render: (v) => <span className="font-bold text-slate-900 dark:text-white">{v}</span> },
    { header: 'Appeared', key: 'appeared' },
    { header: 'Passed', key: 'passed' },
    { header: 'Failed', key: 'failed', render: (v) => (v ? <span className="font-bold text-danger-600">{v}</span> : 0) },
    { header: 'Absent', key: 'absent' },
    { header: 'Pass %', key: 'passPercent', render: (v) => <Pill tone={passTone(v)}>{percent(v)}</Pill>, exportValue: (r) => r.passPercent ?? '' },
    { header: 'Average %', key: 'averagePercent', render: (v) => percent(v), exportValue: (r) => r.averagePercent ?? '' },
    {
      header: 'Top 3',
      key: 'top',
      sortable: false,
      render: (v) => (v.length ? v.map((t, i) => <span key={i} className="block text-[11px]">{i + 1}. {t.name} — {t.percentage}%</span>) : '—'),
      exportValue: (r) => r.top.map((t, i) => `${i + 1}. ${t.name} (${t.percentage}%)`).join('; '),
    },
  ];

  const subjectColumns = [
    { header: 'Subject', key: 'subject', render: (v, r) => <span className="font-bold text-slate-900 dark:text-white">{v}{r.code ? <span className="ml-1 text-[11px] font-normal text-slate-400">{r.code}</span> : null}</span>, exportValue: (r) => (r.code ? `${r.subject} (${r.code})` : r.subject) },
    { header: 'Appeared', key: 'appeared' },
    { header: 'Passed', key: 'passed' },
    { header: 'Failed', key: 'failed', render: (v) => (v ? <span className="font-bold text-danger-600">{v}</span> : 0) },
    { header: 'Absent', key: 'absent' },
    { header: 'Pass %', key: 'passPercent', render: (v) => <Pill tone={passTone(v)}>{percent(v)}</Pill>, exportValue: (r) => r.passPercent ?? '' },
    { header: 'Average %', key: 'averagePercent', render: (v) => percent(v), exportValue: (r) => r.averagePercent ?? '' },
    { header: 'Highest %', key: 'highestPercent', render: (v) => percent(v), exportValue: (r) => r.highestPercent ?? '' },
    { header: 'Lowest %', key: 'lowestPercent', render: (v) => percent(v), exportValue: (r) => r.lowestPercent ?? '' },
  ];

  const failedColumns = [
    { header: 'Student', key: 'name', render: (v, r) => <span><span className="font-bold">{v}</span><span className="block text-[11px] text-slate-400">{r.admissionNumber}{r.rollNumber ? ` · Roll ${r.rollNumber}` : ''}</span></span>, exportValue: (r) => `${r.name} (${r.admissionNumber}${r.rollNumber ? `, roll ${r.rollNumber}` : ''})` },
    { header: 'Class', key: 'className' },
    { header: 'Overall %', key: 'percentage', render: (v) => percent(v), exportValue: (r) => r.percentage },
    {
      header: 'Failed in',
      key: 'subjects',
      sortable: false,
      render: (v) => v.map((f, i) => <span key={i} className="inline-block mr-1 mb-1"><Pill tone="danger">{f.subject} {f.marks}/{f.maxMarks}</Pill></span>),
      exportValue: (r) => r.subjects.map((f) => `${f.subject} ${f.marks}/${f.maxMarks} (pass ${f.passMarks})`).join('; '),
    },
  ];

  const maxGrade = report ? Math.max(1, ...report.grades.map((g) => g.students)) : 1;

  return (
    <div className="space-y-6">
      {header}

      <div className="no-print flex flex-wrap items-end gap-3 text-xs">
        <label className="flex flex-col gap-1 font-semibold">Exam
          <select value={examId} onChange={(e) => pickExam(e.target.value)} className={inputCls}>
            {exams.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">Class
          <select value={sectionId} onChange={(e) => pickClass(e.target.value)} className={inputCls} disabled={!classes.length}>
            <option value="">All classes</option>
            {classes.map((c) => <option key={c.sectionId} value={c.sectionId}>{c.className}</option>)}
          </select>
        </label>
        {loading && <Loader2 className="w-4 h-4 mb-2 animate-spin text-brand-600" />}
      </div>

      {!report ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>
      ) : !s.students ? (
        <div className="py-16 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
          <BookOpen className="w-10 h-10 mx-auto mb-3 text-slate-300" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">No marks entered for {report.exam.name} yet</p>
          <p className="text-xs text-slate-500 mt-1">Results appear here once teachers enter marks (Examination → Marks Entry).</p>
        </div>
      ) : (
        <>
          {draft && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-warning-50 dark:bg-warning-950/40 border border-warning-200 dark:border-warning-900 text-xs text-warning-800 dark:text-warning-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span><b>Draft:</b> {report.published.published} of {report.published.subjects} subjects are published. These figures include marks not yet published to students.</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <SummaryCard title="Appeared" value={s.appeared} subtitle={`${s.students} students · ${s.absent} absent in every subject`} icon={Users} color="indigo" />
            <SummaryCard title="Pass %" value={percent(s.passPercent)} subtitle={`${s.passed} passed · ${s.failed} failed`} icon={Award} color={s.passPercent != null && s.passPercent < 50 ? 'rose' : 'emerald'} />
            <SummaryCard title="Average %" value={percent(s.averagePercent)} subtitle="Of students who appeared" icon={School} color="sky" />
            <SummaryCard title="Highest %" value={percent(s.highestPercent)} subtitle={report.exam.name} icon={Trophy} color="amber" />
          </div>

          <FormSection title="Class-wise" subtitle="Results and the top 3 in each class" icon={School}>
            <DataTable columns={sectionColumns} data={report.sections} keyField="className" exportName={`${report.exam.name} - Class-wise`} />
          </FormSection>

          <FormSection title="Subject-wise" subtitle="Weakest subjects (lowest pass %) first" icon={BookOpen}>
            <DataTable columns={subjectColumns} data={report.subjects} keyField="subjectId" exportName={`${report.exam.name} - Subject-wise`} />
          </FormSection>

          <FormSection title="Grade spread" subtitle="Overall % of each student who appeared, by your Grade Setup" icon={Award}>
            <div className="space-y-2">
              {report.grades.map((g) => (
                <div key={g.grade} className="flex items-center gap-3 text-xs">
                  <span className="w-10 font-black text-slate-800 dark:text-slate-100">{g.grade}</span>
                  <span className="w-24 text-slate-400">{g.from}–{g.to}%</span>
                  <div className="flex-1 h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden" aria-hidden="true">
                    <div className="h-full rounded-full bg-brand-500" style={{ width: `${(g.students / maxGrade) * 100}%` }} />
                  </div>
                  <span className="w-16 text-right font-bold">{g.students}</span>
                </div>
              ))}
            </div>
          </FormSection>

          <FormSection title="Failed students" subtitle="With the subjects to re-test" icon={UserX}>
            {report.failed.length
              ? <DataTable columns={failedColumns} data={report.failed} keyField="studentId" exportName={`${report.exam.name} - Failed students`} />
              : <p className="text-xs text-slate-500">No student failed a subject.</p>}
          </FormSection>
        </>
      )}
    </div>
  );
};

export default ExamResultReportPage;
