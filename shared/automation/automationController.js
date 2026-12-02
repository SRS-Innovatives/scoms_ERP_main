/**
 * HTTP handlers for automated messages.
 *   school   – Institute Admin: Settings → Automated messages (their own schools' schedules, history, "Run now")
 *   platform – Super Admin: every school's schedules, with a pause that wins over the school's setting
 */
const prisma = require('../database/client');
const { sendSuccess } = require('../utils/responseFormatter');
const { ValidationError, NotFoundError, BusinessRuleError } = require('../errors/customErrors');
const { JOBS, JOB_KEYS } = require('./jobs');
const scheduler = require('./scheduler');
const { describeCron, nextRun, CronError } = require('./cron');

const RUN_NOW_GAP_MS = 60 * 1000;
const lastManual = new Map(); // `${institutionId}|${jobKey}` → time, so "Run now" can't be hammered

const jobKeyOf = (req) => {
  const k = String(req.params.jobKey || '').toUpperCase();
  if (!JOBS[k]) throw new NotFoundError('No such automated message');
  return k;
};

const school = {
  /** GET /settings/automations */
  list: async (req, res, next) => {
    try {
      return sendSuccess(res, await scheduler.listSchedules(prisma, req.institutionId));
    } catch (err) { return next(err); }
  },

  /** PUT /settings/automations/:jobKey  { enabled, mode, times, daysOfWeek, cron, timezone } */
  save: async (req, res, next) => {
    try {
      const jobKey = jobKeyOf(req);
      const body = req.body || {};
      const input = {};
      for (const k of ['enabled', 'mode', 'times', 'daysOfWeek', 'cron', 'timezone']) if (body[k] !== undefined) input[k] = body[k];
      const saved = await scheduler.saveSchedule(prisma, req.institutionId, jobKey, input, { userId: req.user?.id || null });
      await prisma.auditLog.create({
        data: { institutionId: req.institutionId, userId: req.user?.id || null, action: 'AUTOMATION_SCHEDULE_UPDATED', module: 'SETTINGS', entity: 'AutomationSchedule', entityId: jobKey, newValues: { ...input, summary: saved.summary } },
      }).catch(() => {});
      return sendSuccess(res, saved, `${saved.label}: ${saved.summary}`);
    } catch (err) { return next(err); }
  },

  /** GET /settings/automations/:jobKey/runs — the last 30 runs */
  runs: async (req, res, next) => {
    try {
      const jobKey = jobKeyOf(req);
      const rows = await prisma.automationRun.findMany({ where: { institutionId: req.institutionId, jobKey }, orderBy: { startedAt: 'desc' }, take: 30 });
      return sendSuccess(res, rows);
    } catch (err) { return next(err); }
  },

  /** POST /settings/automations/:jobKey/run — run it now (not more than once a minute) */
  runNow: async (req, res, next) => {
    try {
      const jobKey = jobKeyOf(req);
      const key = `${req.institutionId}|${jobKey}`;
      const last = lastManual.get(key) || 0;
      if (Date.now() - last < RUN_NOW_GAP_MS) throw new BusinessRuleError('It was run less than a minute ago — please wait a moment');
      lastManual.set(key, Date.now());
      await scheduler.ensureSchedules(prisma, req.institutionId);
      const row = await prisma.automationSchedule.findUnique({ where: { institutionId_jobKey: { institutionId: req.institutionId, jobKey } } });
      if (row.pausedByPlatform) throw new BusinessRuleError('This automated message is paused by the platform');
      const run = await scheduler.runJob(prisma, row, { trigger: 'MANUAL' });
      const msg = run.status === 'FAILED' ? `Failed: ${run.message}` : run.message || 'Done';
      return sendSuccess(res, run, msg);
    } catch (err) { return next(err); }
  },

  /** POST /settings/automations/preview  { cron, timezone } — "what does this mean, and when next?" for the form */
  preview: async (req, res, next) => {
    try {
      const { cron, timezone = 'Asia/Kolkata' } = req.body || {};
      try {
        const next5 = [];
        let after = new Date();
        for (let i = 0; i < 5; i += 1) {
          const at = nextRun([cron], after, timezone);
          if (!at) break;
          next5.push(at);
          after = at;
        }
        return sendSuccess(res, { valid: true, summary: describeCron(cron), next: next5 });
      } catch (err) {
        if (err instanceof CronError || err instanceof RangeError) return sendSuccess(res, { valid: false, error: err.message });
        throw err;
      }
    } catch (err) { return next(err); }
  },
};

const platform = {
  /** GET /automations?jobKey=&paused=true — every school's schedules */
  list: async (req, res, next) => {
    try {
      await scheduler.seedAllSchedules(prisma);
      const where = {};
      if (req.query.jobKey) {
        const k = String(req.query.jobKey).toUpperCase();
        if (!JOBS[k]) throw new ValidationError('Unknown automated message');
        where.jobKey = k;
      }
      if (req.query.paused === 'true') where.pausedByPlatform = true;
      const rows = await prisma.automationSchedule.findMany({
        where, include: { institution: { select: { id: true, name: true, status: true } } }, orderBy: [{ institution: { name: 'asc' } }],
      });
      const order = (k) => JOB_KEYS.indexOf(k);
      const data = rows.sort((a, b) => a.institution.name.localeCompare(b.institution.name) || order(a.jobKey) - order(b.jobKey))
        .map((r) => ({ ...scheduler.present(r), institutionId: r.institutionId, institutionName: r.institution.name, institutionStatus: r.institution.status }));
      const failedRecently = await prisma.automationRun.count({ where: { status: 'FAILED', startedAt: { gte: new Date(Date.now() - 24 * 3600 * 1000) } } });
      return sendSuccess(res, { schedules: data, jobs: JOB_KEYS.map((k) => ({ jobKey: k, label: JOBS[k].label })), failedLast24h: failedRecently });
    } catch (err) { return next(err); }
  },

  /** PATCH /automations/:institutionId/:jobKey  { paused: true|false } */
  pause: async (req, res, next) => {
    try {
      const jobKey = jobKeyOf(req);
      if (typeof req.body?.paused !== 'boolean') throw new ValidationError('paused must be true or false');
      const inst = await prisma.institution.findUnique({ where: { id: req.params.institutionId }, select: { id: true } });
      if (!inst) throw new NotFoundError('Institution not found');
      const saved = await scheduler.setPlatformPause(prisma, inst.id, jobKey, req.body.paused);
      await prisma.auditLog.create({
        data: { institutionId: inst.id, userId: req.user?.id || null, action: req.body.paused ? 'AUTOMATION_PAUSED' : 'AUTOMATION_RESUMED', module: 'PLATFORM', entity: 'AutomationSchedule', entityId: jobKey },
      }).catch(() => {});
      return sendSuccess(res, saved, req.body.paused ? 'Paused for this institution' : 'Resumed');
    } catch (err) { return next(err); }
  },

  /** GET /automations/:institutionId/:jobKey/runs */
  runs: async (req, res, next) => {
    try {
      const jobKey = jobKeyOf(req);
      const rows = await prisma.automationRun.findMany({ where: { institutionId: req.params.institutionId, jobKey }, orderBy: { startedAt: 'desc' }, take: 30 });
      return sendSuccess(res, rows);
    } catch (err) { return next(err); }
  },
};

module.exports = { school, platform };
