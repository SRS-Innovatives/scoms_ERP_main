import React from 'react';

/**
 * A small soft-grey table for "the last few records" under a chart.
 *   columns  [{ key, label, align? }]    rows  [{ id?, [key]: text }]
 */
export const MiniTable = ({ columns = [], rows = [], emptyText = 'Nothing to show yet' }) => (
  <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 px-4 py-3">
    <div className="grid gap-3 border-b border-slate-200 dark:border-slate-700 pb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
      {columns.map((c) => <span key={c.key} className={c.align === 'right' ? 'text-right' : ''}>{c.label}</span>)}
    </div>
    {rows.length === 0 ? (
      <p className="py-4 text-center text-xs text-slate-400">{emptyText}</p>
    ) : (
      <div className="divide-y divide-slate-200/70 dark:divide-slate-700/60">
        {rows.map((r, i) => (
          <div key={r.id ?? i} className="grid gap-3 py-2 text-xs text-slate-700 dark:text-slate-200" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
            {columns.map((c) => (
              <span key={c.key} className={`truncate ${c.align === 'right' ? 'text-right font-bold tabular-nums' : ''}`} title={String(r[c.key] ?? '')}>{r[c.key] ?? '—'}</span>
            ))}
          </div>
        ))}
      </div>
    )}
  </div>
);

export default MiniTable;
