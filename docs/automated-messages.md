# Automated messages — each school's own schedule

Schools choose when their automatic messages go out. One school can text absent students' parents at 10:30.
Another can text them at 11:00 and again at 14:00. A third can text them the moment the teacher saves attendance.

| Message | Choices | Default |
|---|---|---|
| Absence SMS to parents | Immediately · at set times (up to 4 a day) · custom cron | **Immediately** (as before) |
| Fee reminders | Daily · weekly · custom cron (once a day) | 10:00 every day |
| Weekly "needs attention" digest | Once a week (one day, one time) | Monday 08:00 |
| Admission follow-up reminders | Daily · weekly · custom cron (once a day) | 09:00 every day |

Times are the school's local time; the default time zone is India (Asia/Kolkata).

## For the school (Institute Admin)

Go to **Settings → Automated Messages**. Each message has:
- an on/off switch;
- **When**: immediately, at set times, once a week, or custom (cron);
- **times** and **days**;
- a time-zone choice;
- **Next** and **Last** run, with the result;
- **History** (the last 30 runs: sent count, skipped, failed and why);
- **Run now**, to send it without waiting. Run now works once a minute at most.

### Absence SMS — the rules
- A parent gets **one absence SMS per child per day**, never one per period. This is true in every mode. It covers a second teacher, a later period, and a scheduled run after an immediate one.
- **Immediately:** the SMS goes when attendance is saved. This only happens for *today's* attendance; correcting an old day never texts a parent.
- **At a set time:** at that time, a parent is texted only if the child's **latest** record today is *Absent*. A child marked absent in period 1 but present in period 3 (arrived late) is not reported.
  - With two times (say 10:30 and 14:00), the second run only texts parents of children who were not already texted.
- If an SMS fails (gateway down, no credit), the child is not counted as "told". The next save or run tries again.
- **Settings → SMS DLT Settings → "Allow staff to auto-send absence SMS"** turned off stops absence SMS completely. So does the platform's *Absentee SMS* sub-module being off.
- The **Absent Students** page's "send SMS" button always sends, as a manual reminder. It also counts as today's SMS, so the scheduled run will not text that parent again.
- The staff app's "Attendance saved" message tells the teacher what will happen. For example: *"Parents of absent students will be told by SMS at 11:00 am."*

### Custom cron
A cron expression has five parts: `minute hour day-of-month month day-of-week`.
- `0 11 * * 1-6` means 11:00, Monday to Saturday.
- `30 10,14 * * *` means 10:30 and 14:30 every day.
- `0 9 1 * *` means 09:00 on the 1st of each month.

Names work (`MON`, `JAN`), and 0 or 7 means Sunday. The form shows the meaning and the next three run times as you type. A schedule that runs more than 12 times a day on average, or never runs, is refused.

## For the platform (Super Admin)

**Communication → Automated Messages** lists every school's schedules, with the next run, the last result and how many runs failed in the last 24 hours. **Pause** stops one school's message, and it wins over the school's own setting. The school sees "Paused by the platform", and its settings are kept for when you **Resume**.

## How it works

The code is in:
- `shared/automation/`: `cron.js`, `jobs.js`, `scheduler.js` and `automationController.js`;
- `shared/attendance/absenceAlerts.js`.

The database tables are:

| Table | What it holds |
|---|---|
| `AutomationSchedule` | One row per school per message: the choice and the pre-computed `nextRunAt`. |
| `AutomationRun` | The history. |
| `AttendanceAlertLog` | "This parent was told about this child on this day". Unique per student and day, so it is the once-a-day lock. |

**Running a due message.** Once a minute, each server runs what is due, in three steps:
1. **Claim it.** The server moves `nextRunAt` to the following run using `UPDATE … WHERE nextRunAt = <the value it read>`. With two servers, or a server plus the wake-up URL, exactly one wins.
2. **Run it** for that school, and write an `AutomationRun`.
3. **Too late?** A run more than **2 hours late** (the server was asleep) is recorded as *Skipped* instead of sent. An 11:00 absence SMS at 9 pm helps nobody. Missed runs are never sent one after another.

**Setting up schedules.** New schools get the default schedules automatically, at start-up and every hour.

**Replaced timers.** This replaces the old fixed timers for fee reminders (every 4 h), the digest (Monday 8 am) and admission follow-ups (9 am). The old switches still work: `FEE_REMINDERS_JOB=off`, `WEEKLY_DIGEST_JOB=off` and `ADMISSION_FOLLOWUP_JOB=off` make those runs *Skipped* on that server.

## Deploying

1. Run `npx prisma migrate deploy`, which applies `20261207090000_automation_schedules`.
2. **The host must be awake at the scheduled times.** On a plan that sleeps when idle (for example, Render free), set up an outside pinger. Use cron-job.org, UptimeRobot or a GitHub Action, every 5–10 minutes:
   ```
   POST https://<your-api>/api/v1/public/automation/tick
   X-Automation-Secret: <AUTOMATION_TICK_SECRET>
   ```
   - This wakes the server and runs whatever is due.
   - Render generates `AUTOMATION_TICK_SECRET` (render.yaml); copy it from the dashboard.
   - Without the secret set (or with one shorter than 16 characters), the URL answers 404.
3. Optional: set `AUTOMATION_SCHEDULER=off` on extra instances. This is not required; the claim already prevents double sends.

## Tests

`node test/automationSchedules.test.js` covers:
- cron parsing and next-run, including India time and a daylight-saving gap;
- validation messages;
- run-once and two-server claims;
- the 2-hour skip;
- pause, suspended schools and the old switches;
- once-a-day absence SMS, retry after a failed SMS, and "latest record decides";
- the wake-up URL secret.

In the staff app, `__tests__/absenceAlertNote.test.ts` covers the "Attendance saved" note.
