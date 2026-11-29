/** Local-date helpers (never `toISOString().slice(0, 10)` — that is the UTC date, which is
 * yesterday for the first hours of an Indian morning). */

const pad = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD for the phone's local calendar date. */
export const localDateKey = (d: Date = new Date()): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Whole calendar days from today to `iso` (0 = today, -1 = yesterday, 1 = tomorrow). */
export function daysFromToday(iso: string): number {
  const d = new Date(iso);
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const now = new Date();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((a - b) / 86_400_000);
}

export const shortDate = (iso: string): string => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
export const longDate = (iso: string): string => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const clock = (iso: string): string => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/** "just now", "5 min ago", "3 h ago", "Yesterday", or the short date. */
export function timeAgo(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24 && daysFromToday(iso) === 0) return `${Math.floor(mins / 60)} h ago`;
  if (daysFromToday(iso) === -1) return 'Yesterday';
  return shortDate(iso);
}

/**
 * Typed day entry "DD-MM-YYYY" (also "/" or ".") → { day: "YYYY-MM-DD" }, or { error } with a message
 * for the field. Rejects impossible dates (31-02-2026) and dates after today.
 */
export function parseDayMonthYear(input: string): { day: string } | { error: string } {
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(input.trim());
  if (!m) return { error: 'Enter the date as DD-MM-YYYY, e.g. 14-08-2026' };
  const [dd, mm, yyyy] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(yyyy, mm - 1, dd);
  if (d.getFullYear() !== yyyy || d.getMonth() !== mm - 1 || d.getDate() !== dd) return { error: 'That date does not exist' };
  const day = `${yyyy}-${pad(mm)}-${pad(dd)}`;
  if (day > localDateKey()) return { error: 'The date cannot be in the future' };
  return { day };
}

/** "14:30" → "2:30 PM". Anything that is not HH:MM is returned as it came. */
export function timeLabel(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return hhmm;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
}
