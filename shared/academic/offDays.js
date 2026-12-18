/**
 * School off days — when nobody comes to school: every Sunday, and every day of a HOLIDAY in the school's
 * Academic Calendar (Institute Admin → Academic Calendar). The same rule attendance already uses
 * (Staff_backend attendanceController: Sunday or a holiday = no attendance to mark).
 *
 * Used by student leave: the leave form greys these days out and counts only school days, and the server
 * refuses a leave that starts on one, or that has no school day in it.
 *
 * Days are calendar dates 'YYYY-MM-DD' (a date like '2026-12-13' is midnight UTC on the server, so its UTC
 * weekday is the school's weekday).
 */

const DAY_MS = 86_400_000;

/** '2026-12-13' (or a Date) → '2026-12-13' */
const dayKey = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const toDay = (s) => new Date(`${dayKey(s)}T00:00:00.000Z`);

/** every calendar date from..to (inclusive) as 'YYYY-MM-DD' */
const eachDay = (from, to) => {
  const out = [];
  for (let t = toDay(from).getTime(), end = toDay(to).getTime(); t <= end; t += DAY_MS) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};

/**
 * The off days between from and to (inclusive) → Map 'YYYY-MM-DD' → label ('Sunday', or the holiday's title).
 * A holiday on a Sunday is shown by its name.
 */
const offDaysBetween = async (db, institutionId, from, to) => {
  const start = toDay(from);
  const end = toDay(to);
  const holidays = await db.academicCalendarEvent.findMany({
    where: {
      institutionId,
      eventType: 'HOLIDAY',
      startDate: { lte: end },
      OR: [{ endDate: null, startDate: { gte: start } }, { endDate: { gte: start } }],
    },
    select: { title: true, startDate: true, endDate: true },
    orderBy: { startDate: 'asc' },
  });
  const off = new Map();
  for (const day of eachDay(start, end)) if (toDay(day).getUTCDay() === 0) off.set(day, 'Sunday');
  for (const h of holidays) {
    for (const day of eachDay(h.startDate, h.endDate || h.startDate)) {
      if (day >= dayKey(start) && day <= dayKey(end)) off.set(day, h.title || 'Holiday');
    }
  }
  return off;
};

/** school days in start..end (inclusive), given the off days Map */
const schoolDaysIn = (start, end, off) => eachDay(start, end).filter((d) => !off.has(d)).length;

/**
 * Adds schoolDays + skipped ([{ date, label }] — the Sundays / holidays inside) to each leave of a list.
 * ONE holiday query for the whole list (earliest start → latest end), whatever its size. Mutates and returns it.
 */
const withSchoolDays = async (db, institutionId, leaves) => {
  const list = (leaves || []).filter((l) => l?.startDate && l?.endDate);
  if (!list.length) return leaves;
  const keys = list.flatMap((l) => [dayKey(l.startDate), dayKey(l.endDate)]).sort();
  const off = await offDaysBetween(db, institutionId, keys[0], keys[keys.length - 1]);
  for (const l of list) {
    const days = eachDay(l.startDate, l.endDate);
    l.schoolDays = days.filter((d) => !off.has(d)).length;
    l.skipped = days.filter((d) => off.has(d)).map((d) => ({ date: d, label: off.get(d) }));
  }
  return leaves;
};

/** "21 Dec – 24 Dec 2026 (2 school days)" for one leave — used in the decision notifications */
const leaveDaysText = async (db, institutionId, startDate, endDate) => {
  const fmt = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const leave = { startDate, endDate };
  await withSchoolDays(db, institutionId, [leave]).catch(() => {});
  const range = dayKey(startDate) === dayKey(endDate) ? fmt(startDate) : `${fmt(startDate)} – ${fmt(endDate)}`;
  return leave.schoolDays === undefined ? range : `${range} (${leave.schoolDays} school day${leave.schoolDays === 1 ? '' : 's'})`;
};

module.exports = { offDaysBetween, schoolDaysIn, eachDay, dayKey, withSchoolDays, leaveDaysText };
