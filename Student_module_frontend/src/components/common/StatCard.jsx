import React from 'react';

export const StatCard = ({ title, value, subtitle, icon: Icon, color = 'indigo', onClick, badgeText }) => {
  const colorMap = {
    indigo: 'bg-brand-50 dark:bg-brand-950/40 text-brand-600 dark:text-brand-400 border-brand-200 dark:border-brand-800',
    emerald: 'bg-success-50 dark:bg-success-950/40 text-success-600 dark:text-success-400 border-success-200 dark:border-success-800',
    amber: 'bg-warning-50 dark:bg-warning-950/40 text-warning-600 dark:text-warning-400 border-warning-200 dark:border-warning-800',
    rose: 'bg-danger-50 dark:bg-danger-950/40 text-danger-600 dark:text-danger-400 border-danger-200 dark:border-danger-800',
    sky: 'bg-info-50 dark:bg-info-950/40 text-info-600 dark:text-info-400 border-info-200 dark:border-info-800',
    purple: 'bg-brand-50 dark:bg-brand-950/40 text-brand-600 dark:text-brand-400 border-brand-200 dark:border-brand-800'
  };

  return (
    <div
      onClick={onClick}
      className={`glass-card p-4 sm:p-5 rounded-2xl transition-all duration-300 hover:shadow-lg hover:-translate-y-0.5 relative overflow-hidden group ${
        onClick ? 'cursor-pointer' : ''
      }`}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
          {title}
        </span>
        {Icon && (
          <div className={`p-2 rounded-xl border transition-transform duration-300 group-hover:scale-110 ${colorMap[color] || colorMap.indigo}`}>
            <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
        )}
      </div>

      <div className="flex items-baseline justify-between">
        <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
          {value}
        </h3>
        {badgeText && (
          <span className="text-[10px] sm:text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            {badgeText}
          </span>
        )}
      </div>

      {subtitle && (
        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          {subtitle}
        </p>
      )}
    </div>
  );
};

export default StatCard;
