# Web login page

One shared page, `shared/components/UnifiedLoginPage.jsx`, serves all four portals (`/super-admin/login`, `/admin/login`, `/staff/login`, `/student/login`). Each portal's `LoginPage.jsx` passes its own `defaultRole`, so **the page always signs in to the portal you are on — there is no portal picker**. (To reach another portal, open its own address.)

## Alerts
Every alert goes through **react-toastify** (one `ToastContainer`, inside the page): a new alert replaces the last so wrong passwords never stack; network failures say "Can't reach the server" instead of "Failed to fetch"; the "you were signed out…" reason shows once as an info toast. Empty fields get an inline message under the field (and focus moves to it). `react-toastify` is a dependency of each portal and is aliased in each `vite.config.js` (the shared file imports it from the portal's own `node_modules`, like `lucide-react`).

## Remember me
`shared/components/rememberSession.mjs`

| | Ticked | Unticked (default on a device that has not remembered an ID) |
|---|---|---|
| Sign-in | stays on this device (server session: 7 days; admin portals still sign out after 30 min idle) | ends when the **browser** is closed |
| Sign-in ID | remembered per portal, pre-filled next time (focus goes to the password) | not kept; one remembered before is forgotten |

How "ends when the browser closes" works: at login a session cookie (no expiry) is set; every portal imports `sessionScopeBoot.mjs` **first** in `main.jsx`, and if the last login was "this browser only" and the cookie is gone, the stored sign-in (`AUTH_KEYS`) is cleared before anything reads it. A cookie is used, not `sessionStorage`, because `sessionStorage` belongs to one tab — a second tab or a reload would sign you out. If cookies are blocked it falls back to "stay signed in" rather than signing you out on every page load. Someone already signed in before this existed has no scope stored and is untouched. Tests: `test/rememberSession.test.js`.

## Unchanged
The 6-digit login-code step and the "choose your own password" step (temporary passwords) work as before; they are restyled and use toasts. A portal can still refuse an account (e.g. a student on the Super Admin site) — then nothing of the sign-in is kept and no success message shows.
