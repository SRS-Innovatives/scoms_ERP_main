/**
 * Calendar-day helpers for "YYYY-MM-DD" values sent by the apps.
 *
 * `new Date('2026-02-30')` is NOT an error in JavaScript — it quietly becomes 2 March — so
 * "is it a valid Date" cannot validate a day. isRealDay() round-trips it instead.
 */

/** Today's calendar date in India (YYYY-MM-DD), whatever timezone the server runs in. */
const indiaToday = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

/** True only for a day that exists on the calendar (2026-02-29 and 2026-04-31 are not). */
const isRealDay = (day) => {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const d = new Date(`${day}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day;
};

module.exports = { indiaToday, isRealDay };
