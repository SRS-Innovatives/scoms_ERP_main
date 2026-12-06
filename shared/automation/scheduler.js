/**
 * The automation scheduler — runs each school's automated messages at the times the school chose.
 *
 * Every school has one AutomationSchedule row per job (shared/automation/jobs.js) with `nextRunAt` already worked
 * out. Once a minute `tick()` picks the rows that are due and, for each:
 *   1. claims it — moves nextRunAt to the following run with "UPDATE … WHERE nextRunAt = <the value I read>", so on
 *      several servers (or a server plus the wake-up URL) exactly one of them runs it;
 *   2. runs the job for that school and writes an AutomationRun (the history on the screen);
 *   3. if the run is more than 2 hours late (the server was asleep), it is recorded as SKIPPED instead — an absence
 *      SMS at 9 pm for an 11 am schedule helps nobody. Missed runs are never sent one after another.
 *
 * On a host that sleeps when idle (Render free plan), point an outside pinger (cron-job.org, UptimeRobot, a GitHub
 * Action) every 5–10 minutes at POST /api/v1/public/automation/tick with the header
 * `X-Automation-Secret: <AUTOMATION_TICK_SECRET>`. That both wakes the server and runs whatever is due.
 *
 * AUTOMATION_SCHEDULER=off stops the in-process timer (the wake-up URL still works).
 */
const crypto = require('crypto');
const logger = require('../utils/logger');
const { JOBS, JOB_KEYS, normalizeSchedule, expressionsFor, describeSchedule } = require('./jobs');
const { nextRun } = require('./cron');

const GRACE_MS = 2 * 60 * 60 * 1000;
const BATCH = 25;
const STATE_KEY = '__scomsAutomationScheduler';
const trim = (s, n = 500) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** When this schedule should run next, after `after` — null if it is not scheduled (off, paused, immediate). */
const computeNextRun = (s, after = new Date()) => {
  if (!s.enabled || s.pausedByPlatform || s.mode === 'IMMEDIATE') return null;
  try {
    return nextRun(expressionsFor(s), after, s.timezone || 'Asia/Kolkata');
  } catch (err) {
    logger.error(`Automation: bad schedule ${s.institutionId}/${s.jobKey}: ${err.message}`);
    return null;
  }
};

const defaultRow = (institutionId, jobKey, now) => {
  const s = normalizeSchedule(jobKey, {});
  return { institutionId, jobKey, ...s, nextRunAt: computeNextRun(s, now) };
};

/** Makes sure a school has a row for every job (with the default schedule). */
const ensureSchedules = async (db, institutionId, now = new Date()) => {
  const have = new Set((await db.automationSchedule.findMany({ where: { institutionId }, select: { jobKey: true } })).map((r) => r.jobKey));
  const missing = JOB_KEYS.filter((k) => !have.has(k));
  if (missing.length) {
    await db.automationSchedule.createMany({ data: missing.map((k) => defaultRow(institutionId, k, now)), skipDuplicates: true });
  }
  return missing.length;
};

/** Every active school gets its rows (on start-up and hourly — so a new school is picked up). */
const seedAllSchedules = async (db, now = new Date()) => {
  const schools = await db.institution.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
  const rows = await db.automationSchedule.findMany({ select: { institutionId: true, jobKey: true } });
  const have = new Set(rows.map((r) => `${r.institutionId}|${r.jobKey}`));
  const data = [];
  for (const { id } of schools) for (const k of JOB_KEYS) if (!have.has(`${id}|${k}`)) data.push(defaultRow(id, k, now));
  if (data.length) await db.automationSchedule.createMany({ data, skipDuplicates: true });
  return data.length;
};

/**
 * Runs one job for one school now and records it. Never throws.
 * → the AutomationRun row ({ status, sentCount, message, … })
 */
const runJob = async (db, schedule, { trigger = 'SCHEDULE', scheduledFor = null, now = new Date(), jobs = JOBS } = {}) => {
  const job = jobs[schedule.jobKey];
  const run = await db.automationRun.create({ data: { institutionId: schedule.institutionId, jobKey: schedule.jobKey, trigger, scheduledFor, startedAt: now } });
  let status = 'SUCCESS';
  let sentCount = 0;
  let message = null;
  try {
    if (!job) {
      status = 'SKIPPED'; message = 'This automated message no longer exists';
    } else if (job.killSwitch && String(process.env[job.killSwitch] || '').toLowerCase() === 'off') {
      status = 'SKIPPED'; message = `Switched off on this server (${job.killSwitch}=off)`;
    } else {
      const r = (await job.run(schedule.institutionId, { now, timezone: schedule.timezone || 'Asia/Kolkata' })) || {};
      sentCount = Number(r.sent) || 0;
      if (r.skipped) { status = 'SKIPPED'; message = r.skipped; } else message = r.message || null;
    }
  } catch (err) {
    status = 'FAILED';
    message = err.message || 'Failed';
    logger.error(`Automation ${schedule.jobKey} failed for ${schedule.institutionId}: ${err.message}`);
  }
  const done = { status, sentCount, message: trim(message), finishedAt: new Date() };
  await db.automationRun.update({ where: { id: run.id }, data: done }).catch(() => {});
  await db.automationSchedule.update({ where: { id: schedule.id }, data: { lastRunAt: now, lastStatus: status } }).catch(() => {});
  return { ...run, ...done };
};

/**
 * Runs everything that is due. Safe to call from several servers at once and as often as you like.
 * → { due, ran, skipped, lost } (lost = another server claimed it first)
 */
const tick = async (db, { now = new Date(), jobs = JOBS } = {}) => {
  const out = { due: 0, ran: 0, skipped: 0, lost: 0 };
  const due = await db.automationSchedule.findMany({
    where: { enabled: true, pausedByPlatform: false, mode: { not: 'IMMEDIATE' }, nextRunAt: { lte: now }, institution: { status: 'ACTIVE' } },
    orderBy: { nextRunAt: 'asc' },
    take: BATCH,
  });
  out.due = due.length;
  for (const s of due) {
    const following = computeNextRun(s, now);
    const claim = await db.automationSchedule.updateMany({ where: { id: s.id, nextRunAt: s.nextRunAt }, data: { nextRunAt: following } });
    if (!claim.count) { out.lost += 1; continue; }
    const late = now.getTime() - new Date(s.nextRunAt).getTime();
    if (late > GRACE_MS) {
      const hours = Math.round(late / 3600000);
      await db.automationRun.create({
        data: { institutionId: s.institutionId, jobKey: s.jobKey, scheduledFor: s.nextRunAt, startedAt: now, finishedAt: now, status: 'SKIPPED', message: `Missed — the server was not running at the scheduled time (${hours} h late)` },
      }).catch(() => {});
      await db.automationSchedule.update({ where: { id: s.id }, data: { lastRunAt: now, lastStatus: 'SKIPPED' } }).catch(() => {});
      out.skipped += 1;
      continue;
    }
    await runJob(db, s, { trigger: 'SCHEDULE', scheduledFor: s.nextRunAt, now, jobs });
    out.ran += 1;
  }
  return out;
};

/** The screen's view of one schedule row. */
/**
 * The screen's view of one schedule row. A stored next run that is already past (the server was asleep, or its timer is
 * off) is shown as it really stands: "due now" while it can still run (within 2 hours), otherwise the next time it
 * will actually run — never a time that has gone by.
 */
const present = (row, now = new Date()) => {
  let { nextRunAt } = row;
  let dueNow = false;
  if (nextRunAt && new Date(nextRunAt) <= now) {
    if (now - new Date(nextRunAt) <= GRACE_MS) dueNow = true;
    else nextRunAt = computeNextRun(row, now);
  }
  const job = JOBS[row.jobKey] || {};
  return {
    jobKey: row.jobKey,
    label: job.label || row.jobKey,
    description: job.description || '',
    modes: job.modes || [],
    maxTimes: job.maxTimes || 1,
    usesSms: !!job.usesSms,
    enabled: row.enabled,
    mode: row.mode,
    times: row.times || [],
    daysOfWeek: row.daysOfWeek || null,
    cron: row.cron || null,
    timezone: row.timezone,
    pausedByPlatform: row.pausedByPlatform,
    summary: describeSchedule(row),
    nextRunAt,
    dueNow,
    lastRunAt: row.lastRunAt,
    lastStatus: row.lastStatus,
    updatedAt: row.updatedAt,
  };
};

/** A school's schedules, in catalog order (rows created on first look). */
const listSchedules = async (db, institutionId) => {
  await ensureSchedules(db, institutionId);
  const rows = await db.automationSchedule.findMany({ where: { institutionId } });
  return JOB_KEYS.map((k) => rows.find((r) => r.jobKey === k)).filter(Boolean).map((r) => present(r));
};

/** Saves a school's choice for one job (validated) and works out its next run. */
const saveSchedule = async (db, institutionId, jobKey, input, { userId = null, now = new Date() } = {}) => {
  await ensureSchedules(db, institutionId, now);
  const current = await db.automationSchedule.findUnique({ where: { institutionId_jobKey: { institutionId, jobKey } } });
  const s = normalizeSchedule(jobKey, input, current);
  const row = await db.automationSchedule.update({
    where: { institutionId_jobKey: { institutionId, jobKey } },
    data: { ...s, updatedById: userId, nextRunAt: computeNextRun({ ...current, ...s }, now) },
  });
  return present(row);
};

/** Super Admin: pause / resume one school's job (wins over the school's own setting). */
const setPlatformPause = async (db, institutionId, jobKey, paused, now = new Date()) => {
  await ensureSchedules(db, institutionId, now);
  const current = await db.automationSchedule.findUnique({ where: { institutionId_jobKey: { institutionId, jobKey } } });
  const row = await db.automationSchedule.update({
    where: { id: current.id },
    data: { pausedByPlatform: !!paused, nextRunAt: computeNextRun({ ...current, pausedByPlatform: !!paused }, now) },
  });
  return present(row);
};

// ---------------------------------------------------------------- the timer and the wake-up URL

const runTickSafely = async (db) => {
  const state = global[STATE_KEY] || (global[STATE_KEY] = {});
  if (state.running) return null;
  state.running = true;
  try {
    const r = await tick(db);
    if (r.ran || r.skipped) logger.info(`Automation: ${r.ran} run, ${r.skipped} skipped (late)`);
    return r;
  } catch (err) {
    logger.error(`Automation tick failed: ${err.message}`);
    return null;
  } finally {
    state.running = false;
  }
};

const startAutomationScheduler = () => {
  if (String(process.env.AUTOMATION_SCHEDULER || '').toLowerCase() === 'off') return;
  const state = global[STATE_KEY] || (global[STATE_KEY] = {});
  if (state.started) return;
  state.started = true;
  const db = require('../database/client');
  const seed = () => seedAllSchedules(db).catch((err) => logger.error(`Automation seed failed: ${err.message}`));
  setTimeout(() => { void seed().then(() => runTickSafely(db)); }, 60 * 1000).unref?.();
  setInterval(() => { void runTickSafely(db); }, 60 * 1000).unref?.();
  setInterval(() => { void seed(); }, 60 * 60 * 1000).unref?.();
};

const sameSecret = (given, expected) => {
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
};

/** POST /api/v1/public/automation/tick — for an outside pinger. 404 unless AUTOMATION_TICK_SECRET is set. */
const tickHandler = async (req, res) => {
  const secret = process.env.AUTOMATION_TICK_SECRET;
  if (!secret || secret.length < 16) return res.status(404).json({ success: false, message: 'Not found' });
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const given = req.headers['x-automation-secret'] || bearer;
  if (!given || !sameSecret(given, secret)) return res.status(401).json({ success: false, message: 'Wrong or missing secret' });
  const db = require('../database/client');
  await seedAllSchedules(db).catch(() => {});
  const r = await runTickSafely(db);
  return res.json({ success: true, data: r || { busy: true } });
};

module.exports = {
  computeNextRun, ensureSchedules, seedAllSchedules, runJob, tick, listSchedules, saveSchedule, setPlatformPause, present,
  startAutomationScheduler, tickHandler, GRACE_MS,
};
