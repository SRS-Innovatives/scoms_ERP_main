import React from 'react';

/**
 * How many school days a student's leave takes — Sundays and the school's holidays are not counted
 * (shared/academic/offDays.js: the server sends schoolDays + skipped [{ date, label }] with each leave).
 * Used on the Staff and Institute Admin leave screens. Without schoolDays (an older server) it falls back to
 * the calendar days.
 */
const dayMonth = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "Sun 22 Dec" for a Sunday, "Christmas (25 Dec)" for a holiday */
const skippedLabel = (s) => (s.label === 'Sunday' ? `Sun ${dayMonth(s.date)}` : `${s.label} (${dayMonth(s.date)})`);

export const calendarDays = (start, end) => Math.round((new Date(String(end).slice(0, 10)) - new Date(String(start).slice(0, 10))) / 86_400_000) + 1;

export function SchoolDays({ leave, compact = false }) {
  const n = typeof leave?.schoolDays === 'number' ? leave.schoolDays : null;
  if (n === null) {
    const d = calendarDays(leave.startDate, leave.endDate);
    return <span>{d} day{d === 1 ? '' : 's'}</span>;
  }
  const skipped = leave.skipped || [];
  const all = skipped.map(skippedLabel).join(', ');
  return (
    <span title={skipped.length ? `Not counted: ${all}` : undefined}>
      <b className="font-semibold text-slate-700 dark:text-slate-200">{n} school day{n === 1 ? '' : 's'}</b>
      {skipped.length > 0 && (
        <span className="block text-[10px] text-slate-400">
          skips {compact && skipped.length > 2 ? `${skipped.slice(0, 2).map(skippedLabel).join(', ')} +${skipped.length - 2}` : all}
        </span>
      )}
    </span>
  );
}

export default SchoolDays;
