/**
 * "Remember me" on the web portals' login page.
 *
 *   Ticked    → you stay signed in on this device (the session lasts as long as the server allows: 7 days, minus
 *               the admin portals' 30-minute inactivity sign-out), and your sign-in ID is remembered so next time
 *               only the password is typed.
 *   Unticked  → the session ends when the browser is closed, and no ID is remembered. For a shared computer.
 *
 * "Ends when the browser is closed" cannot use sessionStorage (it belongs to ONE tab — opening the app in a new
 * tab would sign you out). A cookie with no expiry is shared by every tab and is dropped by the browser when it
 * closes, so: at login a session cookie is set; at every start of a portal, if the login was "this browser only"
 * and the cookie is gone, the browser was closed — the stored sign-in is cleared (sessionScopeBoot.mjs does this
 * before anything reads it).
 *
 * Plain ES module (no React) so it can be tested in Node.
 */

export const AUTH_KEYS = [
  'scoms_access_token', 'scoms_refresh_token', 'scoms_user', 'scoms_current_role',
  'scoms_superadmin_token', 'scoms_superadmin_user',
  'scoms_admin_token', 'scoms_admin_user',
  'scoms_staff_token', 'scoms_staff_user',
  'scoms_student_token', 'scoms_student_user',
];

const SCOPE_KEY = 'scoms_session_scope'; // 'device' | 'browser'
const COOKIE = 'scoms_browser_session';
const ID_KEY = (portal) => `scoms_remember_id:${portal}`;
const ENDED_REASON = 'You were signed out because the browser was closed. Tick “Remember me” to stay signed in on this device.';

const store = (kind) => { try { return globalThis[kind] || null; } catch { return null; } };
const read = (kind, key) => { try { return store(kind)?.getItem(key) ?? null; } catch { return null; } };
const write = (kind, key, value) => { try { store(kind)?.setItem(key, value); } catch { /* storage blocked */ } };
const remove = (kind, key) => { try { store(kind)?.removeItem(key); } catch { /* storage blocked */ } };

const hasCookie = () => {
  try { return String(globalThis.document?.cookie || '').split(';').some((c) => c.trim().startsWith(`${COOKIE}=`)); } catch { return false; }
};
const setCookie = () => {
  try {
    const secure = globalThis.location?.protocol === 'https:' ? '; Secure' : '';
    globalThis.document.cookie = `${COOKIE}=1; path=/; SameSite=Lax${secure}`; // no expiry = ends with the browser
  } catch { /* cookies blocked */ }
};

/** The sign-in ID remembered on this device for a portal (or ''). */
export const getRememberedId = (portal) => read('localStorage', ID_KEY(portal)) || '';

/** Call right after a successful login (when the session has been stored). */
export const applySessionChoice = (portal, { remember, identifier }) => {
  if (remember && identifier) write('localStorage', ID_KEY(portal), identifier);
  else remove('localStorage', ID_KEY(portal));

  if (remember) {
    write('localStorage', SCOPE_KEY, 'device');
    return 'device';
  }
  setCookie();
  // if cookies are blocked, "until the browser closes" cannot be enforced — keep the person signed in rather than
  // signing them out on every page load
  if (!hasCookie()) {
    write('localStorage', SCOPE_KEY, 'device');
    return 'device';
  }
  write('localStorage', SCOPE_KEY, 'browser');
  return 'browser';
};

/**
 * Run when a portal starts. If the last login was "this browser only" and the browser has been closed since, the
 * stored sign-in is removed. Returns true when it ended a session.
 */
export const enforceSessionScope = () => {
  if (read('localStorage', SCOPE_KEY) !== 'browser') return false;
  if (hasCookie()) return false; // same browser session (another tab, a reload)
  AUTH_KEYS.forEach((k) => remove('localStorage', k));
  remove('localStorage', SCOPE_KEY);
  write('sessionStorage', 'scoms_signed_out_reason', ENDED_REASON);
  return true;
};
