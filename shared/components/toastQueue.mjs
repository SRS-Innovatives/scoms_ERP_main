/**
 * The list behind every web portal's pop-up messages (ToastStack.jsx). Kept apart from the component so tests
 * can check it without a browser.
 */

/** how long each message stays (ms) — success and error alike; the countdown pauses under the mouse */
export const TOAST_MS = 5000;
/** at most this many on screen; a new one pushes out the oldest */
export const MAX_TOASTS = 5;

/**
 * prev + one new message. The same message again while it is still showing does not stack a second copy: the
 * first one counts it (×2) and starts its 5 seconds again (`seen` changes).
 */
export const nextToasts = (prev, { message, type, title }, now = Date.now() + Math.random()) => {
  const same = prev.find((t) => t.type === type && t.message === message && t.title === title);
  if (same) return prev.map((t) => (t === same ? { ...t, count: (t.count || 1) + 1, seen: now } : t));
  return [...prev.slice(-(MAX_TOASTS - 1)), { id: now, seen: now, count: 1, message, type, title }];
};
