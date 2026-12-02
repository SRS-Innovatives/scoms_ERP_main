/**
 * A small, dependency-free cron engine for the automated messages (shared/automation).
 *
 *   parseCron("0 11 * * 1-6")          → parsed fields, or throws CronError with a message a person can act on
 *   nextRun(["0 11 * * 1-6"], after, tz) → the first moment AFTER `after` that matches, as a real Date (UTC)
 *   describeCron("0 11 * * 1-6")         → "At 11:00, Monday to Saturday"
 *
 * Standard 5 fields: minute hour day-of-month month day-of-week, with *, lists (1,3), ranges (1-5), steps
 * (*\/15, 8-18/2) and names (JAN, MON). Day-of-week 0 or 7 = Sunday. As in classic cron, when BOTH day fields are
 * restricted a day matches if EITHER does.
 *
 * Times are wall-clock times in the schedule's time zone (default India). Time-zone offsets come from Intl, so a
 * zone with daylight saving works too: a time that does not exist that day (the hour skipped in spring) is skipped.
 */

class CronError extends Error {}

const FIELDS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12, names: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], base: 1 },
  { name: 'day of week', min: 0, max: 7, names: ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'], base: 0 },
];

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const toNumber = (token, field) => {
  const t = token.toUpperCase();
  if (field.names && field.names.includes(t)) return field.names.indexOf(t) + field.base;
  if (!/^\d+$/.test(t)) throw new CronError(`"${token}" is not a valid ${field.name}`);
  const n = Number(t);
  if (n < field.min || n > field.max) throw new CronError(`${field.name} must be between ${field.min} and ${field.max} (got ${n})`);
  return n;
};

const parseField = (text, field) => {
  const values = new Set();
  for (const part of text.split(',')) {
    if (!part) throw new CronError(`The ${field.name} field has an empty item`);
    const [rangePart, stepPart] = part.split('/');
    let step = 1;
    if (stepPart !== undefined) {
      if (!/^\d+$/.test(stepPart) || Number(stepPart) < 1) throw new CronError(`"${stepPart}" is not a valid step in the ${field.name} field`);
      step = Number(stepPart);
    }
    let lo;
    let hi;
    if (rangePart === '*') {
      lo = field.min;
      hi = field.name === 'day of week' ? 6 : field.max;
    } else if (rangePart.includes('-')) {
      const [a, b] = rangePart.split('-');
      lo = toNumber(a, field);
      hi = toNumber(b, field);
      if (lo > hi) throw new CronError(`The range ${rangePart} in the ${field.name} field goes backwards`);
    } else {
      lo = toNumber(rangePart, field);
      hi = stepPart !== undefined ? (field.name === 'day of week' ? 6 : field.max) : lo; // "5/10" = from 5, every 10
    }
    for (let v = lo; v <= hi; v += step) values.add(field.name === 'day of week' && v === 7 ? 0 : v);
  }
  return values;
};

/** Parses a 5-field cron expression; throws CronError with a readable reason. */
const parseCron = (expr) => {
  const parts = String(expr || '').trim().split(/\s+/);
  if (parts.length !== 5) throw new CronError('A cron expression has 5 parts: minute hour day-of-month month day-of-week (e.g. "0 11 * * 1-6")');
  const [minute, hour, dom, month, dow] = parts.map((p, i) => parseField(p, FIELDS[i]));
  return {
    minute: [...minute].sort((a, b) => a - b),
    hour: [...hour].sort((a, b) => a - b),
    dom,
    month,
    dow,
    domRestricted: parts[2] !== '*',
    dowRestricted: parts[4] !== '*',
    source: parts.join(' '),
  };
};

// ---------------------------------------------------------------- time zones

const formatters = new Map();
const formatterFor = (tz) => {
  if (!formatters.has(tz)) {
    formatters.set(tz, new Intl.DateTimeFormat('en-US', {
      timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
    }));
  }
  return formatters.get(tz);
};

/** Is this a time zone the platform can use? ("Asia/Kolkata", "UTC", …) */
const isValidTimeZone = (tz) => {
  try { formatterFor(tz); return typeof tz === 'string' && tz.length > 0; } catch { return false; }
};

/** The wall-clock parts of an instant in a time zone. */
const localParts = (ms, tz) => {
  const p = Object.fromEntries(formatterFor(tz).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour), mi: Number(p.minute) };
};

/** How far the zone is ahead of UTC at that instant, in ms. */
const offsetAt = (ms, tz) => {
  const l = localParts(ms, tz);
  return Date.UTC(l.y, l.m - 1, l.d, l.h, l.mi) - Math.floor(ms / 60000) * 60000;
};

/** The instant at which the zone's clock shows y-m-d h:mi — or null if that wall time does not exist (DST gap). */
const zonedToUtc = (y, m, d, h, mi, tz) => {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - offsetAt(guess, tz);
  const second = offsetAt(t, tz);
  if (second !== guess - t) t = guess - second;
  const l = localParts(t, tz);
  return l.y === y && l.m === m && l.d === d && l.h === h && l.mi === mi ? new Date(t) : null;
};

/** "YYYY-MM-DD" of an instant in a time zone — a school's "today". */
const localDayKey = (date = new Date(), tz = 'Asia/Kolkata') => {
  const l = localParts(date.getTime(), tz);
  return `${l.y}-${String(l.m).padStart(2, '0')}-${String(l.d).padStart(2, '0')}`;
};

// ---------------------------------------------------------------- next run

const MAX_DAYS_AHEAD = 4 * 366 + 1; // "29 Feb" style schedules can be years apart

const dayMatches = (c, dom, dow, month) => {
  if (!c.month.has(month)) return false;
  if (c.domRestricted && c.dowRestricted) return c.dom.has(dom) || c.dow.has(dow);
  if (c.domRestricted) return c.dom.has(dom);
  if (c.dowRestricted) return c.dow.has(dow);
  return true;
};

const nextRunOne = (c, after, tz) => {
  const startMs = Math.floor(after.getTime() / 60000) * 60000 + 60000; // strictly after, on a whole minute
  const s = localParts(startMs, tz);
  for (let offset = 0; offset < MAX_DAYS_AHEAD; offset += 1) {
    const day = new Date(Date.UTC(s.y, s.m - 1, s.d + offset));
    const Y = day.getUTCFullYear();
    const M = day.getUTCMonth() + 1;
    const D = day.getUTCDate();
    if (!dayMatches(c, D, day.getUTCDay(), M)) continue;
    for (const h of c.hour) {
      if (offset === 0 && h < s.h) continue;
      for (const mi of c.minute) {
        if (offset === 0 && h === s.h && mi < s.mi) continue;
        const at = zonedToUtc(Y, M, D, h, mi, tz);
        if (at && at.getTime() >= startMs) return at;
      }
    }
  }
  return null;
};

/** The earliest run after `after` across several expressions (a schedule with two times is two expressions). */
const nextRun = (expressions, after = new Date(), tz = 'Asia/Kolkata') => {
  let best = null;
  for (const e of expressions) {
    const at = nextRunOne(typeof e === 'string' ? parseCron(e) : e, after, tz);
    if (at && (!best || at < best)) best = at;
  }
  return best;
};

/** How many times the expressions would run in the next `days` days — to refuse "every minute" schedules. */
const runsIn = (expressions, days, from = new Date(), tz = 'Asia/Kolkata', cap = 10000) => {
  const parsed = expressions.map((e) => (typeof e === 'string' ? parseCron(e) : e));
  const end = from.getTime() + days * 86400000;
  let count = 0;
  let cursor = from;
  while (count < cap) {
    const at = nextRun(parsed, cursor, tz);
    if (!at || at.getTime() > end) break;
    count += 1;
    cursor = at;
  }
  return count;
};

// ---------------------------------------------------------------- in words

const hhmm = (h, mi) => `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;

const describeDays = (dowSet) => {
  const days = [...dowSet].sort((a, b) => a - b);
  if (days.length === 7) return 'every day';
  const key = days.join(',');
  if (key === '1,2,3,4,5') return 'Monday to Friday';
  if (key === '1,2,3,4,5,6') return 'Monday to Saturday';
  if (key === '0,6') return 'on weekends';
  return `on ${days.map((d) => DAY_NAMES[d]).join(', ')}`;
};

/** "At 11:00 and 15:30, Monday to Saturday" — or a plain fallback for unusual expressions. */
const describeCron = (expr) => {
  const c = typeof expr === 'string' ? parseCron(expr) : expr;
  const everyMonthDay = !c.domRestricted && c.month.size === 12;
  const times = c.hour.flatMap((h) => c.minute.map((mi) => hhmm(h, mi)));
  if (everyMonthDay && times.length <= 6) {
    const list = times.length === 1 ? times[0] : `${times.slice(0, -1).join(', ')} and ${times[times.length - 1]}`;
    return `At ${list}, ${describeDays(c.dowRestricted ? c.dow : new Set([0, 1, 2, 3, 4, 5, 6]))}`;
  }
  return `Custom schedule (${c.source})`;
};

module.exports = { parseCron, nextRun, runsIn, describeCron, describeDays, zonedToUtc, localDayKey, localParts, isValidTimeZone, CronError, DAY_NAMES };
