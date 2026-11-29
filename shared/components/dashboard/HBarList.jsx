import React from 'react';
import { SERIES } from './palette';

/**
 * Horizontal bars, one row per item: label · bar · value. Each bar takes the next theme
 * colour unless the item brings its own.
 *   items  [{ label, value, display?, color? }]   max  the value that fills the bar (default: the largest)
 */
export const HBarList = ({ title, items = [], max, emptyText = 'No data yet' }) => {
  const top = max != null ? max : Math.max(1, ...items.map((i) => Number(i.value) || 0));
  return (
    <div>
      {title && <h3 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white mb-4">{title}</h3>}
      {items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 py-8 text-center text-xs text-slate-400">{emptyText}</p>
      ) : (
        <ul className="space-y-3.5">
          {items.map((it, i) => {
            const v = Math.max(0, Number(it.value) || 0);
            const pct = v === 0 ? 0 : Math.max(4, Math.min(100, (v / top) * 100));
            return (
              <li key={`${it.label}-${i}`} className="grid grid-cols-[minmax(0,5.5rem)_1fr_auto] sm:grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3">
                <span className="truncate text-sm font-semibold text-slate-600 dark:text-slate-300" title={it.label}>{it.label}</span>
                <span className="h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: it.color || SERIES[i % SERIES.length] }} />
                </span>
                <span className="min-w-[3rem] text-right text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200">{it.display ?? it.value}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default HBarList;
