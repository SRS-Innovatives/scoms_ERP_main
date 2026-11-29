import React from 'react';

/**
 * The white report card of the dashboards: a coloured label pill and a note on the right,
 * a hairline, then the content. <ReportBody> lays out "chart | divider | side panel".
 */
export const ReportCard = ({ label, meta, actions, children, className = '' }) => (
  <section className={`rounded-3xl border border-slate-200/80 bg-white shadow-[0_12px_32px_-14px_rgba(76,60,160,0.22)] dark:border-slate-800 dark:bg-slate-900 ${className}`}>
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800 sm:px-6">
      <span className="inline-flex items-center rounded-full bg-[#6b5bd2] px-4 py-2 text-[11px] font-extrabold uppercase tracking-wider text-white shadow-sm">{label}</span>
      <div className="flex flex-wrap items-center gap-3">
        {actions}
        {meta && <span className="text-xs text-slate-500 dark:text-slate-400">{meta}</span>}
      </div>
    </header>
    <div className="p-5 sm:p-6">{children}</div>
  </section>
);

export const ReportBody = ({ main, side }) => (
  <div className="grid gap-6 lg:grid-cols-[1.65fr_1fr]">
    <div className="min-w-0">{main}</div>
    <div className="min-w-0 space-y-5 lg:border-l lg:border-slate-100 lg:pl-6 dark:lg:border-slate-800">{side}</div>
  </div>
);

export default ReportCard;
