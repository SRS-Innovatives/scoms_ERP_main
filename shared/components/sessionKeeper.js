/**
 * Web portals: keep a signed-in person signed in quietly, and sign an idle admin out.
 *
 * renewAccessToken — the login token is short-lived (JWT_ACCESS_EXPIRES, e.g. 30m). When the server answers 401,
 *   the portal swaps the "keep me signed in" token (scoms_refresh_token) for a new pair and repeats the request
 *   once. One renewal at a time per tab; if another tab renewed first (the old token is then used up), this tab
 *   takes the new token that tab stored instead of signing out.
 *
 * startIdleSignOut — Super Admin / Institute Admin: after `minutes` without any activity (in ANY tab of the portal)
 *   the person is signed out; a warning shows one minute before.
 */
const REFRESH_KEY = 'scoms_refresh_token';
const inflight = new Map();

/** → the new access token, or null when the session really ended. */
export const renewAccessToken = ({ baseUrl, prefix, tokenKey }) => {
  if (inflight.has(tokenKey)) return inflight.get(tokenKey);
  const job = (async () => {
    const used = localStorage.getItem(REFRESH_KEY);
    if (!used) return null;
    try {
      const res = await fetch(`${baseUrl}${prefix}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: used }),
      });
      if (res.ok) {
        const { data } = await res.json();
        if (data?.accessToken && data?.refreshToken) {
          localStorage.setItem(tokenKey, data.accessToken);
          localStorage.setItem('scoms_access_token', data.accessToken);
          localStorage.setItem(REFRESH_KEY, data.refreshToken);
          return data.accessToken;
        }
      }
    } catch { /* network: fall through */ }
    // another tab may have renewed with the same token a moment ago — use its result
    const now = localStorage.getItem(REFRESH_KEY);
    return now && now !== used ? localStorage.getItem(tokenKey) : null;
  })().finally(() => inflight.delete(tokenKey));
  inflight.set(tokenKey, job);
  return job;
};

const ACTIVITY_KEY = 'scoms_last_activity';
const EVENTS = ['mousedown', 'keydown', 'scroll', 'touchstart', 'mousemove'];

/**
 * Signs out after `minutes` of no activity in any tab. onWarn(secondsLeft | null) shows / hides the warning.
 * onSignOut() does the sign-out. Returns a function that stops the watcher.
 */
export const startIdleSignOut = ({ minutes = 30, onWarn, onSignOut }) => {
  const limit = minutes * 60 * 1000;
  let lastWrite = 0;
  const mark = () => {
    const now = Date.now();
    if (now - lastWrite > 5000) { lastWrite = now; try { localStorage.setItem(ACTIVITY_KEY, String(now)); } catch { /* private mode */ } }
  };
  mark();
  EVENTS.forEach((e) => window.addEventListener(e, mark, { passive: true }));
  let warned = false;
  const timer = setInterval(() => {
    const last = Number(localStorage.getItem(ACTIVITY_KEY) || Date.now());
    const left = limit - (Date.now() - last);
    if (left <= 0) { clearInterval(timer); onSignOut(); return; }
    if (left <= 60000) { warned = true; onWarn?.(Math.ceil(left / 1000)); } else if (warned) { warned = false; onWarn?.(null); }
  }, 1000);
  return () => { clearInterval(timer); EVENTS.forEach((e) => window.removeEventListener(e, mark)); };
};
