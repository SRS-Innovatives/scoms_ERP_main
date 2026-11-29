import React, { useState } from 'react';
import { Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import apiCall from '../../services/api';
import { useNotification } from '../../context/NotificationContext';

const ROWS = [
  ['aadhaarNumber', 'Aadhaar'],
  ['bankAccountNumber', 'Bank account'],
  ['bankIfscCode', 'IFSC'],
  ['religion', 'Religion'],
  ['category', 'Community / category'],
  ['subCaste', 'Sub-caste'],
  ['medicalConditions', 'Medical conditions'],
  ['allergies', 'Allergies'],
];

/**
 * A student's protected personal details — Aadhaar, bank, religion / caste, health, family income. Stored
 * encrypted and shown masked; "Show" loads the full values for this screen only and is recorded in the audit
 * log (who viewed whose details, when).
 */
export const ProtectedDetailsCard = ({ student }) => {
  const { notifyError } = useNotification();
  const [full, setFull] = useState(null);
  const [loading, setLoading] = useState(false);

  const show = async () => {
    setLoading(true);
    try { setFull((await apiCall(`/students/${student.id}/protected`)).data); }
    catch (e) { notifyError(e.message); }
    finally { setLoading(false); }
  };
  const value = (k) => (full ? full[k] : student[k]) || '—';
  const income = full ? full.parents.map((p) => p.annualIncome).filter(Boolean).join(', ') : (student.parents || []).map((p) => p.parent?.annualIncome).filter(Boolean).join(', ');

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white"><ShieldCheck className="h-4 w-4 text-emerald-600" /> Protected Details</h3>
        {full ? (
          <button type="button" onClick={() => setFull(null)} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800"><EyeOff className="h-3.5 w-3.5" /> Hide</button>
        ) : (
          <button type="button" onClick={show} disabled={loading} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline disabled:opacity-60">
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />} Show
          </button>
        )}
      </div>
      <div className="space-y-2.5 text-xs">
        {ROWS.map(([k, label]) => (
          <div key={k} className="flex justify-between gap-3"><span className="text-slate-400">{label}:</span> <span className="text-right font-mono font-semibold">{value(k)}</span></div>
        ))}
        <div className="flex justify-between gap-3"><span className="text-slate-400">Family income:</span> <span className="text-right font-mono font-semibold">{income || '—'}</span></div>
      </div>
      <p className="mt-3 text-[11px] text-slate-400">Stored encrypted. {full ? 'This view was recorded in the audit log.' : 'Showing the full details is recorded in the audit log.'}</p>
    </div>
  );
};

export default ProtectedDetailsCard;
