import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import StudentPicker from './StudentPicker';
import feeService from '../../services/feeService';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const select = 'w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg';

/**
 * Pick ONE student's fee: type to find the student, then choose from that student's fees.
 * Replaces dropdowns that downloaded every fee assignment of the institution (thousands of rows)
 * just to show a list — this loads only the chosen student's fees.
 *
 *   onChange(assignment | null)   the full assignment row (student, feeStructure, amounts)
 *   filter(assignment) → bool      which fees can be chosen (e.g. only unpaid ones)
 *   emptyText                      shown when the student has no fee that passes the filter
 */
export const StudentFeePicker = ({ value = '', onChange, filter = () => true, emptyText = 'This student has no fee that fits here.', disabled = false }) => {
  const [studentId, setStudentId] = useState('');
  const [fees, setFees] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!studentId) { setFees([]); return undefined; }
    setLoading(true);
    feeService.getAssignments({ studentId })
      .then((res) => { if (alive) setFees((res.data || []).filter(filter)); })
      .catch(() => { if (alive) setFees([]); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // the filter is a plain function from the parent; re-running on every render isn't wanted
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId]);

  // one fee → choose it straight away
  useEffect(() => {
    if (fees.length === 1 && value !== fees[0].id) onChange(fees[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fees]);

  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <StudentPicker value={studentId} disabled={disabled} onChange={(id) => { setStudentId(id || ''); onChange(null); }} />
      {loading ? (
        <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading fees…</div>
      ) : studentId && fees.length === 0 ? (
        <p className="self-center text-xs text-slate-500">{emptyText}</p>
      ) : (
        <select
          value={value}
          disabled={disabled || !studentId}
          onChange={(e) => onChange(fees.find((f) => f.id === e.target.value) || null)}
          className={select}
          aria-label="Fee"
        >
          <option value="">{studentId ? 'Choose the fee…' : 'Choose a student first'}</option>
          {fees.map((f) => (
            <option key={f.id} value={f.id}>{f.feeStructure?.name || 'Fee'} — due {inr(f.dueAmount)} of {inr(f.totalAmount)}</option>
          ))}
        </select>
      )}
    </div>
  );
};

export default StudentFeePicker;
