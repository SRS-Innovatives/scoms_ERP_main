# Moving SCOMS to DigitalOcean

Everything runs on DigitalOcean: one **App Platform** app plus one **Managed PostgreSQL** database, both in **Bangalore**.

```
your-domain.in ─► App Platform app "scoms" (1 vCPU / 1 GB)        ≈ $12 / month
                    /admin  /staff  /student  /super-admin   the 4 web portals
                    /api/…                                   the server (portals + both mobile apps)
                    scheduled SMS, fee reminders, reports     always on: no sleeping, no pinger
                         │ private connection
                  Managed PostgreSQL "scoms-db" (1 GB, daily backups)   ≈ $15 / month
```

**About $27 a month for everything.** No Vercel or Render is needed.

The settings for the app are in `.do/app.yaml`:
- **build:** the server, then the 4 portals (`scripts/build-web.mjs`);
- **run:** `node server/server.js`, which also serves the portals (`server/webApp.js`);
- **database migrations:** run before every deploy;
- **health check:** `/health`;
- **region and size:** Bangalore, 1 GB.

---

## 1. Create the database (5 minutes)

1. DigitalOcean → **Databases → Create Database Cluster**.
2. Choose **PostgreSQL** (the latest version), **Bangalore (BLR1)**, **Basic**, **1 GB RAM / 10 GB**, one node.
3. Name it exactly **`scoms-db`**. The app settings file looks for that name.
4. Wait until it says *Online*. Backups are daily and automatic.

## 2. Create the app (10 minutes)

1. **Apps → Create App**.
2. Connect **GitHub** and allow DigitalOcean to read `SRS-Innovatives/scoms_ERP_main`.
3. Choose **"Import from an app spec"** (or *Edit App Spec* during creation), and paste the contents of `.do/app.yaml`.
4. Check the plan shows **Bangalore** and the **1 vCPU / 1 GB** web service, then create the app.
5. **Before the first deploy finishes**, open **Settings → App-Level / Component Environment Variables** and fill in the secrets below. Then press **Deploy**.

### The secrets to fill in

| Setting | What to put |
|---|---|
| `JWT_ACCESS_SECRET` | A long random value (see below) |
| `JWT_REFRESH_SECRET` | **Another, different** long random value |
| `FIELD_ENCRYPTION_KEY` | Run `npm run security:new-key` on your computer. **Keep two offline copies**: without it, encrypted student data can't be read. |
| `SMS_API_KEY` | Your Fast2SMS key (top up at least ₹100 first, or every SMS is refused) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` / `SMTP_FROM` | `smtp.resend.com` / `465` / `resend` / your Resend API key / `SCOMS <noreply@your-domain.in>` (once the domain is verified in Resend) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | For phone notifications (optional for a demo) |
| `ALERT_EMAIL_TO` | Your email, for server error alerts (optional) |

To make each random secret, run this on your computer and paste what it prints:

```
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

**The server refuses to start** if a secret is still `CHANGE_ME`, shorter than 32 characters, or the same for both. That's on purpose: a weak secret would let anyone forge a login.

Tick **Encrypt** for every secret.

## 3. Load the demo school (one time)

When the first deploy is green, open the app → **Console** (the `scoms` component) and run:

```
npm run prisma:seed
```

This creates the demo school, plans and demo logins. **The demo password is `Password@123`.** Change it, or delete the demo accounts, before any real school uses this database.

Then open `https://<your-app>.ondigitalocean.app/admin/login`, and `/staff/login`, `/student/login` and `/super-admin/login`.

## 4. Add your domain (when you have it)

1. App → **Settings → Domains → Add Domain**, e.g. `scoms.in` (or `app.scoms.in`).
2. Add the DNS records DigitalOcean shows at your domain registrar. HTTPS is set up for you.
3. Make it the **primary domain**, then press **Deploy** once. The portals are rebuilt with the new address (`${APP_URL}` in `.do/app.yaml`), and `CORS_ORIGINS` and `WEB_APP_URL` follow it.
4. **Mobile apps:** set `PRODUCTION_API_ORIGIN` to `https://your-domain.in` in **both** files, then rebuild both apps:
   - `scoms-app-staff/src/constants/config.ts`
   - `scoms-app-student/src/constants/config.ts`

   Today they point to two different Render servers.
5. **Email:** verify the domain in Resend (its SPF and DKIM records go into the same DNS page), then set `SMTP_FROM`.

## 5. After that

- **Every `git push` to `main` deploys automatically.** Migrations run first; if one fails, the old version keeps running.
- **Logs:** App → **Runtime Logs**. **Health:** `https://your-domain.in/health`.
- **To grow later:** upgrade the app (2 GB) and the database (2 GB) in a few clicks, with no rebuild.
- **Files:** uploaded files live in the database. When schools upload a lot, add DigitalOcean Spaces (about $5 a month).
- **Moving off Render and Vercel:** keep them running until the DigitalOcean site is checked, then delete them.

## Locally

`node scripts/build-web.mjs`, then `node server/server.js`, serves the portals at `http://localhost:5000/admin/login` and the rest, the same way as on DigitalOcean. Set `SCOMS_API_URL=http://localhost:5000` for the build. Without `dist-web/`, the server is API-only, as before.
