import React, { useEffect, useId, useRef, useState } from 'react';
import { PALETTE } from './palette';

/**
 * Line chart with a soft area fill, round white markers and light grid lines — drawn in plain
 * SVG (no chart library), responsive, light / dark aware, with a hover / tap tooltip.
 *
 *   data    [{ label, value, hint? }]  oldest → newest (hint = second line of the tooltip)
 *   max     top of the scale (e.g. 100 for percentages); omitted → a "nice" top for the data
 *   format  (value) => text for the axis and tooltip
 */
const PAD = { l: 46, r: 18, t: 18, b: 36 };
const INSET = 26; // first / last point sit a little inside the plot, like the reference design

const niceStep = (rough) => {
  const pow = 10 ** Math.floor(Math.log10(rough || 1));
  const f = rough / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
};

export const AreaLineChart = ({
  title,
  subtitle,
  data = [],
  max,
  ticks = 4,
  color = PALETTE.purple,
  format = (v) => String(v),
  emptyText = 'No data yet',
}) => {
  const gradientId = `area-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [hover, setHover] = useState(null);
  // the drawing is laid out in the box's real pixel width, so labels keep their size on a phone
  const boxRef = useRef(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const measure = () => { const w = Math.round(el.getBoundingClientRect().width); if (w > 0) setWidth(w); };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const W = Math.max(280, width);
  const H = Math.round(Math.min(280, Math.max(210, W * 0.42)));
  const points = data.filter((d) => d && Number.isFinite(Number(d.value))).map((d) => ({ ...d, value: Number(d.value) }));
  const n = points.length;

  const dataMax = Math.max(0, ...points.map((p) => p.value));
  const step = max != null ? max / ticks : niceStep((dataMax || 1) / ticks);
  const yMax = max != null ? max : step * ticks;
  const tickValues = Array.from({ length: ticks + 1 }, (_, i) => step * i);

  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;
  const baseY = PAD.t + plotH;
  const x = (i) => (n === 1 ? PAD.l + plotW / 2 : PAD.l + INSET + (i * (plotW - 2 * INSET)) / (n - 1));
  const y = (v) => PAD.t + plotH - (Math.min(Math.max(v, 0), yMax) / yMax) * plotH;

  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const area = n > 1 ? `${line} L${x(n - 1).toFixed(1)},${baseY} L${x(0).toFixed(1)},${baseY} Z` : '';
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 58)))); // ~58px per label
  const active = hover != null ? points[hover] : null;
  const tipLeft = active ? Math.min(88, Math.max(12, (x(hover) / W) * 100)) : 0;
  const tipTop = active ? (y(active.value) / H) * 100 : 0;

  return (
    <div ref={boxRef}>
      {(title || subtitle) && (
        <div className="mb-3">
          {title && <h3 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">{title}</h3>}
          {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
      )}

      {n === 0 ? (
        <div className="flex items-center justify-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-400 py-16">
          {emptyText}
        </div>
      ) : (
        <div className="relative" onMouseLeave={() => setHover(null)}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            width={W}
            height={H}
            className="block w-full select-none"
            role="img"
            aria-label={`${title || 'Chart'}: ${points.map((p) => `${p.label} ${format(p.value)}`).join(', ')}`}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity="0.28" />
                <stop offset="100%" stopColor={color} stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {tickValues.map((t) => (
              <g key={t}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="stroke-slate-200 dark:stroke-slate-800" strokeWidth="1" />
                <text x={PAD.l - 10} y={y(t) + 4} textAnchor="end" fontSize="11" className="fill-slate-400 dark:fill-slate-500">{format(t)}</text>
              </g>
            ))}

            {n > 1 && <path d={area} fill={`url(#${gradientId})`} />}
            {n > 1 && <path d={line} fill="none" stroke={color} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />}

            {hover != null && (
              <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={baseY} stroke={color} strokeOpacity="0.35" strokeDasharray="4 4" />
            )}

            {points.map((p, i) => (
              <circle
                key={i}
                cx={x(i)}
                cy={y(p.value)}
                r={hover === i ? 7 : 5.5}
                strokeWidth="3"
                stroke={color}
                className="fill-white dark:fill-slate-900 transition-all"
              />
            ))}

            {points.map((p, i) => (i % labelEvery === 0 ? (
              <text key={i} x={x(i)} y={H - 12} textAnchor="middle" fontSize="11.5" className="fill-slate-500 dark:fill-slate-400">{p.label}</text>
            ) : null))}

            {points.map((p, i) => (
              <rect
                key={i}
                x={x(i) - (n > 1 ? (plotW - 2 * INSET) / (n - 1) / 2 : 40)}
                y={PAD.t}
                width={n > 1 ? (plotW - 2 * INSET) / (n - 1) : 80}
                height={plotH + PAD.b}
                fill="transparent"
                tabIndex={0}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onClick={() => setHover(i)}
                onBlur={() => setHover(null)}
              />
            ))}
          </svg>

          {active && (
            <div
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-[135%] whitespace-nowrap rounded-xl bg-slate-900 px-3 py-2 text-white shadow-xl"
              style={{ left: `${tipLeft}%`, top: `${tipTop}%` }}
            >
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-300">{active.label}</p>
              <p className="text-sm font-extrabold">{format(active.value)}</p>
              {active.hint && <p className="text-[10px] text-slate-300">{active.hint}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default AreaLineChart;
