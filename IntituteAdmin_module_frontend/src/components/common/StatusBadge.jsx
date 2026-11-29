import React from 'react';
import { CheckCircle, Clock, AlertCircle, XCircle, MinusCircle } from 'lucide-react';

export const StatusBadge = ({ status, text }) => {
  // a fee whose balance moved to next year's arrears (Fee Policy "Move to the new year")
  const label = text || (String(status || '').toUpperCase() === 'CARRIED_FORWARD' ? 'Carried forward' : status);
  const s = String(status || '').toLowerCase();

  if (s === 'paid' || s === 'active' || s === 'completed' || s === 'approved' || s === 'success' || s === 'present') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-success-100 dark:bg-success-950/60 text-success-800 dark:text-success-300 border border-success-200 dark:border-success-800">
        <CheckCircle className="w-3.5 h-3.5 text-success-600 dark:text-success-400 shrink-0" />
        {label}
      </span>
    );
  }

  if (s === 'pending' || s === 'partial' || s === 'processing' || s === 'in progress' || s === 'late' || s === 'issued / unpaid') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-warning-100 dark:bg-warning-950/60 text-warning-800 dark:text-warning-300 border border-warning-200 dark:border-warning-800">
        <Clock className="w-3.5 h-3.5 text-warning-600 dark:text-warning-400 shrink-0" />
        {label}
      </span>
    );
  }

  if (s === 'absent' || s === 'rejected' || s === 'overdue' || s === 'failed' || s === 'unpaid' || s === 'inactive') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-danger-100 dark:bg-danger-950/60 text-danger-800 dark:text-danger-300 border border-danger-200 dark:border-danger-800">
        <XCircle className="w-3.5 h-3.5 text-danger-600 dark:text-danger-400 shrink-0" />
        {label}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
      <MinusCircle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
      {label}
    </span>
  );
};

export default StatusBadge;
