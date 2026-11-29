import React from 'react';
import { ArrowUpRight, ArrowDownRight } from 'lucide-react';

export const SummaryCard = ({
  title,
  value,
  subtitle,
  icon: Icon,
  trend,
  trendType = 'up', // 'up' | 'down'
  color = 'indigo' // 'indigo' | 'emerald' | 'amber' | 'rose' | 'sky' | 'purple'
}) => {
  const colorMap = {
    indigo: {
      border: 'border-brand-100 dark:border-brand-900/60',
      iconBg: 'bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-brand-500/30',
      glow: 'bg-brand-400/25',
      ring: 'group-hover:ring-brand-200 dark:group-hover:ring-brand-800'
    },
    emerald: {
      border: 'border-success-100 dark:border-success-900/60',
      iconBg: 'bg-gradient-to-br from-success-500 to-success-700 text-white shadow-success-500/30',
      glow: 'bg-success-400/25',
      ring: 'group-hover:ring-success-200 dark:group-hover:ring-success-800'
    },
    amber: {
      border: 'border-warning-100 dark:border-warning-900/60',
      iconBg: 'bg-gradient-to-br from-warning-500 to-warning-700 text-white shadow-warning-500/30',
      glow: 'bg-warning-400/25',
      ring: 'group-hover:ring-warning-200 dark:group-hover:ring-warning-800'
    },
    rose: {
      border: 'border-danger-100 dark:border-danger-900/60',
      iconBg: 'bg-gradient-to-br from-danger-500 to-danger-700 text-white shadow-danger-500/30',
      glow: 'bg-danger-400/25',
      ring: 'group-hover:ring-danger-200 dark:group-hover:ring-danger-800'
    },
    sky: {
      border: 'border-info-100 dark:border-info-900/60',
      iconBg: 'bg-gradient-to-br from-info-500 to-info-700 text-white shadow-info-500/30',
      glow: 'bg-info-400/25',
      ring: 'group-hover:ring-info-200 dark:group-hover:ring-info-800'
    },
    purple: {
      border: 'border-brand-100 dark:border-brand-900/60',
      iconBg: 'bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-brand-500/30',
      glow: 'bg-brand-400/25',
      ring: 'group-hover:ring-brand-200 dark:group-hover:ring-brand-800'
    }
  };

  const t = colorMap[color] || colorMap.indigo;

  return (
    <div
      className={`group relative overflow-hidden p-5 rounded-2xl border bg-white dark:bg-slate-900 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-xl ring-1 ring-transparent ${t.ring} ${t.border}`}
    >
      {/* Ambient glow accent, top-right */}
      <div className={`absolute -top-8 -right-8 w-28 h-28 rounded-full blur-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 ${t.glow}`} />

      <div className="relative flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5">
            {title}
          </p>
          <h3 className="text-[26px] leading-tight font-extrabold text-slate-900 dark:text-white tracking-tight tabular-nums">
            {value}
          </h3>
        </div>

        {Icon && (
          <div className={`p-3 rounded-xl shadow-lg shrink-0 ${t.iconBg}`}>
            <Icon className="w-5 h-5" />
          </div>
        )}
      </div>

      <div className="relative mt-4 flex items-center justify-between text-xs">
        {subtitle && <span className="text-slate-500 dark:text-slate-400 truncate">{subtitle}</span>}

        {trend && (
          <span
            className={`inline-flex items-center gap-0.5 font-semibold px-2 py-0.5 rounded-full shrink-0 ${
              trendType === 'up'
                ? 'bg-success-100 dark:bg-success-950 text-success-700 dark:text-success-400'
                : 'bg-danger-100 dark:bg-danger-950 text-danger-700 dark:text-danger-400'
            }`}
          >
            {trendType === 'up' ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
            {trend}
          </span>
        )}
      </div>
    </div>
  );
};

export default SummaryCard;
