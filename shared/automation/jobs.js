/**
 * The automated messages a school can schedule (Settings → Automated messages), and the rules for a schedule.
 *
 * A schedule is one of:
 *   IMMEDIATE  – only for absence SMS: sent the moment attendance is saved (the old behaviour, still the default)
 *   DAILY      – at 1–N times ("11:00", "15:30") on chosen weekdays (none chosen = every day)
 *   WEEKLY     – the same, but at least one weekday must be chosen
 *   CRON       – a 5-field cron expression for advanced users ("0 11 * * 1-6"), capped at 12 runs a day on average
 * All times are the school's local time (`timezone`, India by default).
 *
 * Each job's `run(institutionId, { now, timezone })` does one school's work and returns
 * { sent, message?, skipped? } — `skipped` (a reason) when there was nothing it was allowed to do.
 */
const { parseCron, runsIn, describeCron, describeDays, isValidTimeZone, CronError } = require('./cron');

const DEFAULT_TZ = 'Asia/Kolkata';
const MAX_RUNS_PER_DAY = 12;
const MODES = ['IMMEDIATE', 'DAILY', 'WEEKLY', 'CRON'];
const MON_TO_SAT = [1, 2, 3, 4, 5, 6];

const JOBS = {
  ABSENCE_ALERT: {
    label: 'Absence SMS to parents',
    description: 'Tells parents their child was marked absent. One SMS per child per day, however many periods they miss.',
    modes: ['IMMEDIATE', 'DAILY', 'CRON'],
    maxTimes: 4, // e.g. 10:30 for the morning, 14:00 for children who left after lunch
    defaults: { mode: 'IMMEDIATE', times: ['11:00'], daysOfWeek: MON_TO_SAT },
    usesSms: true,
    run: (institutionId, { now, timezone }) => require('../attendance/absenceAlerts').runScheduledAbsenceAlerts(institutionId, { now, timezone }),
  },
  FEE_REMINDER: {
    label: 'Fee reminders',
    description: 'Due-soon and overdue fee reminders, following your Fee Policy. Each reminder is sent once, so an extra run never repeats one.',
    modes: ['DAILY', 'WEEKLY', 'CRON'],
    maxTimes: 1,
    defaults: { mode: 'DAILY', times: ['10:00'], daysOfWeek: null },
    usesSms: true,
    killSwitch: 'FEE_REMINDERS_JOB',
    run: async (institutionId, { now }) => {
      const sent = await require('../fees/feeReminders').runInstitutionReminders(institutionId, now);
      return { sent, message: sent ? `${sent} reminder${sent === 1 ? '' : 's'} sent` : 'No reminders were due' };
    },
  },
  WEEKLY_DIGEST: {
    label: 'Weekly "needs attention" digest',
    description: 'Admins and class teachers get the students with low attendance, overdue fees or low marks. In-app only.',
    modes: ['WEEKLY'],
    maxTimes: 1,
    maxDays: 1, // a digest is marked "sent this week" — a second weekday would only be skipped
    defaults: { mode: 'WEEKLY', times: ['08:00'], daysOfWeek: [1] },
    killSwitch: 'WEEKLY_DIGEST_JOB',
    run: async (institutionId, { now }) => {
      const r = await require('../digest/weeklyDigest').sendInstitutionDigest(institutionId, now);
      const sent = r.admins + r.teachers;
      return { sent, message: sent ? `Sent to ${r.admins} admin(s) and ${r.teachers} class teacher(s)` : 'Nothing needed attention, or it was already sent this week' };
    },
  },
  ADMISSION_FOLLOWUP: {
    label: 'Admission follow-up reminders',
    description: "Each counsellor gets one in-app message with the day's due and overdue admission follow-ups.",
    modes: ['DAILY', 'WEEKLY', 'CRON'],
    maxTimes: 1,
    defaults: { mode: 'DAILY', times: ['09:00'], daysOfWeek: null },
    killSwitch: 'ADMISSION_FOLLOWUP_JOB',
    run: async (institutionId, { now }) => {
      const { sendInstitutionFollowUps } = require('../../IntituteAdmin_Backend/src/services/admissionPipeline');
      const sent = await sendInstitutionFollowUps(require('../database/client'), institutionId, now);
      return { sent, message: sent ? `${sent} reminder${sent === 1 ? '' : 's'} sent` : 'No follow-ups were due (or Pre-admission is off)' };
    },
  },
};

const JOB_KEYS = Object.keys(JOBS);

/** 400 with a message for the screen — the platform's own ValidationError, so every error handler shows it. */
const { ValidationError: ScheduleError } = require('../errors/customErrors');

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** The cron expressions a schedule stands for (DAILY at 11:00 and 15:30 → two expressions). */
const expressionsFor = (s) => {
  if (s.mode === 'CRON') return [s.cron];
  const days = Array.isArray(s.daysOfWeek) && s.daysOfWeek.length ? [...s.daysOfWeek].sort((a, b) => a - b).join(',') : '*';
  return (s.times || []).map((t) => {
    const [h, m] = t.split(':').map(Number);
    return `${m} ${h} * * ${days}`;
  });
};

/** "At 11:00, Monday to Saturday" / "Immediately, when attendance is saved" / "Off". */
const describeSchedule = (s) => {
  if (s.pausedByPlatform) return 'Paused by the platform';
  if (!s.enabled) return 'Off';
  if (s.mode === 'IMMEDIATE') return 'Immediately, when attendance is saved';
  if (s.mode === 'CRON') {
    try { return describeCron(s.cron); } catch { return 'Custom schedule (invalid)'; }
  }
  const times = s.times || [];
  const list = times.length === 1 ? times[0] : `${times.slice(0, -1).join(', ')} and ${times[times.length - 1]}`;
  const days = Array.isArray(s.daysOfWeek) && s.daysOfWeek.length ? describeDays(new Set(s.daysOfWeek)) : 'every day';
  return `At ${list}, ${days}`;
};

/**
 * Checks a school's schedule for one job and returns the clean version to store.
 * Throws ScheduleError (400) with a message for the screen.
 */
const normalizeSchedule = (jobKey, input = {}, current = null) => {
  const job = JOBS[jobKey];
  if (!job) throw new ScheduleError(`Unknown automated message "${jobKey}"`);
  const base = { ...job.defaults, enabled: true, cron: null, timezone: DEFAULT_TZ, ...(current || {}) };
  const s = {
    enabled: input.enabled === undefined ? base.enabled !== false : input.enabled === true,
    mode: input.mode === undefined ? base.mode : String(input.mode).toUpperCase(),
    times: input.times === undefined ? base.times : input.times,
    daysOfWeek: input.daysOfWeek === undefined ? base.daysOfWeek : input.daysOfWeek,
    cron: input.cron === undefined ? base.cron : input.cron,
    timezone: input.timezone === undefined ? base.timezone : input.timezone,
  };

  if (!MODES.includes(s.mode) || !job.modes.includes(s.mode)) {
    throw new ScheduleError(`${job.label} can be: ${job.modes.map((m) => m.toLowerCase()).join(', ')}`);
  }
  if (typeof s.timezone !== 'string' || !isValidTimeZone(s.timezone)) throw new ScheduleError(`"${s.timezone}" is not a time zone (e.g. Asia/Kolkata)`);

  // times — kept even in IMMEDIATE / CRON mode so switching back restores them
  if (s.times == null) s.times = job.defaults.times;
  if (!Array.isArray(s.times)) throw new ScheduleError('Times must be a list like ["11:00"]');
  s.times = [...new Set(s.times.map((t) => String(t).trim()))].sort();
  for (const t of s.times) if (!TIME_RE.test(t)) throw new ScheduleError(`"${t}" is not a time — use 24-hour HH:MM, like 11:00 or 15:30`);
  if (['DAILY', 'WEEKLY'].includes(s.mode)) {
    if (!s.times.length) throw new ScheduleError('Choose at least one time');
    if (s.times.length > job.maxTimes) throw new ScheduleError(job.maxTimes === 1 ? `${job.label} runs once a day — choose one time` : `Choose at most ${job.maxTimes} times`);
  }

  // weekdays — null / [] = every day
  if (s.daysOfWeek != null) {
    if (!Array.isArray(s.daysOfWeek)) throw new ScheduleError('Days must be a list of weekday numbers (0 = Sunday … 6 = Saturday)');
    const days = [...new Set(s.daysOfWeek.map(Number))].sort((a, b) => a - b);
    if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new ScheduleError('Days must be 0 (Sunday) to 6 (Saturday)');
    s.daysOfWeek = days.length && days.length < 7 ? days : null;
  }
  if (s.mode === 'WEEKLY' && !s.daysOfWeek) throw new ScheduleError('Choose the day of the week');
  if (job.maxDays && s.mode === 'WEEKLY' && s.daysOfWeek.length > job.maxDays) throw new ScheduleError(`${job.label} is sent once a week — choose one day`);

  // cron
  if (s.mode === 'CRON') {
    if (!s.cron || !String(s.cron).trim()) throw new ScheduleError('Enter a cron expression, e.g. "0 11 * * 1-6" (11:00, Monday to Saturday)');
    try {
      s.cron = parseCron(s.cron).source;
    } catch (err) {
      throw new ScheduleError(err instanceof CronError ? `Cron: ${err.message}` : 'Cron expression is not valid');
    }
    const week = runsIn([s.cron], 7, new Date(), s.timezone, 7 * MAX_RUNS_PER_DAY + 1);
    if (week > 7 * MAX_RUNS_PER_DAY) throw new ScheduleError(`That runs too often — at most ${MAX_RUNS_PER_DAY} times a day`);
    if (week === 0 && runsIn([s.cron], 366 * 4, new Date(), s.timezone, 1) === 0) throw new ScheduleError('That cron expression never runs');
  } else if (s.cron != null) {
    s.cron = String(s.cron).trim() || null;
  }
  return s;
};

module.exports = { JOBS, JOB_KEYS, MODES, DEFAULT_TZ, MAX_RUNS_PER_DAY, ScheduleError, normalizeSchedule, expressionsFor, describeSchedule };
