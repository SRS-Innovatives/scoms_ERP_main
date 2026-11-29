import React from 'react';

export const StatusBadge = ({ status, size = 'md' }) => {
  const getBadgeStyle = (val) => {
    const s = String(val).toLowerCase();
    if (['active', 'paid', 'healthy', 'delivered', 'verified', 'success', 'connected', 'approved', 'resolved'].includes(s)) {
      return 'bg-success-100 dark:bg-success-950/60 text-success-700 dark:text-success-300 border-success-200 dark:border-success-800';
    }
    if (['suspended', 'failed', 'down', 'expired', 'rejected', 'overdue', 'cancelled', 'deleted'].includes(s)) {
      return 'bg-danger-100 dark:bg-danger-950/60 text-danger-700 dark:text-danger-300 border-danger-200 dark:border-danger-800';
    }
    if (['trial', 'pending', 'warning', 'in progress', 'evaluating'].includes(s)) {
      return 'bg-warning-100 dark:bg-warning-950/60 text-warning-700 dark:text-warning-300 border-warning-200 dark:border-warning-800';
    }
    if (['open', 'upcoming', 'issued', 'submitted', 'new'].includes(s)) {
      return 'bg-brand-100 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800';
    }
    return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  };

  const sizeClasses = size === 'sm' ? 'px-2 py-0.5 text-xs font-medium' : 'px-2.5 py-1 text-xs font-semibold';

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border ${sizeClasses} ${getBadgeStyle(status)}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current"></span>
      {status}
    </span>
  );
};

export default StatusBadge;
