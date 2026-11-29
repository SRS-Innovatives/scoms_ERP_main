import React from 'react';

export const StatusBadge = ({ status, size = 'md' }) => {
  const getBadgeStyle = (val) => {
    const s = String(val).toLowerCase();
    if (['active', 'paid', 'present', 'passed', 'completed', 'submitted', 'approved', 'scheduled', 'eligible', 'o', 'a+'].includes(s)) {
      return 'bg-success-100 dark:bg-success-950/60 text-success-700 dark:text-success-300 border-success-200 dark:border-success-800';
    }
    if (['absent', 'failed', 'overdue', 'rejected', 'suspended', 'f', 'low'].includes(s)) {
      return 'bg-danger-100 dark:bg-danger-950/60 text-danger-700 dark:text-danger-300 border-danger-200 dark:border-danger-800';
    }
    if (['pending', 'leave', 'upcoming', 'in progress', 'under review', 'due soon', 'b+'].includes(s)) {
      return 'bg-warning-100 dark:bg-warning-950/60 text-warning-700 dark:text-warning-300 border-warning-200 dark:border-warning-800';
    }
    return 'bg-brand-100 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 border-brand-200 dark:border-brand-800';
  };

  const sizeClasses = size === 'sm' ? 'px-2 py-0.5 text-xs font-semibold' : 'px-2.5 py-1 text-xs font-bold';

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border ${sizeClasses} ${getBadgeStyle(status)}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current"></span>
      {status}
    </span>
  );
};

export default StatusBadge;
