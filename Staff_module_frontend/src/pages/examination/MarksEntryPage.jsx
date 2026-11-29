import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import examService from '../../services/examService';
import { useNotification } from '../../context/NotificationContext';
import { useAcademic } from '../../context/InstitutionContext';
import { Save, Loader2, Lock, Upload, AlertTriangle, Download } from 'lucide-react';

export const MarksEntryPage = () => {
  const { success, error: showError } = useNotification();
  const academic = useAcademic();
  const [searchParams] = useSearchParams();
  const scheduleId = searchParams.get('scheduleId');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [schedule, setSchedule] = useState(null);
  const [roster, setRoster] = useState([]);
  const [marksMap, setMarksMap] = useState({});
  const [absentMap, setAbsentMap] = useState({});
  const [importErrors, setImportErrors] = useState([]);
  const [remarksMap, setRemarksMap] = useState({});
  const [imported, setImported] = useState({}); // studentId → filled from the uploaded file (not saved yet)
  const [importSummary, setImportSummary] = useState(null);
  const [importing, setImporting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const fileInputRef = useRef(null);

  const loadRoster = useCallback(async () => {
    if (!scheduleId) { setLoading(false); return; }
    setLoading(true);
    setImportErrors([]);
    try {
      const res = await examService.getRoster(scheduleId);
      setSchedule(res.data.schedule);
      setRoster(res.data.roster);
      const m = {}; const a = {}; const r = {};
      res.data.roster.forEach((s) => { m[s.id] = s.mark?.isAbsent ? '' : (s.mark?.marksObtained ?? ''); a[s.id] = !!s.mark?.isAbsent; r[s.id] = s.mark?.remarks || ''; });
      setMarksMap(m);
      setAbsentMap(a);
      setRemarksMap(r);
      setImported({});
      setImportSummary(null);
    } catch (err) {
      showError(err.message || 'Failed to load roster', 'Load Failed');
    } finally {
      setLoading(false);
    }
  }, [scheduleId, showError]);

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
      success('Marks entry saved to examination database!', 'Marks Saved');
      loadRoster();
    } catch (err) {
      showError(err.message || 'Failed to save marks', 'Save Failed');
    } finally {
      setSaving(false);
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
      success(`${matched.length} student(s) filled from ${file.name} — check the highlighted rows, then click Save.${errors.length ? ` ${errors.length} row(s) need fixing.` : ''}`, 'Excel Uploaded');
    } catch (err) {
      showError(err.message || 'Upload failed', 'Upload Failed');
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
    } catch (err) {
      showError(err.message || 'Template download failed', 'Download Failed');
    } finally {
      setDownloading(false);
    }
  };

  const pendingImport = Object.keys(imported).length;

  if (!scheduleId) {
    return (
      <div className="glass-card p-8 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
        Open marks entry from <b>My Exam Duties</b> — select a subject there to enter marks.
      </div>
    );
  }

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;
  }

  return (
    <div className="glass-card p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
      {isLocked && (
        <div className="flex items-center gap-2 px-4 py-3 bg-warning-50 dark:bg-warning-950/30 border border-warning-200 dark:border-warning-900/50 rounded-xl text-warning-800 dark:text-warning-300 text-xs font-semibold">
          <Lock className="w-4 h-4" /> Published — locked. Ask your Institute Admin to unlock this subject if a correction is needed.
        </div>
      )}

      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3 flex-wrap gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Examination Marks Entry Portal</h3>
          <p className="text-xs text-slate-500">Exam: {schedule?.exam?.name} • Subject: {schedule?.subject?.name} • Max Marks: {schedule?.maxMarks}</p>
        </div>
        <div className="flex items-center gap-2">
          <input ref={fileInputRef} type="file" accept=".xlsx,.csv" onChange={handleImportFile} className="hidden" />
          <button
            onClick={handleTemplate}
            disabled={downloading || roster.length === 0}
            title="Excel sheet with your students already listed — fill the Marks column and upload it back"
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl disabled:opacity-40"
          >
            <Download className="w-4 h-4" /> {downloading ? 'Preparing…' : 'Download Excel template'}
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={isLocked || importing}
            title="Upload the filled Excel (.xlsx) or CSV — the marks fill the grid for you to check; nothing is saved until you click Save"
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-brand-700 dark:text-brand-300 bg-brand-50 dark:bg-brand-950/50 hover:bg-brand-100 dark:hover:bg-brand-900/50 rounded-xl disabled:opacity-40"
          >
            <Upload className="w-4 h-4" /> {importing ? 'Reading…' : 'Upload Excel'}
          </button>
          <button onClick={handleSave} disabled={saving || isLocked} className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-success-600 hover:bg-success-700 rounded-xl disabled:opacity-50">
            <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Marks Log'}
          </button>
        </div>
      </div>

      {importSummary && pendingImport > 0 && (
        <div className="p-3 bg-brand-50 dark:bg-brand-950/30 border border-brand-200 dark:border-brand-900/50 rounded-xl text-xs text-brand-800 dark:text-brand-300 flex items-center justify-between gap-3 flex-wrap">
          <span>
            <b>{importSummary.file}</b>: {importSummary.read} student(s) filled{importSummary.absent ? ` (${importSummary.absent} absent)` : ''}
            {importSummary.skipped ? `, ${importSummary.skipped} left blank` : ''}{importSummary.errors ? `, ${importSummary.errors} need fixing (below)` : ''}.
            {' '}<b>Not saved yet</b> — check the highlighted rows, then click Save.
          </span>
          <button onClick={loadRoster} className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 font-semibold">Discard upload</button>
        </div>
      )}

      {importErrors.length > 0 && (
        <div className="p-3 bg-danger-50 dark:bg-danger-950/20 border border-danger-200 dark:border-danger-900/40 rounded-xl text-xs text-danger-700 dark:text-danger-400">
          <p className="font-bold flex items-center gap-1.5 mb-1"><AlertTriangle className="w-3.5 h-3.5" /> {importErrors.length} row(s) in the file need fixing — correct them in Excel and upload again, or type them in below:</p>
          <ul className="list-disc list-inside space-y-0.5 max-h-40 overflow-y-auto">
            {importErrors.map((e, i) => <li key={i}>Row {e.rowNumber} ({e.roll}): {e.reason}</li>)}
          </ul>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-100 dark:bg-slate-800 uppercase font-semibold text-slate-600 dark:text-slate-400">
            <tr>
              <th className="p-3">Roll No</th>
              <th className="p-3">Student Name</th>
              <th className="p-3">{academic.label('section')}</th>
              <th className="p-3">Marks Obtained (Out of {schedule?.maxMarks})</th>
              <th className="p-3">Absent</th>
              <th className="p-3">Grade</th>
              <th className="p-3">Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {roster.map((s) => (
              <tr key={s.id} className={imported[s.id] ? 'bg-brand-50/70 dark:bg-brand-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}>
                <td className="p-3 font-bold">{s.rollNumber}</td>
                <td className="p-3 font-semibold">{s.firstName} {s.lastName}</td>
                <td className="p-3 text-slate-500">{s.section?.name}</td>
                <td className="p-3">
                  <input
                    type="number"
                    max={schedule?.maxMarks}
                    min={0}
                    disabled={isLocked || absentMap[s.id]}
                    value={marksMap[s.id] ?? ''}
                    onChange={(e) => setMarksMap((prev) => ({ ...prev, [s.id]: e.target.value }))}
                    className="w-24 px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold disabled:opacity-50"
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
                <td className="p-3 font-bold text-brand-600">{absentMap[s.id] ? 'AB' : (s.mark?.grade || '—')}</td>
                <td className="p-3">
                  <input
                    disabled={isLocked}
                    maxLength={500}
                    value={remarksMap[s.id] ?? ''}
                    onChange={(e) => setRemarksMap((prev) => ({ ...prev, [s.id]: e.target.value }))}
                    className="w-40 px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs disabled:opacity-50"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default MarksEntryPage;
