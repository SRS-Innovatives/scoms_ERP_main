# Web login in secure cookies — to do once SCOMS has its own domain

**Why not now:** the portals are on `*.vercel.app` and the API on `*.onrender.com` — two different sites. A login cookie
set by the API would be a *third-party* cookie for the portals: Safari (every iPhone) already blocks those and Chrome
is restricting them, so people could not stay signed in. With one domain for both, the cookie is first-party and works
everywhere.

**Until then** the web login token sits in browser storage, protected by: 30-minute tokens with quiet renewal
(set `JWT_ACCESS_EXPIRES=30m` on Render), idle sign-out on the admin portals, sessions that can be revoked, and a
Content-Security-Policy against injected scripts (`vercel.json` — switch it from report-only to enforced once the live
console shows no reports).

## When the domain is ready

1. **DNS** (e.g. you own `scoms.in`):
   - `app.scoms.in` → Vercel (the 4 portals) — Vercel → Project → Domains.
   - `api.scoms.in` → Render (the API) — Render → Service → Custom domains.
   Both get HTTPS automatically.
2. **Settings**
   - Vercel: `VITE_*_API_URL=https://api.scoms.in` (all four), redeploy.
   - Render: `CORS_ORIGINS=https://app.scoms.in`, `COOKIE_DOMAIN=.scoms.in`.
3. **Code** (≈3 days, ask Claude: "do the secure cookie login now — the domain is app/api.scoms.in"):
   - server: on login / renewal set the refresh token as a cookie — `HttpOnly; Secure; SameSite=Lax; Domain=.scoms.in;
     Path=/api/v1/<portal>/auth` — and stop returning it in the response body; `/auth/refresh` and `/auth/logout` read
     it from the cookie; CORS with `credentials: true` for the portal origin only.
   - portals: keep the short access token in memory (not localStorage); `fetch(..., { credentials: 'include' })`;
     `shared/components/sessionKeeper.js` renews from the cookie; remove `scoms_refresh_token` from localStorage.
   - CSRF: the cookie only reaches `/auth/refresh` and `/auth/logout`, and `SameSite=Lax` blocks cross-site POSTs;
     add an `Origin` header check on those two routes.
   - the mobile apps are not affected (they keep tokens in the phone's secure storage).
4. Test on an iPhone (Safari) and Android (Chrome): sign in, close the tab, come back next day, sign out everywhere.
