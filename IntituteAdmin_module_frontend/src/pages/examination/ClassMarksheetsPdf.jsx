import React, { useEffect, useState } from 'react';
import { Loader2, FileDown, Users } from 'lucide-react';
import apiCall from '../../services/api';
import sectionService from '../../services/sectionService';
import { useNotification } from '../../context/NotificationContext';
import { useAcademic } from '../../context/InstitutionContext';

/**
 * "Whole class" — every student's marksheet for the chosen exam as ONE PDF (a class result summary
 * first, then one page per student), ready to print or share.
 */
export const ClassMarksheetsPdf = ({ examId, examName }) => {
  const academic = useAcademic();
  const { notifySuccess, notifyError } = useNotification();
  const [sections, setSections] = useState([]);
  const [sectionId, setSectionId] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    sectionService.getAll().then((r) => setSections(r.data || [])).catch(() => {});
  }, []);

  const label = (s) => [s.semester?.course?.name, s.semester?.name, s.name].filter(Boolean).join(' — ');

  const download = async () => {
    setBusy(true);
    try {
      const res = await apiCall(`/exams/${examId}/marksheets.pdf?sectionId=${sectionId}`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      const sec = sections.find((s) => s.id === sectionId);
      a.href = url;
      a.download = `Marksheets_${(examName || 'exam').replace(/[^\w-]+/g, '_')}_${(sec ? label(sec) : 'class').replace(/[^\w-]+/g, '_')}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      notifySuccess('The class marksheets PDF is downloading', 'Marksheets');
    } catch (err) {
      notifyError(err.message || 'Could not create the PDF');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs dark:border-indigo-900 dark:bg-indigo-950/20 no-print">
      <div className="flex items-center gap-2 font-bold text-indigo-900 dark:text-indigo-200"><Users className="h-4 w-4" /> Whole class</div>
      <label className="min-w-[16rem] flex-1 font-semibold text-slate-600 dark:text-slate-300">{academic.label('section')}
        <select value={sectionId} onChange={(e) => setSectionId(e.target.value)} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900">
          <option value="">Choose…</option>
          {sections.map((s) => <option key={s.id} value={s.id}>{label(s)}</option>)}
        </select>
      </label>
      <button type="button" onClick={download} disabled={!examId || !sectionId || busy} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} {busy ? 'Creating PDF…' : 'Download all marksheets (PDF)'}
      </button>
      <p className="w-full text-[11px] text-slate-500">One PDF: a class result summary (pass %, average, ranks) and then one page per student with marks, SGPA / CGPA and rank.</p>
    </div>
  );
};

export default ClassMarksheetsPdf;
