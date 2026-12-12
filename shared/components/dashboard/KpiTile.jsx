import React, { useId } from 'react';
import { PALETTE } from './palette';

/** Tiny trend line for a tile: values oldest → newest. */
export const Sparkline = ({ values = [], color = PALETTE.purple }) => {
  const gradientId = `spark-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  if (values.length < 2) return null;
  const hi = Math.max(...values, 1);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 100, 28 - (v / hi) * 24]);
  const line = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="mt-3 h-8 w-full" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.3" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L100,32 L0,32 Z`} fill={`url(#${gradientId})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
};

/** Circular progress (0–100) with the figure in the middle. */
export const ProgressRing = ({ percent = 0, color = PALETTE.teal, size = 56, label }) => {
  const r = 22;
  const c = 2 * Math.PI * r;
  const p = Math.min(100, Math.max(0, Number(percent) || 0));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 56 56" width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx="28" cy="28" r={r} fill="none" strokeWidth="6" className="stroke-slate-100 dark:stroke-slate-800" />
        {p > 0 && <circle cx="28" cy="28" r={r} fill="none" strokeWidth="6" stroke={color} strokeLinecap="round" strokeDasharray={`${(p / 100) * c} ${c}`} />}
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-extrabold text-slate-700 dark:text-slate-200">{label ?? `${Math.round(p)}%`}</span>
    </div>
  );
};

const TONES = {
  purple: { solid: PALETTE.purple, chip: 'bg-[#6b5bd2]/10 text-[#5a49c2] dark:bg-[#6b5bd2]/25 dark:text-[#c4baf8]' },
  teal: { solid: PALETTE.teal, chip: 'bg-[#239e8e]/10 text-[#1b8173] dark:bg-[#239e8e]/25 dark:text-[#7fe0d2]' },
  sky: { solid: PALETTE.sky, chip: 'bg-[#6fa8d0]/15 text-[#3a7fae] dark:bg-[#6fa8d0]/25 dark:text-[#a9d2ee]' },
  amber: { solid: PALETTE.amber, chip: 'bg-[#e5a13a]/15 text-[#b9770f] dark:bg-[#e5a13a]/25 dark:text-[#f5cd85]' },
  rose: { solid: PALETTE.rose, chip: 'bg-[#e0607e]/10 text-[#cc3d62] dark:bg-[#e0607e]/25 dark:text-[#f5a3b7]' },
};

/**
 * Dashboard figure tile. tone: purple | teal | sky | amber | rose.
 *   ring   0–100 → a progress ring replaces the icon   spark  [numbers] → a trend line under the figure
 */
export const KpiTile = ({ title, value, subtitle, icon: Icon, tone = 'purple', onClick, badge, spark, ring, ringLabel }) => {
  const t = TONES[tone] || TONES.purple;
  const interactive = typeof onClick === 'function';
  return (
    <div
      onClick={onClick}
      onKeyDown={interactive ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      className={`group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition-all duration-300 dark:border-slate-800 dark:bg-slate-900 sm:p-5 ${interactive ? 'cursor-pointer hover:-translate-y-0.5 hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6b5bd2]' : ''}`}
    >
      <div className="relative flex items-start justify-between gap-3">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{title}</p>
        {(ring != null || Icon) && (
          // the soft colour halo sits centred behind the icon / ring (it used to be pinned to the card's
          // corner, so it showed up off to the top-right of the icon and got cut by the card edge)
          <div className="relative shrink-0">
            <span className="pointer-events-none absolute -inset-3 rounded-full opacity-[0.12]" style={{ background: t.solid }} aria-hidden="true" />
            {ring != null ? (
              <ProgressRing percent={ring} color={t.solid} label={ringLabel} />
            ) : (
              <span className={`relative flex h-10 w-10 items-center justify-center rounded-xl transition-transform duration-300 group-hover:scale-110 ${t.chip}`}>
                <Icon className="h-5 w-5" />
              </span>
            )}
          </div>
        )}
      </div>
      <div className="relative -mt-1 flex items-baseline gap-2">
        <h3 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white sm:text-[28px]">{value}</h3>
        {badge && <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${t.chip}`}>{badge}</span>}
      </div>
      {subtitle && <p className="relative mt-1 text-[11px] text-slate-500 dark:text-slate-400">{subtitle}</p>}
      {spark && <Sparkline values={spark} color={t.solid} />}
    </div>
  );
};

export default KpiTile;
