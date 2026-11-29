import React, { useEffect, useState } from 'react';
import { Loader2, Eye, MoveRight } from 'lucide-react';
import feePolicyService from '../../services/feePolicyService';
import academicYearService from '../../services/academicYearService';
import { useNotification } from '../../context/NotificationContext';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const field = 'p-2.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl';

/**
 * Fee Policy → "Carry forward now": move every student's unpaid fees of earlier years into the
 * chosen year's "Previous Year Arrears" fee. Always previews first; the move needs a confirm.
 * `savedMove` = the SAVED policy says MOVE (the server refuses otherwise).
 */
export const CarryForwardPanel = ({ savedMove }) => {
  const { notifySuccess, notifyError, notifyInfo } = useNotification();
  const [years, setYears] = useState([]);
  const [yearId, setYearId] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(null); // 'preview' | 'run'
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    academicYearService.getAll()
      .then((res) => {
        const list = res.data || [];
        setYears(list);
        const current = list.find((y) => y.isCurrent) || list[0];
        if (current) setYearId(current.id);
      })
      .catch(() => {});
  }, []);

  const loadPreview = async () => {
    setBusy('preview');
    setConfirming(false);
    try {
      const res = await feePolicyService.previewCarryForward(yearId);
      setPreview(res.data);
    } catch (err) { notifyError(err.message); } finally { setBusy(null); }
  };

  const run = async () => {
    setBusy('run');
    try {
      const res = await feePolicyService.runCarryForward(yearId);
      (res.data.count ? notifySuccess : notifyInfo)(res.message, 'Carry Forward');
      setPreview(null);
      setConfirming(false);
    } catch (err) { notifyError(err.message); } finally { setBusy(null); }
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <p className="text-xs font-bold text-slate-800 dark:text-slate-200">Carry forward now (year end)</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Into academic year
          <select value={yearId} onChange={(e) => { setYearId(e.target.value); setPreview(null); }} className={`${field} mt-1 block`}>
            {years.map((y) => <option key={y.id} value={y.id}>{y.yearName}{y.isCurrent ? ' (current)' : ''}</option>)}
          </select>
        </label>
        <button type="button" onClick={loadPreview} disabled={!yearId || !!busy} className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 px-3 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-50 dark:border-brand-900 dark:text-brand-300">
          {busy === 'preview' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />} Preview
        </button>
      </div>

      {preview && (
        preview.count === 0 ? (
          <p className="text-xs text-slate-500">Nothing to carry forward — no fee of a year before {preview.toYear?.yearName} has a balance.</p>
        ) : (
          <div className="space-y-2 text-xs">
            <p className="text-slate-700 dark:text-slate-300">
              <b>{preview.count}</b> student(s) owe <b>{inr(preview.total)}</b> on fees of earlier years. Each gets one
              {' '}<b>Previous Year Arrears</b> fee in {preview.toYear.yearName}; the old fees are closed as <i>carried forward</i> (not as paid, not as a discount).
            </p>
            <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {preview.students.map((s) => (
                <li key={s.studentId} className="flex items-start justify-between gap-3 px-3 py-1.5">
                  <span><b>{s.name}</b> <span className="font-mono text-[10px] text-slate-400">{s.admissionNumber}</span>
                    <span className="block text-[10px] text-slate-500">{s.fees.map((f) => `${f.yearName} · ${f.name}${f.lateFee ? ` (+ late fee ${inr(f.lateFee)})` : ''}`).join('; ')}</span>
                  </span>
                  <span className="shrink-0 font-bold text-slate-800 dark:text-slate-100">{inr(s.total)}</span>
                </li>
              ))}
            </ul>
            {preview.count > preview.students.length && <p className="text-[11px] text-slate-400">Showing the {preview.students.length} largest of {preview.count}.</p>}
            {!savedMove ? (
              <p className="text-[11px] text-warning-700">Choose "Move to the new year" above and save the policy first.</p>
            ) : !confirming ? (
              <button type="button" onClick={() => setConfirming(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-brand-700">
                <MoveRight className="h-3.5 w-3.5" /> Move {inr(preview.total)} to {preview.toYear.yearName}
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-warning-50 p-2 dark:bg-warning-950/30">
                <span className="text-warning-800 dark:text-warning-300">This closes {preview.count} student(s)&apos; old fees and can&apos;t be undone from here. Continue?</span>
                <button type="button" onClick={() => setConfirming(false)} disabled={busy === 'run'} className="rounded-lg bg-white px-3 py-1.5 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">Cancel</button>
                <button type="button" onClick={run} disabled={busy === 'run'} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 font-bold text-white disabled:opacity-50">
                  {busy === 'run' && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Yes, move them
                </button>
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
};

export default CarryForwardPanel;
