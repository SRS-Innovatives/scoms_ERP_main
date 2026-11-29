import React, { useState, useEffect, useCallback, useRef } from 'react';
import EmptyState from '../../components/common/EmptyState';
import ErrorState from '../../components/common/ErrorState';
import { useNotification } from '../../context/NotificationContext';
import { Save, Loader2, Lock, Unlock, Upload, X, AlertTriangle, Download } from 'lucide-react';
import examService from '../../services/examService';
import { useAcademic } from '../../context/InstitutionContext';

/** Admin-only: a published result is locked in saveMarks on the backend — this prompts
 * for a reason and calls unlock, exactly mirroring the backend's own requirement. */
const UnlockModal = ({ isOpen, onClose, onConfirm, submitting }) => {
  const [reason, setReason] = useState('');
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Unlock for Correction</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">This result is currently published and visible to students. Unlocking hides it again until you re-publish — the reason is recorded on the audit trail.</p>
        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 text-xs">Reason</label>
        <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Entered wrong marks for one student, correcting it"
          className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white font-medium" />
        <div className="flex items-center justify-end gap-2 mt-4">
          <button onClick={onClose} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg font-semibold text-xs">Cancel</button>
          <button onClick={() => reason.trim() && onConfirm(reason.trim())} disabled={submitting || !reason.trim()} className="px-4 py-2 bg-warning-600 hover:bg-warning-700 text-white rounded-lg font-semibold text-xs disabled:opacity-50">
            {submitting ? 'Unlocking...' : 'Unlock'}
          </button>
        </div>
      </div>
    </div>
  );
};

export const MarksEntryPage = () => {
  const academic = useAcademic();
  const { notifySuccess, notifyError } = useNotification();
  const [exams, setExams] = useState([]);
  const [examId, setExamId] = useState('');
  const [schedules, setSchedules] = useState([]);
  const [scheduleId, setScheduleId] = useState('');
  const [roster, setRoster] = useState([]);
  const [schedule, setSchedule] = useState(null);
  const [marksMap, setMarksMap] = useState({});
  const [absentMap, setAbsentMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [importErrors, setImportErrors] = useState([]);
  const [remarksMap, setRemarksMap] = useState({});
  const [imported, setImported] = useState({}); // studentId → filled from the uploaded file (not saved yet)
  const [importSummary, setImportSummary] = useState(null);
  const [importing, setImporting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const fileInputRef = useRef(null);

  const fetchExams = useCallback(() => {
    setLoading(true);
    setError(false);
    examService.getExams()
      .then((res) => {
        setExams(res.data || []);
        if ((res.data || []).length > 0) setExamId(res.data[0].id);
      })
      .catch((err) => { notifyError(`Failed to load exams: ${err.message}`); setError(true); })
      .finally(() => setLoading(false));
  }, [notifyError]);

  useEffect(() => { fetchExams(); }, [fetchExams]);

  useEffect(() => {
    if (!examId) return;
    examService.getSchedules(examId).then((res) => {
      setSchedules(res.data || []);
      setScheduleId((res.data || [])[0]?.id || '');
    }).catch((err) => notifyError(`Failed to load schedules: ${err.message}`));
  }, [examId, notifyError]);

  const loadRoster = useCallback(async () => {
    if (!scheduleId) { setRoster([]); setSchedule(null); return; }
    setLoading(true);
    setImportErrors([]);
    try {
      const res = await examService.getMarksRoster(scheduleId);
      setSchedule(res.data.schedule);
      setRoster(res.data.roster);
      const m = {}; const a = {}; const r = {};
      res.data.roster.forEach((s) => { m[s.id] = s.mark?.isAbsent ? '' : (s.mark?.marksObtained ?? ''); a[s.id] = !!s.mark?.isAbsent; r[s.id] = s.mark?.remarks || ''; });
      setMarksMap(m);
      setAbsentMap(a);
      setRemarksMap(r);
      setImported({});
      setImportSummary(null);
    } catch (error) {
      notifyError(`Failed to load roster: ${error.message}`);
    } finally {
      setLoading(false);
    }
  }, [scheduleId, notifyError]);

  useEffect(() => {
    loadRoster();
  }, [loadRoster]);

  const isLocked = !!schedule?.isPublished;

  const handleSave = async () => {
    setSaving(true);
    try {
      // remarks are sent back too — saving without them used to wipe every saved remark
      const marks = roster.map((s) => ({ studentId: s.id, marksObtained: marksMap[s.id], isAbsent: !!absentMap[s.id], remarks: (remarksMap[s.id] || '').trim() || null }));
      await examService.saveMarks(scheduleId, marks);
      notifySuccess('Marks saved successfully!');
      loadRoster();
    } catch (error) {
      notifyError(`Failed to save marks: ${error.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleUnlock = async (reason) => {
    setUnlocking(true);
    try {
      await examService.unlockSchedule(scheduleId, reason);
      notifySuccess('Unlocked for correction — remember to re-publish once you\'re done');
      setUnlockOpen(false);
      loadRoster();
    } catch (error) {
      notifyError(error.message);
    } finally {
      setUnlocking(false);
    }
  };

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      const res = await examService.importMarksCsv(scheduleId, file);
      const { matched, errors, skipped = 0 } = res.data;
      setMarksMap((prev) => {
        const next = { ...prev };
        matched.forEach((r) => { next[r.studentId] = r.isAbsent ? '' : r.marksObtained; });
        return next;
      });
      setAbsentMap((prev) => {
        const next = { ...prev };
        matched.forEach((r) => { next[r.studentId] = r.isAbsent; });
        return next;
      });
      setRemarksMap((prev) => {
        const next = { ...prev };
        matched.forEach((r) => { if (r.remarks !== undefined) next[r.studentId] = r.remarks; });
        return next;
      });
      setImported(Object.fromEntries(matched.map((r) => [r.studentId, true])));
      setImportErrors(errors);
      setImportSummary({ file: file.name, read: matched.length, absent: matched.filter((r) => r.isAbsent).length, skipped, errors: errors.length });
      notifySuccess(`${matched.length} student(s) filled from ${file.name} — check the highlighted rows, then click Save Marks.${errors.length ? ` ${errors.length} row(s) need fixing.` : ''}`);
    } catch (error) {
      notifyError(`Upload failed: ${error.message}`);
    } finally {
      setImporting(false);
    }
  };

  const handleTemplate = async () => {
    setDownloading(true);
    try {
      const res = await examService.downloadMarksTemplate(scheduleId);
      const url = URL.createObjectURL(res.blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Marks_${schedule?.subject?.name || 'subject'}.xlsx`.replace(/[^\w.-]+/g, '_');
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      notifyError(`Template download failed: ${error.message}`);
    } finally {
      setDownloading(false);
    }
  };

  const pendingImport = Object.keys(imported).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Marks Entry (Admin Oversight)</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Enter or correct marks for any subject — staff normally enter their own subject's marks</p>
        </div>
        <div className="flex items-center gap-3">
          <select value={examId} onChange={(e) => setExamId(e.target.value)} className="p-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200">
            {exams.map((ex) => <option key={ex.id} value={ex.id}>{ex.name}</option>)}
          </select>
          <select value={scheduleId} onChange={(e) => setScheduleId(e.target.value)} className="p-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200">
            {schedules.map((s) => <option key={s.id} value={s.id}>{s.subject?.name}</option>)}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>
      ) : error ? (
        <ErrorState onRetry={fetchExams} />
      ) : !scheduleId ? (
        <EmptyState title="No Exam Schedule Selected" message="Select an exam with at least one subject schedule." />
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {isLocked && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 bg-warning-50 dark:bg-warning-950/30 border-b border-warning-200 dark:border-warning-900/50 text-warning-800 dark:text-warning-300">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Lock className="w-4 h-4" /> Published — locked. Students can already see this result.
              </div>
              <button onClick={() => setUnlockOpen(true)} className="flex items-center gap-1 px-3 py-1.5 bg-warning-600 hover:bg-warning-700 text-white rounded-lg text-[11px] font-bold">
                <Unlock className="w-3.5 h-3.5" /> Unlock for Correction
              </button>
            </div>
          )}

          <div className="p-4 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between flex-wrap gap-3">
            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">{schedule?.subject?.name}</h3>
              <p className="text-xs text-slate-500">Max Marks: {schedule?.maxMarks} • Pass Marks: {schedule?.passMarks}</p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <input ref={fileInputRef} type="file" accept=".xlsx,.csv" onChange={handleImportFile} className="hidden" />
              <button
                onClick={handleTemplate}
                disabled={downloading || roster.length === 0}
                className="flex items-center gap-1.5 px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold disabled:opacity-40"
                title="Excel sheet with this class's students already listed — fill the Marks column and upload it back"
              >
                <Download className="w-4 h-4" /> {downloading ? 'Preparing…' : 'Download Excel template'}
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={isLocked || importing}
                className="flex items-center gap-1.5 px-4 py-2.5 bg-brand-50 dark:bg-brand-950/60 hover:bg-brand-100 dark:hover:bg-brand-900/60 text-brand-700 dark:text-brand-300 rounded-xl text-xs font-bold disabled:opacity-40"
                title="Upload the filled Excel (.xlsx) or CSV — the marks fill the grid below for you to check, nothing is saved until you click Save Marks"
              >
                <Upload className="w-4 h-4" /> {importing ? 'Reading…' : 'Upload Excel'}
              </button>
              <button onClick={handleSave} disabled={saving || isLocked} className="flex items-center gap-1.5 px-5 py-2.5 bg-success-600 hover:bg-success-700 text-white rounded-xl text-xs font-bold shadow-md disabled:opacity-50">
                <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Marks'}
              </button>
            </div>
          </div>

          {importSummary && pendingImport > 0 && (
            <div className="px-4 py-3 bg-brand-50 dark:bg-brand-950/30 border-b border-brand-200 dark:border-brand-900/50 text-xs text-brand-800 dark:text-brand-300 flex items-center justify-between gap-3 flex-wrap">
              <span>
                <b>{importSummary.file}</b>: {importSummary.read} student(s) filled{importSummary.absent ? ` (${importSummary.absent} absent)` : ''}
                {importSummary.skipped ? `, ${importSummary.skipped} left blank` : ''}{importSummary.errors ? `, ${importSummary.errors} need fixing (below)` : ''}.
                {' '}<b>Not saved yet</b> — check the highlighted rows, then click Save Marks.
              </span>
              <button onClick={loadRoster} className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 font-semibold">Discard upload</button>
            </div>
          )}

          {importErrors.length > 0 && (
            <div className="px-4 py-3 bg-danger-50 dark:bg-danger-950/20 border-b border-danger-200 dark:border-danger-900/40 text-xs text-danger-700 dark:text-danger-400">
              <p className="font-bold flex items-center gap-1.5 mb-1"><AlertTriangle className="w-3.5 h-3.5" /> {importErrors.length} row(s) in the file need fixing — correct them in Excel and upload again, or type them in below:</p>
              <ul className="list-disc list-inside space-y-0.5 max-h-40 overflow-y-auto">
                {importErrors.map((e, i) => <li key={i}>Row {e.rowNumber} ({e.roll}): {e.reason}</li>)}
              </ul>
            </div>
          )}

          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold uppercase text-[11px]">
              <tr>
                <th className="p-3">Roll No</th>
                <th className="p-3">Student Name</th>
                <th className="p-3">{academic.label('section')}</th>
                <th className="p-3">Marks Obtained</th>
                <th className="p-3">Absent</th>
                <th className="p-3">Grade</th>
                <th className="p-3">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {roster.map((s) => (
                <tr key={s.id} className={imported[s.id] ? 'bg-brand-50/70 dark:bg-brand-950/30' : ''}>
                  <td className="p-3 font-mono font-bold text-brand-600">{s.rollNumber}</td>
                  <td className="p-3 font-semibold text-slate-900 dark:text-white">{s.firstName} {s.lastName}</td>
                  <td className="p-3 text-slate-500">{s.section?.name}</td>
                  <td className="p-3">
                    <input
                      type="number"
                      min="0"
                      max={schedule?.maxMarks}
                      disabled={isLocked || absentMap[s.id]}
                      value={marksMap[s.id] ?? ''}
                      onChange={(e) => setMarksMap((prev) => ({ ...prev, [s.id]: e.target.value }))}
                      className="w-24 p-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg disabled:opacity-50"
                    />
                  </td>
                  <td className="p-3">
                    <input
                      type="checkbox"
                      disabled={isLocked}
                      checked={!!absentMap[s.id]}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setAbsentMap((prev) => ({ ...prev, [s.id]: checked }));
                        if (checked) setMarksMap((prev) => ({ ...prev, [s.id]: '' }));
                      }}
                      className="w-4 h-4 rounded text-danger-600 disabled:opacity-50"
                    />
                  </td>
                  <td className="p-3 font-bold text-slate-600 dark:text-slate-300">{absentMap[s.id] ? 'AB' : (s.mark?.grade || '—')}</td>
                  <td className="p-3">
                    <input
                      disabled={isLocked}
                      maxLength={500}
                      value={remarksMap[s.id] ?? ''}
                      onChange={(e) => setRemarksMap((prev) => ({ ...prev, [s.id]: e.target.value }))}
                      className="w-40 p-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg disabled:opacity-50"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <UnlockModal isOpen={unlockOpen} onClose={() => setUnlockOpen(false)} onConfirm={handleUnlock} submitting={unlocking} />
    </div>
  );
};

export default MarksEntryPage;
