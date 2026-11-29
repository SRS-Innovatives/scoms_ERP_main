# Checks and alerts — knowing when something is wrong

Three safety nets, from "before it ships" to "while it runs":

| | What it tells you | Where |
|---|---|---|
| **1. CI** | "This change would break something" — before you deploy | GitHub → Actions → *CI* |
| **2. Error alerts** | "A user just hit a server error" — within seconds | your chat / email |
| **3. Uptime check** | "A server is down or its database is not answering" | GitHub → Actions → *Uptime check* |

---

## 1. CI — `.github/workflows/ci.yml`

Runs on every push to `main` / `feature/**` and every pull request. Needs **no setup and no secrets**.

* **Backend job** — builds a brand-new empty Postgres database from `prisma/migrations`, checks the
  migrations produce *exactly* `prisma/schema.prisma`, loads the demo seed data, runs `npm test`.
  This is what catches "I changed the schema but forgot the migration" and "a migration is broken".
* **Portal jobs** (Super Admin, Institute Admin, Staff, Student) — *no undefined names* (a missing
  import builds fine, then crashes in the browser) and a production build.

A green tick means safe to deploy. A red cross: open the run, click the failed step, read the message.
Tip: GitHub → Settings → Branches → require the *CI* checks before merging into `main`.

Run the same checks on your computer: `npm test`, and in a portal folder `npm run lint:undef && npm run build`.

> When you add a **new test file**, add it to the `test` script in `package.json` — CI only runs what is listed there.

---

## 2. Error alerts

When a request ends in a **server error** (HTTP 500 / 503) or a server **crashes**, a short message is sent:

```
🔴 SCOMS server error — scoms-erp-main-2 (production)
POST /api/v1/admin/students/admission → 500
Invalid `prisma.auditLog.create()` invocation … Transaction already closed: … 5175 ms passed
   at createStudentAdmission (IntituteAdmin_Backend/src/controllers/studentController.js:331:20)
first time in this period · institution 89e3ce5b · 2026-11-26 15:31 UTC
```

* Wrong input from a user (4xx — "name is required", duplicate roll number …) **never** alerts.
* The same problem alerts **once per 15 minutes**; repeats are counted in the next message.
  At most 20 alerts per hour per server — a broken screen cannot flood you.
* Never included: passwords, tokens, request bodies, query strings, e-mail addresses, phone numbers,
  database addresses. Only the route (ids replaced by `:id`), the error, and 3 lines of our own code.
* In production each alert is also saved as a `SERVER_ERROR` entry in the platform audit log (Super Admin only).
* An alert can never slow down or fail a request.

### Turn it on (on each Render service — environment variables)

| Variable | Value |
|---|---|
| `ALERT_WEBHOOK_URL` | an incoming-webhook address (below) |
| `ALERT_EMAIL_TO` | optional — your address(es), comma separated. Uses the existing `SMTP_*` settings |

**Getting a webhook address** (pick one — 2 minutes):
* **Slack** — api.slack.com/apps → Create app → Incoming Webhooks → Add to a channel → copy the URL.
* **Discord** — channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL.
* **Telegram** — talk to @BotFather → `/newbot` (gives a token); add the bot to a chat; the address is
  `https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<CHAT_ID>`.
* **Microsoft Teams / Google Chat** — channel → Connectors / Webhooks → copy the URL.

**Check it works** (sends one clearly-marked test message, nothing is wrong):

```
ALERT_WEBHOOK_URL="https://…" npm run alerts:test
```

Optional knobs: `ALERT_COOLDOWN_MINUTES` (15), `ALERT_MAX_PER_HOUR` (20), `ALERT_PERSIST=off` (don't save to the audit log).

### The health address

`GET /health` always answers 200 (Render's own check uses it — a short database hiccup must not make
Render restart the service); read `status` in the JSON. `GET /health?strict=1` answers **503** when the
database is down — use that one in any uptime monitor. `slow: true` means the database answered, but slowly.

---

## 3. Uptime check — `.github/workflows/uptime.yml`

Goes red (GitHub e-mails you; optionally posts to the same webhook) when a service does not answer, its
database is down, or the database takes more than 6 s. This is the alert for "the server is **down**",
which the server cannot send itself.

**It is OFF by default.** On Render's free plan every check wakes a sleeping service, and a check every
30 minutes would keep four services awake about half the time — enough to use up the free instance hours.
Turn it on when the services are on a paid always-on plan:

GitHub → Settings → Secrets and variables → Actions → **Variables** → New repository variable

| Variable / secret | Meaning |
|---|---|
| `UPTIME_CHECK_ENABLED` = `true` | switches the 30-minute schedule on |
| `UPTIME_URLS` | the service addresses, separated by spaces (default: the four current `scoms-erp-main…onrender.com`) |
| `UPTIME_SLOW_MS` | "database too slow" limit (default 6000) |
| secret `ALERT_WEBHOOK_URL` | also post failures to this webhook |

You can run it any time by hand: Actions → *Uptime check* → Run workflow.

Free alternative that needs no GitHub: UptimeRobot / Better Stack — monitor `https://<service>/health?strict=1`,
alert on "not 200".

---

## After you move the servers (new Render services)

1. Set `ALERT_WEBHOOK_URL` (and `ALERT_EMAIL_TO`) on **every** new service — environment variables are per service.
2. Update the repository variable `UPTIME_URLS` with the new addresses.
3. Run `npm run alerts:test` once to confirm the chat receives messages.
