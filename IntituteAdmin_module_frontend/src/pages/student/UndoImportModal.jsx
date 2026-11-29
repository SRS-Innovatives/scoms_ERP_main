import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, ShieldCheck, Trash2, X } from 'lucide-react';
import studentService from '../../services/studentService';

const when = (d) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * "Undo this import" — always shows what WILL happen first (nothing is changed by opening it):
 * how many students are removed, and which students stay because they already have records
 * (attendance, a fee payment, marks …), with the reason for each.
 */
export const UndoImportModal = ({ importId, onClose, onDone }) => {
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    studentService.previewImportUndo(importId)
      .then((res) => { if (alive) setPreview(res.data); })
      .catch((err) => { if (alive) setError(err.message || 'Could not check this import'); });
    return () => { alive = false; };
  }, [importId]);

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await studentService.undoImport(importId);
      onDone(res.data);
    } catch (err) {
      setError(err.message || 'The import could not be undone — nothing was removed.');
      setBusy(false);
    }
  };

  const nothingToRemove = preview && preview.willRemove === 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs no-print" onClick={() => !busy && onClose()}>
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Undo this import"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-rose-50 p-2.5 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400"><Trash2 className="h-5 w-5" /></div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Undo this import?</h3>
              {preview && <p className="text-xs text-slate-500 dark:text-slate-400">{preview.file || 'Excel file'} · imported {when(preview.importedAt)}</p>}
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="text-slate-400 hover:text-slate-600 disabled:opacity-40"><X className="h-5 w-5" /></button>
        </div>

        {!preview && !error && (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Checking which students can be removed…</div>
        )}

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{error}</span>
          </div>
        )}

        {preview && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-center dark:border-rose-900 dark:bg-rose-950/30">
                <p className="text-xl font-bold text-rose-700 dark:text-rose-300">{preview.willRemove}</p>
                <p className="text-[10px] uppercase tracking-wide text-rose-600 dark:text-rose-400">will be removed</p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center dark:border-emerald-900 dark:bg-emerald-950/30">
                <p className="text-xl font-bold text-emerald-700 dark:text-emerald-300">{preview.willKeep}</p>
                <p className="text-[10px] uppercase tracking-wide text-emerald-600 dark:text-emerald-400">will stay</p>
              </div>
            </div>

            {preview.willRemove > 0 && (
              <p className="leading-relaxed text-slate-600 dark:text-slate-300">
                Removes these {preview.willRemove} student(s) completely — their login, their parent login and any fee records that were
                created for them (only while nothing has been paid on those fees). Their admission numbers are free to use again.
              </p>
            )}

            {preview.willKeep > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/30">
                <p className="mb-1.5 flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300"><ShieldCheck className="h-4 w-4" /> These students stay — they already have records</p>
                <ul className="max-h-40 space-y-1 overflow-y-auto text-amber-900 dark:text-amber-200">
                  {preview.kept.map((k) => (
                    <li key={k.id}><b>{k.name}</b> <span className="font-mono text-[10px]">({k.admissionNumber})</span> — {k.reasons.join(', ')}</li>
                  ))}
                </ul>
                <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-400">To remove them, use Student → Withdrawal / Transfer.</p>
              </div>
            )}

            {preview.alreadyGone > 0 && <p className="text-slate-500">{preview.alreadyGone} student(s) from this import were already removed earlier.</p>}

            {nothingToRemove ? (
              <p className="rounded-xl bg-slate-50 p-3 text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">Nothing can be removed — every student from this import already has records.</p>
            ) : (
              <p className="text-slate-500 dark:text-slate-400">
                This cannot be reversed, but you can upload a corrected file straight afterwards. If you already shared login details with these
                students, let them know the accounts are cancelled.
              </p>
            )}
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-800 dark:text-slate-300">
            {preview && !nothingToRemove ? 'Keep the students' : 'Close'}
          </button>
          {preview && !nothingToRemove && (
            <button type="button" onClick={confirm} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-rose-700 disabled:opacity-50">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              {busy ? 'Removing…' : `Remove ${preview.willRemove} student${preview.willRemove === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default UndoImportModal;
