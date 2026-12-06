/**
 * Automated messages on each school's own schedule (shared/automation, shared/attendance/absenceAlerts.js).
 *   - the cron engine: parsing, plain-words summaries, next run in India time and across a daylight-saving gap,
 *   - a school's schedule is validated (times, days, cron, how often) with messages for the screen,
 *   - the scheduler: runs what is due once, two servers never both run it, a run 2+ hours late is skipped,
 *     the old FEE_REMINDERS_JOB=off style switches still work, a failing job is recorded as FAILED,
 *   - absence SMS: one per child per day (a second period, a second teacher, the scheduler → no repeat),
 *     a failed SMS can be retried, at a scheduled time the child's latest record decides,
 *   - the wake-up URL is hidden unless its secret is set and refuses a wrong secret.
 *
 * No database: a small in-memory stand-in with just the Prisma calls these modules use.
 */
const assert = require('assert');
const cron = require('../shared/automation/cron');
const { normalizeSchedule, describeSchedule } = require('../shared/automation/jobs');
const scheduler = require('../shared/automation/scheduler');
const alerts = require('../shared/attendance/absenceAlerts');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push(`  ok   ${name}`);
  } catch (err) {
    failures += 1;
    results.push(`  FAIL ${name}\n       ${err.message}`);
  }
};

// ------------------------------------------------------------------ an in-memory Prisma stand-in
let seq = 0;
const id = () => `id${(seq += 1)}`;
const fakeDb = () => {
  const db = {
    _schedules: [], _runs: [], _logs: [], _institutions: [{ id: 'I1', status: 'ACTIVE' }, { id: 'I2', status: 'ACTIVE' }, { id: 'I3', status: 'SUSPENDED' }],
    _students: [], _records: [],
  };
  const t = (d) => (d ? new Date(d).getTime() : null);
  db.institution = { findMany: async ({ where }) => db._institutions.filter((i) => !where?.status || i.status === where.status) };
  db.automationSchedule = {
    findMany: async ({ where = {}, take } = {}) => {
      let rows = db._schedules.filter((r) => {
        if (where.institutionId && r.institutionId !== where.institutionId) return false;
        if (where.enabled !== undefined && r.enabled !== where.enabled) return false;
        if (where.pausedByPlatform !== undefined && r.pausedByPlatform !== where.pausedByPlatform) return false;
        if (where.mode?.not && r.mode === where.mode.not) return false;
        if (where.nextRunAt?.lte && !(r.nextRunAt && t(r.nextRunAt) <= t(where.nextRunAt.lte))) return false;
        if (where.institution?.status && db._institutions.find((i) => i.id === r.institutionId)?.status !== where.institution.status) return false;
        return true;
      });
      rows = rows.sort((a, b) => t(a.nextRunAt) - t(b.nextRunAt));
      return (take ? rows.slice(0, take) : rows).map((r) => ({ ...r }));
    },
    createMany: async ({ data }) => {
      let count = 0;
      for (const d of data) {
        if (db._schedules.some((r) => r.institutionId === d.institutionId && r.jobKey === d.jobKey)) continue;
        db._schedules.push({ id: id(), pausedByPlatform: false, lastRunAt: null, lastStatus: null, ...d });
        count += 1;
      }
      return { count };
    },
    findUnique: async ({ where }) => {
      const k = where.institutionId_jobKey;
      const r = db._schedules.find((x) => (k ? x.institutionId === k.institutionId && x.jobKey === k.jobKey : x.id === where.id));
      return r ? { ...r } : null;
    },
    update: async ({ where, data }) => {
      const k = where.institutionId_jobKey;
      const r = db._schedules.find((x) => (k ? x.institutionId === k.institutionId && x.jobKey === k.jobKey : x.id === where.id));
      Object.assign(r, data);
      return { ...r };
    },
    updateMany: async ({ where, data }) => {
      const r = db._schedules.find((x) => x.id === where.id && t(x.nextRunAt) === t(where.nextRunAt));
      if (!r) return { count: 0 };
      Object.assign(r, data);
      return { count: 1 };
    },
  };
  db.automationRun = {
    create: async ({ data }) => { const r = { id: id(), status: 'RUNNING', sentCount: 0, ...data }; db._runs.push(r); return { ...r }; },
    update: async ({ where, data }) => Object.assign(db._runs.find((r) => r.id === where.id), data),
  };
  const logKey = (w) => w.studentId_date;
  db.attendanceAlertLog = {
    create: async ({ data }) => {
      if (db._logs.some((l) => l.studentId === data.studentId && t(l.date) === t(data.date))) { const e = new Error('unique'); e.code = 'P2002'; throw e; }
      db._logs.push({ ...data }); return data;
    },
    delete: async ({ where }) => { const k = logKey(where); db._logs = db._logs.filter((l) => !(l.studentId === k.studentId && t(l.date) === t(k.date))); },
    upsert: async ({ where, create, update }) => {
      const k = logKey(where);
      const l = db._logs.find((x) => x.studentId === k.studentId && t(x.date) === t(k.date));
      if (l) Object.assign(l, update); else db._logs.push({ ...create });
    },
  };
  db.student = { findMany: async ({ where }) => db._students.filter((s) => where.id.in.includes(s.id) && s.institutionId === where.institutionId) };
  db.attendanceRecord = {
    findMany: async ({ where }) => db._records.filter((r) => {
      const d = t(r.session.date);
      if (r.session.institutionId !== where.session.institutionId) return false;
      if (d < t(where.session.date.gte) || d >= t(where.session.date.lt)) return false;
      const told = db._logs.some((l) => l.studentId === r.studentId && t(l.date) === t(where.student.attendanceAlertLogs.none.date));
      return !told;
    }),
  };
  return db;
};
/** only the absence schedule is on (the other jobs' default times would fall due too) */
const onlyAbsence = (db) => db._schedules.filter((r) => r.jobKey !== 'ABSENCE_ALERT').forEach((r) => { r.enabled = false; r.nextRunAt = null; });
const student = (sid, phone = '9876500000') => ({ id: sid, institutionId: 'I1', firstName: 'Kid', lastName: sid, parents: phone ? [{ parent: { fatherPhone: phone } }] : [] });
const smsDeps = (sent, { fail = () => false } = {}) => ({
  blockedReason: async () => null,
  smsLanguage: { languagesForStudents: async () => new Map(), smsText: (k, l, { name }) => `${k}:${name}` },
  sendSMS: async (m) => { if (fail(m)) return false; sent.push(m); return true; },
});

(async () => {
  // ---------------------------------------------------------------- cron
  await test('cron: next run in India time — later today, the next time today, Saturday evening → Monday', () => {
    const tz = 'Asia/Kolkata';
    // Mon 30 Nov 2026, 09:30 IST
    assert.strictEqual(cron.nextRun(['0 11 * * 1-6'], new Date('2026-11-30T04:00:00Z'), tz).toISOString(), '2026-11-30T05:30:00.000Z');
    assert.strictEqual(cron.nextRun(['0 11 * * 1-6', '30 15 * * 1-6'], new Date('2026-11-30T05:30:00Z'), tz).toISOString(), '2026-11-30T10:00:00.000Z', 'strictly after 11:00 → 15:30');
    assert.strictEqual(cron.nextRun(['0 11 * * 1-5'], new Date('2026-12-05T10:30:00Z'), tz).toISOString(), '2026-12-07T05:30:00.000Z');
    assert.strictEqual(cron.nextRun(['*/15 9-10 * * *'], new Date('2026-11-30T03:31:00Z'), tz).toISOString(), '2026-11-30T03:45:00.000Z', '09:15 IST');
    assert.strictEqual(cron.nextRun(['0 9 1 * *'], new Date('2026-11-30T04:00:00Z'), tz).toISOString(), '2026-12-01T03:30:00.000Z', 'first of the month');
    assert.strictEqual(cron.nextRun(['0 8 * * SUN'], new Date('2026-11-30T04:00:00Z'), tz).toISOString(), '2026-12-06T02:30:00.000Z', 'day names');
    assert.strictEqual(cron.nextRun(['0 8 * * 7'], new Date('2026-11-30T04:00:00Z'), tz).toISOString(), '2026-12-06T02:30:00.000Z', '7 = Sunday');
  });

  await test('cron: a time skipped by daylight saving is skipped, not moved', () => {
    // New York jumps 02:00 → 03:00 on 14 Mar 2027: 02:30 does not exist that day
    assert.strictEqual(cron.nextRun(['30 2 * * *'], new Date('2027-03-14T05:00:00Z'), 'America/New_York').toISOString(), '2027-03-15T06:30:00.000Z');
    assert.strictEqual(cron.nextRun(['0 9 * * *'], new Date('2027-03-14T05:00:00Z'), 'America/New_York').toISOString(), '2027-03-14T13:00:00.000Z', '09:00 EDT');
  });

  await test('cron: bad expressions give a reason a person can act on; summaries in words', () => {
    assert.throws(() => cron.parseCron('61 * * * *'), /minute must be between 0 and 59/);
    assert.throws(() => cron.parseCron('0 11 * *'), /5 parts/);
    assert.throws(() => cron.parseCron('0 11 * * 6-1'), /goes backwards/);
    assert.throws(() => cron.parseCron('0 11 * * FUNDAY'), /not a valid day of week/);
    assert.strictEqual(cron.describeCron('0 11 * * 1-6'), 'At 11:00, Monday to Saturday');
    assert.strictEqual(cron.describeCron('0,30 9 * * 1-5'), 'At 09:00 and 09:30, Monday to Friday');
    assert.strictEqual(cron.describeCron('0 9 1 * *'), 'Custom schedule (0 9 1 * *)');
    assert.strictEqual(cron.localDayKey(new Date('2026-11-30T18:31:00Z'), 'Asia/Kolkata'), '2026-12-01', 'after midnight IST it is tomorrow');
  });

  // ---------------------------------------------------------------- validation
  await test('schedule: defaults — absence SMS stays "immediately"; others at their usual times', () => {
    assert.strictEqual(normalizeSchedule('ABSENCE_ALERT').mode, 'IMMEDIATE');
    assert.deepStrictEqual(normalizeSchedule('FEE_REMINDER').times, ['10:00']);
    const d = normalizeSchedule('WEEKLY_DIGEST');
    assert.deepStrictEqual([d.mode, d.times, d.daysOfWeek], ['WEEKLY', ['08:00'], [1]]);
    assert.strictEqual(describeSchedule({ ...normalizeSchedule('ABSENCE_ALERT', { mode: 'DAILY', times: ['15:30', '10:30'] }) }), 'At 10:30 and 15:30, Monday to Saturday');
  });

  await test('schedule: wrong input is refused with a message for the screen', () => {
    assert.throws(() => normalizeSchedule('ABSENCE_ALERT', { mode: 'DAILY', times: ['25:00'] }), /not a time/);
    assert.throws(() => normalizeSchedule('ABSENCE_ALERT', { mode: 'DAILY', times: [] }), /at least one time/);
    assert.throws(() => normalizeSchedule('ABSENCE_ALERT', { mode: 'DAILY', times: ['09:00', '10:00', '11:00', '12:00', '13:00'] }), /at most 4/);
    assert.throws(() => normalizeSchedule('FEE_REMINDER', { times: ['09:00', '17:00'] }), /once a day/);
    assert.throws(() => normalizeSchedule('FEE_REMINDER', { mode: 'IMMEDIATE' }), /can be: daily, weekly, cron/);
    assert.throws(() => normalizeSchedule('WEEKLY_DIGEST', { daysOfWeek: [1, 4] }), /choose one day/);
    assert.throws(() => normalizeSchedule('ABSENCE_ALERT', { daysOfWeek: [9] }), /0 \(Sunday\) to 6/);
    assert.throws(() => normalizeSchedule('ABSENCE_ALERT', { mode: 'CRON', cron: '' }), /Enter a cron/);
    assert.throws(() => normalizeSchedule('ABSENCE_ALERT', { mode: 'CRON', cron: '*/5 * * * *' }), /too often/);
    assert.throws(() => normalizeSchedule('ABSENCE_ALERT', { mode: 'CRON', cron: '0 9 31 2 *' }), /never runs/);
    assert.throws(() => normalizeSchedule('ABSENCE_ALERT', { timezone: 'Mars/Base' }), /not a time zone/);
    assert.throws(() => normalizeSchedule('NOPE'), /Unknown automated message/);
    const err = (() => { try { normalizeSchedule('ABSENCE_ALERT', { mode: 'DAILY', times: ['7pm'] }); } catch (e) { return e; } })();
    assert.strictEqual(err.statusCode, 400, 'a 400, not a 500');
  });

  await test('schedule: tidy values — duplicate times, all 7 days = every day, a valid cron kept', () => {
    const s = normalizeSchedule('ABSENCE_ALERT', { mode: 'DAILY', times: ['11:00', '11:00', '09:30'], daysOfWeek: [0, 1, 2, 3, 4, 5, 6] });
    assert.deepStrictEqual(s.times, ['09:30', '11:00']);
    assert.strictEqual(s.daysOfWeek, null);
    assert.strictEqual(normalizeSchedule('ABSENCE_ALERT', { mode: 'CRON', cron: '  0   11 * * 1-6 ' }).cron, '0 11 * * 1-6');
  });

  // ---------------------------------------------------------------- scheduler
  await test('scheduler: every active school gets its rows; a different time per school', async () => {
    const db = fakeDb();
    const now = new Date('2026-11-30T04:00:00Z'); // Mon 09:30 IST
    assert.strictEqual(await scheduler.seedAllSchedules(db, now), 8, '2 active schools × 4 jobs (the suspended one is left out)');
    assert.strictEqual(await scheduler.seedAllSchedules(db, now), 0, 'running it again adds nothing');
    await scheduler.saveSchedule(db, 'I1', 'ABSENCE_ALERT', { mode: 'DAILY', times: ['10:00'] }, { now });
    await scheduler.saveSchedule(db, 'I2', 'ABSENCE_ALERT', { mode: 'DAILY', times: ['14:00'] }, { now });
    const at = async (i) => (await db.automationSchedule.findUnique({ where: { institutionId_jobKey: { institutionId: i, jobKey: 'ABSENCE_ALERT' } } })).nextRunAt.toISOString();
    assert.strictEqual(await at('I1'), '2026-11-30T04:30:00.000Z');
    assert.strictEqual(await at('I2'), '2026-11-30T08:30:00.000Z');
    const list = await scheduler.listSchedules(db, 'I1');
    assert.deepStrictEqual(list.map((s) => s.jobKey), ['ABSENCE_ALERT', 'FEE_REMINDER', 'WEEKLY_DIGEST', 'ADMISSION_FOLLOWUP']);
    assert.strictEqual(list[0].summary, 'At 10:00, Monday to Saturday');
    const off = await scheduler.saveSchedule(db, 'I1', 'FEE_REMINDER', { enabled: false }, { now });
    assert.strictEqual(off.nextRunAt, null);
    assert.strictEqual(off.summary, 'Off');
  });

  await test('scheduler: runs what is due exactly once — at its own time, then moves to the next', async () => {
    const db = fakeDb();
    const t0 = new Date('2026-11-30T04:00:00Z');
    await scheduler.seedAllSchedules(db, t0);
    await scheduler.saveSchedule(db, 'I1', 'ABSENCE_ALERT', { mode: 'DAILY', times: ['10:00'] }, { now: t0 });
    onlyAbsence(db);
    const ran = [];
    const jobs = { ABSENCE_ALERT: { run: async (inst) => { ran.push(inst); return { sent: 3, message: '3 parents told' }; } } };
    assert.strictEqual((await scheduler.tick(db, { now: new Date('2026-11-30T04:29:00Z'), jobs })).ran, 0, 'not yet');
    const r = await scheduler.tick(db, { now: new Date('2026-11-30T04:30:20Z'), jobs });
    assert.strictEqual(r.ran, 1);
    assert.deepStrictEqual(ran, ['I1']);
    assert.strictEqual((await scheduler.tick(db, { now: new Date('2026-11-30T04:31:00Z'), jobs })).ran, 0, 'not again');
    const row = db._schedules.find((x) => x.institutionId === 'I1' && x.jobKey === 'ABSENCE_ALERT');
    assert.strictEqual(row.nextRunAt.toISOString(), '2026-12-01T04:30:00.000Z', 'tomorrow 10:00 IST');
    assert.strictEqual(row.lastStatus, 'SUCCESS');
    const run = db._runs.find((x) => x.jobKey === 'ABSENCE_ALERT');
    assert.deepStrictEqual([run.status, run.sentCount, run.message, run.trigger], ['SUCCESS', 3, '3 parents told', 'SCHEDULE']);
  });

  await test('scheduler: two servers ticking at once — only one runs it', async () => {
    const db = fakeDb();
    const t0 = new Date('2026-11-30T04:00:00Z');
    await scheduler.seedAllSchedules(db, t0);
    await scheduler.saveSchedule(db, 'I1', 'ABSENCE_ALERT', { mode: 'DAILY', times: ['10:00'] }, { now: t0 });
    onlyAbsence(db);
    let runs = 0;
    const jobs = { ABSENCE_ALERT: { run: async () => { runs += 1; await new Promise((r) => setTimeout(r, 5)); return { sent: 1 }; } } };
    const now = new Date('2026-11-30T04:30:05Z');
    const [a, b] = await Promise.all([scheduler.tick(db, { now, jobs }), scheduler.tick(db, { now, jobs })]);
    assert.strictEqual(runs, 1);
    assert.strictEqual(a.ran + b.ran, 1);
    assert.strictEqual(a.lost + b.lost, 1);
  });

  await test('scheduler: a server asleep for hours skips the old run (no 9 pm absence SMS), and runs the next one', async () => {
    const db = fakeDb();
    const t0 = new Date('2026-11-30T04:00:00Z');
    await scheduler.seedAllSchedules(db, t0);
    await scheduler.saveSchedule(db, 'I1', 'ABSENCE_ALERT', { mode: 'DAILY', times: ['10:00'] }, { now: t0 });
    onlyAbsence(db);
    let runs = 0;
    const jobs = { ABSENCE_ALERT: { run: async () => { runs += 1; return { sent: 0 }; } } };
    const r = await scheduler.tick(db, { now: new Date('2026-11-30T15:30:00Z'), jobs }); // 21:00 IST
    assert.strictEqual(r.skipped, 1);
    assert.strictEqual(runs, 0);
    const skip = db._runs.find((x) => x.status === 'SKIPPED');
    assert.match(skip.message, /server was not running/);
    // within 2 hours late is still fine
    await scheduler.tick(db, { now: new Date('2026-12-01T06:00:00Z'), jobs }); // 11:30 IST, 1.5 h late
    assert.strictEqual(runs, 1);
  });

  await test('scheduler: immediate / off / paused / suspended schools are never run', async () => {
    const db = fakeDb();
    const t0 = new Date('2026-11-30T04:00:00Z');
    await scheduler.seedAllSchedules(db, t0);
    const fee = db._schedules.find((x) => x.institutionId === 'I2' && x.jobKey === 'FEE_REMINDER');
    await scheduler.setPlatformPause(db, 'I2', 'FEE_REMINDER', true, t0);
    assert.strictEqual(fee.pausedByPlatform, true);
    assert.strictEqual(fee.nextRunAt, null);
    let ran = [];
    const jobs = Object.fromEntries(['ABSENCE_ALERT', 'FEE_REMINDER', 'WEEKLY_DIGEST', 'ADMISSION_FOLLOWUP'].map((k) => [k, { run: async (i) => { ran.push(`${i}:${k}`); return {}; } }]));
    await scheduler.tick(db, { now: new Date('2026-11-30T05:00:00Z'), jobs }); // 10:30 IST
    assert.deepStrictEqual(ran.sort(), ['I1:FEE_REMINDER'], 'absence is "immediately" by default; I2 fees paused; 09:00 follow-ups already passed when set up → tomorrow');
    await scheduler.setPlatformPause(db, 'I2', 'FEE_REMINDER', false, new Date('2026-11-30T05:00:00Z'));
    assert.strictEqual(fee.nextRunAt.toISOString(), '2026-12-01T04:30:00.000Z', 'resumed → next 10:00');
    ran = [];
    db._institutions[0].status = 'SUSPENDED';
    await scheduler.tick(db, { now: new Date('2026-12-01T05:00:00Z'), jobs });
    assert.ok(!ran.some((r) => r.startsWith('I1')), 'a suspended school is not run');
  });

  await test('scheduler: the old FEE_REMINDERS_JOB=off switch is honoured; a crash is recorded as FAILED', async () => {
    const db = fakeDb();
    await scheduler.seedAllSchedules(db, new Date('2026-11-30T04:00:00Z'));
    const row = db._schedules.find((x) => x.institutionId === 'I1' && x.jobKey === 'FEE_REMINDER');
    const before = process.env.FEE_REMINDERS_JOB;
    process.env.FEE_REMINDERS_JOB = 'off';
    try {
      let called = false;
      const run = await scheduler.runJob(db, row, { jobs: { FEE_REMINDER: { killSwitch: 'FEE_REMINDERS_JOB', run: async () => { called = true; } } } });
      assert.strictEqual(run.status, 'SKIPPED');
      assert.ok(!called);
    } finally {
      if (before === undefined) delete process.env.FEE_REMINDERS_JOB; else process.env.FEE_REMINDERS_JOB = before;
    }
    const bad = await scheduler.runJob(db, row, { jobs: { FEE_REMINDER: { run: async () => { throw new Error('gateway down'); } } } });
    assert.deepStrictEqual([bad.status, bad.message], ['FAILED', 'gateway down']);
    assert.strictEqual(row.lastStatus, 'FAILED');
  });

  await test('the screen never shows a next run that has gone by: "due now" within 2 hours, else the real next time', () => {
    const row = { jobKey: 'FEE_REMINDER', enabled: true, mode: 'DAILY', times: ['10:00'], daysOfWeek: null, timezone: 'Asia/Kolkata', pausedByPlatform: false, nextRunAt: new Date('2026-12-03T04:30:00Z') };
    const soon = scheduler.present(row, new Date('2026-12-03T05:00:00Z')); // 10:30 IST, 30 min late
    assert.deepStrictEqual([soon.dueNow, soon.nextRunAt.toISOString()], [true, '2026-12-03T04:30:00.000Z']);
    const late = scheduler.present(row, new Date('2026-12-03T15:00:00Z')); // 20:30 IST: it will be skipped
    assert.deepStrictEqual([late.dueNow, late.nextRunAt.toISOString()], [false, '2026-12-04T04:30:00.000Z'], 'tomorrow 10:00');
    const fine = scheduler.present(row, new Date('2026-12-03T03:00:00Z'));
    assert.deepStrictEqual([fine.dueNow, fine.nextRunAt.toISOString()], [false, '2026-12-03T04:30:00.000Z']);
  });

  await test('a run skipped because the server was asleep records when it was looked at', async () => {
    const db = fakeDb();
    const t0 = new Date('2026-11-30T04:00:00Z');
    await scheduler.seedAllSchedules(db, t0);
    await scheduler.saveSchedule(db, 'I1', 'ABSENCE_ALERT', { mode: 'DAILY', times: ['10:00'] }, { now: t0 });
    onlyAbsence(db);
    const now = new Date('2026-11-30T15:30:00Z');
    await scheduler.tick(db, { now, jobs: { ABSENCE_ALERT: { run: async () => ({}) } } });
    const row = db._schedules.find((x) => x.institutionId === 'I1' && x.jobKey === 'ABSENCE_ALERT');
    assert.deepStrictEqual([row.lastStatus, row.lastRunAt && row.lastRunAt.toISOString()], ['SKIPPED', now.toISOString()]);
  });

  // ---------------------------------------------------------------- absence SMS
  await test('absence SMS: once per child per day — a second period or teacher does not text again', async () => {
    const db = fakeDb();
    db._students.push(student('S1'), student('S2'), student('S3', null));
    const sent = [];
    const deps = smsDeps(sent);
    const p1 = await alerts.sendAbsenceAlerts({ institutionId: 'I1', studentIds: ['S1', 'S2', 'S3'], dayKey: '2026-11-30', db, deps });
    assert.deepStrictEqual([p1.sent, p1.noPhone], [2, 1]);
    const p2 = await alerts.sendAbsenceAlerts({ institutionId: 'I1', studentIds: ['S1', 'S2'], dayKey: '2026-11-30', db, deps });
    assert.deepStrictEqual([p2.sent, p2.already], [0, 2]);
    const both = await Promise.all([1, 2].map(() => alerts.sendAbsenceAlerts({ institutionId: 'I1', studentIds: ['S1'], dayKey: '2026-12-01', db, deps })));
    assert.strictEqual(both[0].sent + both[1].sent, 1, 'two teachers at the same moment → one SMS');
    assert.strictEqual(sent.length, 3);
    assert.strictEqual(sent[0].message, 'ABSENT:Kid S1');
  });

  await test('absence SMS: a failed SMS is not counted as told, so it is tried again; the admin\'s resend always sends', async () => {
    const db = fakeDb();
    db._students.push(student('S1'));
    const sent = [];
    let down = true;
    const deps = smsDeps(sent, { fail: () => down });
    assert.strictEqual((await alerts.sendAbsenceAlerts({ institutionId: 'I1', studentIds: ['S1'], dayKey: '2026-11-30', db, deps })).failed, 1);
    assert.strictEqual(db._logs.length, 0, 'claim released');
    down = false;
    assert.strictEqual((await alerts.sendAbsenceAlerts({ institutionId: 'I1', studentIds: ['S1'], dayKey: '2026-11-30', db, deps })).sent, 1);
    const manual = await alerts.sendAbsenceAlerts({ institutionId: 'I1', studentIds: ['S1'], dayKey: '2026-11-30', trigger: 'MANUAL', db, deps });
    assert.strictEqual(manual.sent, 1);
    assert.strictEqual(sent[1].message, 'ABSENT_REMINDER:Kid S1');
    assert.strictEqual(db._logs.length, 1);
  });

  await test('absence SMS: platform / school switch off → nothing sent (and the reason is given)', async () => {
    const db = fakeDb();
    db._students.push(student('S1'));
    const sent = [];
    const r = await alerts.sendAbsenceAlerts({ institutionId: 'I1', studentIds: ['S1'], dayKey: '2026-11-30', db, deps: { ...smsDeps(sent), blockedReason: async () => 'Attendance SMS is turned off' } });
    assert.strictEqual(r.blocked, 'Attendance SMS is turned off');
    assert.strictEqual(sent.length, 0);
  });

  await test('absence SMS at the school\'s time: latest record decides; children already told are left out', async () => {
    const db = fakeDb();
    db._students.push(student('S1'), student('S2'), student('S3'));
    const day = new Date('2026-11-30T00:00:00Z');
    const rec = (studentId, status, periodNumber, date = day) => ({ studentId, status, session: { institutionId: 'I1', date, periodNumber, createdAt: new Date() } });
    db._records.push(
      rec('S1', 'ABSENT', 1), rec('S1', 'ABSENT', 2), // absent all morning → told once
      rec('S2', 'ABSENT', 1), rec('S2', 'PRESENT', 3), // came late → not told
      rec('S3', 'ABSENT', 1),
      rec('S1', 'ABSENT', 1, new Date('2026-11-29T00:00:00Z')), // yesterday: ignored
    );
    db._logs.push({ institutionId: 'I1', studentId: 'S3', date: day }); // S3's parent already told (immediately)
    const sent = [];
    const r = await alerts.runScheduledAbsenceAlerts('I1', { now: new Date('2026-11-30T05:30:00Z'), timezone: 'Asia/Kolkata', db, deps: smsDeps(sent) });
    assert.strictEqual(r.sent, 1);
    assert.deepStrictEqual(sent.map((m) => m.message), ['ABSENT:Kid S1']);
    assert.match(r.message, /1 parent told/);
    const again = await alerts.runScheduledAbsenceAlerts('I1', { now: new Date('2026-11-30T09:30:00Z'), timezone: 'Asia/Kolkata', db, deps: smsDeps(sent) });
    assert.strictEqual(again.sent, 0, 'a second time that day tells nobody twice');
  });

  await test('absence plan: no row yet → immediately (as before); off; paused; at a time', async () => {
    const row = (r) => ({ automationSchedule: { findUnique: async () => r } });
    assert.strictEqual((await alerts.absenceAlertPlan('I1', row(null))).mode, 'IMMEDIATE');
    assert.strictEqual((await alerts.absenceAlertPlan('I1', row({ enabled: false, mode: 'DAILY' }))).mode, 'OFF');
    assert.strictEqual((await alerts.absenceAlertPlan('I1', row({ enabled: true, pausedByPlatform: true, mode: 'DAILY' }))).mode, 'OFF');
    const at = new Date('2026-11-30T05:30:00Z');
    assert.deepStrictEqual(await alerts.absenceAlertPlan('I1', row({ enabled: true, mode: 'DAILY', nextRunAt: at, timezone: 'Asia/Kolkata' })), { mode: 'SCHEDULED', at, timezone: 'Asia/Kolkata' });
    assert.strictEqual(alerts.sessionDayKey(new Date('2026-11-30')), '2026-11-30');
  });

  // ---------------------------------------------------------------- the wake-up URL
  await test('wake-up URL: hidden without a secret; a wrong secret is refused', async () => {
    const res = () => { const r = { code: 200 }; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
    const before = process.env.AUTOMATION_TICK_SECRET;
    try {
      delete process.env.AUTOMATION_TICK_SECRET;
      assert.strictEqual((await scheduler.tickHandler({ headers: {} }, res())).code, 404);
      process.env.AUTOMATION_TICK_SECRET = 'short';
      assert.strictEqual((await scheduler.tickHandler({ headers: { 'x-automation-secret': 'short' } }, res())).code, 404, 'a weak secret counts as not set');
      process.env.AUTOMATION_TICK_SECRET = 'a-long-random-secret-123456';
      assert.strictEqual((await scheduler.tickHandler({ headers: {} }, res())).code, 401);
      assert.strictEqual((await scheduler.tickHandler({ headers: { 'x-automation-secret': 'a-long-random-secret-12345X' } }, res())).code, 401);
      assert.strictEqual((await scheduler.tickHandler({ headers: { authorization: 'Bearer nope' } }, res())).code, 401);
    } finally {
      if (before === undefined) delete process.env.AUTOMATION_TICK_SECRET; else process.env.AUTOMATION_TICK_SECRET = before;
    }
  });

  await test('wiring: servers start the scheduler (not the old fixed-time jobs); staff save reports the plan', () => {
    const fs = require('fs');
    const path = require('path');
    const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');
    for (const f of ['../server/server.js', '../IntituteAdmin_Backend/src/server.js']) {
      const s = read(f);
      assert.ok(/startAutomationScheduler\(\)/.test(s), `${f} starts the scheduler`);
      assert.ok(!/startFeeReminderJob\(\)|startWeeklyDigestJob\(\)|startAdmissionFollowUpJob\(\)/.test(s), `${f}: old timers removed`);
    }
    const staff = read('../Staff_backend/src/controllers/attendanceController.js');
    assert.ok(/absenceAlertPlan\(req\.institutionId\)/.test(staff) && /absenceAlertsAt/.test(staff));
    assert.ok(/sendAbsenceAlerts\(/.test(staff) && !/smsText\('ABSENT'/.test(staff), 'staff SMS goes through the once-a-day sender');
    assert.ok(/'\/automation\/tick'/.test(read('../IntituteAdmin_Backend/src/routes/publicRoutes.js')));
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
