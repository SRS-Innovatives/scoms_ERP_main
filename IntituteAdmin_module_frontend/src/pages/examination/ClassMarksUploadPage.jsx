import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNotification } from '../../context/NotificationContext';
import { useAcademic } from '../../context/InstitutionContext';
import { Download, Upload, Save, Loader2, AlertTriangle, CheckCircle, Lock, FileSpreadsheet, X } from 'lucide-react';
import examService from '../../services/examService';

/**
 * Examination → Class Marks Upload.
 * One Excel sheet for a whole class: a row per student, a column per subject of the exam.
 * Download the template → fill → upload → preview every change → Save.
 * (One subject at a time stays on Marks Entry.)
 */
const field = 'w-full p-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200 disabled:opacity-50';

const Stat = ({ label, value, tone = 'slate' }) => {
  const tones = {
    slate: 'bg-slate-50 dark:bg-slate-800/60 text-slate-900 dark:text-white',
    indigo: 'bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300',
    rose: 'bg-danger-50 dark:bg-danger-950/40 text-danger-700 dark:text-danger-300',
    emerald: 'bg-success-50 dark:bg-success-950/40 text-success-700 dark:text-success-300',
  };
  return (
    <div className={`p-3 rounded-xl text-center ${tones[tone]}`}>
      <p className="text-lg font-bold">{value}</p>
      <p className="text-[10px] uppercase tracking-wide opacity-80">{label}</p>
    </div>
  );
};

export const ClassMarksUploadPage = () => {
  const academic = useAcademic();
  const { notifySuccess, notifyError } = useNotification();
  const [exams, setExams] = useState([]);
  const [examId, setExamId] = useState('');
  const [classes, setClasses] = useState([]);
  const [courseId, setCourseId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [loadingClasses, setLoadingClasses] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(null);
  const [fileName, setFileName] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [lastSaved, setLastSaved] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    examService.getExams()
      .then((res) => { const list = res.data || []; setExams(list); if (list[0]) setExamId(list[0].id); })
      .catch((err) => notifyError(`Failed to load exams: ${err.message}`));
  }, [notifyError]);

  useEffect(() => {
    setClasses([]); setCourseId(''); setSectionId(''); setPreview(null); setLastSaved(null);
    if (!examId) return;
    setLoadingClasses(true);
    examService.getClassMarksOptions(examId)
      .then((res) => { const list = res.data || []; setClasses(list); if (list.length === 1) setCourseId(list[0].courseId); })
      .catch((err) => notifyError(`Failed to load classes: ${err.message}`))
      .finally(() => setLoadingClasses(false));
  }, [examId, notifyError]);

  useEffect(() => { setPreview(null); setLastSaved(null); }, [courseId, sectionId]);

  const cls = classes.find((c) => c.courseId === courseId);

  const downloadTemplate = async () => {
    setDownloading(true);
    try {
      const res = await examService.downloadClassMarksTemplate(examId, courseId, sectionId);
      const exam = exams.find((e) => e.id === examId);
      const sec = cls?.sections.find((s) => s.id === sectionId);
      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Class_Marks_${exam?.name || 'exam'}_${cls?.name || ''}${sec ? `_${sec.name}` : ''}.xlsx`.replace(/[^\w.-]+/g, '_');
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      notifyError(`Template download failed: ${err.message}`);
    } finally {
      setDownloading(false);
    }
  };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setReading(true);
    setPreview(null);
    setLastSaved(null);
    try {
      const res = await examService.previewClassMarks(examId, file, courseId, sectionId);
      setPreview(res.data);
      setFileName(file.name);
      setOnlyChanged(true);
    } catch (err) {
      notifyError(`Couldn't read the file: ${err.message}`);
    } finally {
      setReading(false);
    }
  };

  const save = async () => {
    if (!preview?.entries?.length) return;
    setSaving(true);
    try {
      const res = await examService.saveClassMarks(examId, { courseId, sectionId: sectionId || undefined, entries: preview.entries });
      setLastSaved({ ...res.data, file: fileName });
      setPreview(null);
      notifySuccess(`${res.data.saved} mark(s) saved`);
    } catch (err) {
      notifyError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const shownSubjects = useMemo(() => (preview?.subjects || []).filter((s) => s.inSheet), [preview]);
  const shownRows = useMemo(() => {
    const rows = preview?.rows || [];
    return onlyChanged ? rows.filter((r) => Object.values(r.cells).some((c) => c.changed)) : rows;
  }, [preview, onlyChanged]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Class Marks Upload (Excel)</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Every subject of an exam for a whole {academic.label('course').toLowerCase()} in one Excel sheet — download, fill, upload, check, save.
          For one subject at a time use Marks Entry.
        </p>
      </div>

      {/* 1. what */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <p className="text-xs font-bold text-slate-700 dark:text-slate-300">1. Choose the exam and {academic.label('course').toLowerCase()}</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <label className="font-semibold text-slate-600 dark:text-slate-400">Exam
            <select value={examId} onChange={(e) => setExamId(e.target.value)} className={`${field} mt-1`}>
              {exams.length === 0 && <option value="">No exams yet</option>}
              {exams.map((ex) => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
            </select>
          </label>
          <label className="font-semibold text-slate-600 dark:text-slate-400">{academic.label('course')}
            <select value={courseId} onChange={(e) => { setCourseId(e.target.value); setSectionId(''); }} disabled={loadingClasses || !classes.length} className={`${field} mt-1`}>
              <option value="">{loadingClasses ? 'Loading…' : classes.length ? `Select ${academic.label('course').toLowerCase()}` : 'No subjects scheduled for this exam'}</option>
              {classes.map((c) => <option key={c.courseId} value={c.courseId}>{c.name} ({c.subjects.length} subjects)</option>)}
            </select>
          </label>
          <label className="font-semibold text-slate-600 dark:text-slate-400">{academic.label('section')} (optional)
            <select value={sectionId} onChange={(e) => setSectionId(e.target.value)} disabled={!cls} className={`${field} mt-1`}>
              <option value="">All {academic.label('section').toLowerCase()}s</option>
              {(cls?.sections || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        </div>
        {cls && <p className="text-[11px] text-slate-500">Subjects in the sheet: {cls.subjects.join(', ')}</p>}
      </div>

      {/* 2. download / upload */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <p className="text-xs font-bold text-slate-700 dark:text-slate-300">2. Download the sheet, fill the marks, upload it</p>
        <div className="flex flex-wrap gap-2">
          <button onClick={downloadTemplate} disabled={!courseId || downloading} className="flex items-center gap-1.5 px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-xs font-bold disabled:opacity-40">
            <Download className="w-4 h-4" /> {downloading ? 'Preparing…' : 'Download Excel template'}
          </button>
          <input ref={fileRef} type="file" accept=".xlsx,.csv" onChange={onFile} className="hidden" />
          <button onClick={() => fileRef.current?.click()} disabled={!courseId || reading} className="flex items-center gap-1.5 px-4 py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold disabled:opacity-40">
            <Upload className="w-4 h-4" /> {reading ? 'Reading…' : 'Upload filled Excel'}
          </button>
        </div>
        <p className="text-[11px] text-slate-500">
          The sheet lists the students with any marks already saved. Type marks under each subject (the maximum is in the header), <b>AB</b> for absent.
          Grey "—" cells are electives the student doesn't take. Blank cells are ignored. Remarks entered on Marks Entry are kept.
        </p>
      </div>

      {lastSaved && (
        <div className="p-4 rounded-2xl bg-success-50 dark:bg-success-950/30 border border-success-200 dark:border-success-900/50 text-xs text-success-800 dark:text-success-300">
          <p className="font-bold flex items-center gap-1.5"><CheckCircle className="w-4 h-4" /> {lastSaved.saved} mark(s) saved from {lastSaved.file}</p>
          <p className="mt-1">{Object.entries(lastSaved.perSubject).map(([n, c]) => `${n}: ${c}`).join(' • ')}</p>
          <p className="mt-1 opacity-80">Submit / publish each subject as usual from Marks Entry and Result Publish.</p>
        </div>
      )}

      {/* 3. preview */}
      {reading && <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 animate-spin text-brand-600" /></div>}
      {preview && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4 text-brand-600" /> 3. Check {fileName} — nothing is saved yet
            </p>
            <div className="flex gap-2">
              <button onClick={() => setPreview(null)} className="flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800"><X className="w-3.5 h-3.5" /> Discard</button>
              <button onClick={save} disabled={saving || !preview.entries.length} className="flex items-center gap-1.5 px-5 py-2 bg-success-600 hover:bg-success-700 text-white rounded-xl text-xs font-bold disabled:opacity-40">
                <Save className="w-4 h-4" /> {saving ? 'Saving…' : `Save ${preview.entries.length} mark(s)`}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="Marks to save" value={preview.entries.length} tone="indigo" />
            <Stat label="Same as saved" value={preview.unchanged} />
            <Stat label="Students in sheet" value={`${preview.rows.length} / ${preview.students}`} />
            <Stat label="Problems" value={preview.errors.length} tone={preview.errors.length ? 'rose' : 'emerald'} />
          </div>
          {preview.errors.length > 0 && (
            <p className="text-[11px] text-slate-500">Rows / cells with problems are left out — you can save the rest now and upload a corrected sheet later, or fix the file and upload it again.</p>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 dark:bg-slate-800 text-[11px] uppercase text-slate-600 dark:text-slate-400">
                <tr><th className="p-2.5">Subject</th><th className="p-2.5">Max</th><th className="p-2.5">Filled</th><th className="p-2.5">Absent</th><th className="p-2.5">To save</th><th className="p-2.5">Status</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {preview.subjects.map((s) => (
                  <tr key={s.scheduleId}>
                    <td className="p-2.5 font-semibold">{s.name}</td>
                    <td className="p-2.5">{s.maxMarks}</td>
                    <td className="p-2.5">{s.inSheet ? s.filled : '—'}</td>
                    <td className="p-2.5">{s.inSheet ? s.absent : '—'}</td>
                    <td className="p-2.5 font-bold text-brand-600">{s.inSheet ? s.changed : '—'}</td>
                    <td className="p-2.5">
                      {s.locked ? <span className="inline-flex items-center gap-1 text-warning-600 font-semibold"><Lock className="w-3 h-3" /> {s.lockReason}</span>
                        : !s.inSheet ? <span className="text-slate-400">not in the sheet</span>
                          : <span className="text-success-600 font-semibold">open</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {preview.errors.length > 0 && (
            <div className="p-3 bg-danger-50 dark:bg-danger-950/20 border border-danger-200 dark:border-danger-900/40 rounded-xl text-xs text-danger-700 dark:text-danger-400">
              <p className="font-bold flex items-center gap-1.5 mb-1"><AlertTriangle className="w-3.5 h-3.5" /> {preview.errors.length} problem(s) — not saved:</p>
              <ul className="list-disc list-inside space-y-0.5 max-h-48 overflow-y-auto">
                {preview.errors.map((e, i) => <li key={i}>Row {e.rowNumber} — {e.who}{e.subject ? `, ${e.subject}` : ''}: {e.reason}</li>)}
              </ul>
            </div>
          )}

          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-300">Marks in the sheet</p>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
              <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} /> Only students with changes
            </label>
          </div>
          <div className="overflow-x-auto max-h-[28rem] overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="p-2.5">Roll</th>
                  <th className="p-2.5">Student</th>
                  <th className="p-2.5">{academic.label('section')}</th>
                  {shownSubjects.map((s) => <th key={s.scheduleId} className="p-2.5 text-center whitespace-nowrap">{s.name} <span className="font-normal">/{s.maxMarks}</span></th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {shownRows.length === 0 ? (
                  <tr><td colSpan={3 + shownSubjects.length} className="p-6 text-center text-slate-500">{onlyChanged ? 'No changes — everything in the sheet matches what is saved.' : 'No students in the sheet.'}</td></tr>
                ) : shownRows.map((r) => (
                  <tr key={r.studentId}>
                    <td className="p-2.5 font-mono font-bold text-brand-600">{r.rollNumber || '—'}</td>
                    <td className="p-2.5 font-semibold">{r.name}<span className="block font-mono text-[10px] text-slate-400">{r.admissionNumber}</span></td>
                    <td className="p-2.5 text-slate-500">{r.section || '—'}</td>
                    {shownSubjects.map((s) => {
                      const c = r.cells[s.scheduleId];
                      if (!c) return <td key={s.scheduleId} className="p-2.5 text-center text-slate-300">·</td>;
                      const v = c.isAbsent ? 'AB' : c.marks;
                      return (
                        <td key={s.scheduleId} className={`p-2.5 text-center ${c.changed ? 'bg-warning-50 dark:bg-warning-950/30 font-bold text-warning-800 dark:text-warning-300' : 'text-slate-500'}`} title={c.changed ? `was ${c.before ?? 'empty'}` : 'same as saved'}>
                          {v}
                          {c.changed && c.before !== null && <span className="block text-[9px] font-normal opacity-70">was {c.before}</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[10px] text-slate-400">Highlighted = new or changed. "·" = blank in the sheet (left as it is).</p>
        </div>
      )}
    </div>
  );
};

export default ClassMarksUploadPage;
