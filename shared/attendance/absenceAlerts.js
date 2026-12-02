/**
 * Absence SMS to parents: when, and only once a day.
 *
 * Each school chooses (Settings → Automated messages → Absence SMS):
 *   IMMEDIATE – the SMS goes when the teacher saves attendance (the default, as before)
 *   at a time – e.g. 11:00: one SMS for every child still absent at that time
 * Either way a parent gets ONE absence SMS per child per day — never one per period. The AttendanceAlertLog row
 * (unique per student + day) is the claim: it is written before the SMS is sent, so two teachers saving at the same
 * moment, or the scheduler on two servers, can never both send. If the SMS fails the row is removed again, so the
 * next save / run can still tell the parent.
 *
 * At a scheduled time the child's LATEST record that day decides: absent in period 1 but marked present in period 3
 * (arrived late) → no SMS.
 */
const prisma = require('../database/client');
const logger = require('../utils/logger');
const { localDayKey } = require('../automation/cron');

const DEFAULT_TZ = 'Asia/Kolkata';
const DAY_MS = 24 * 60 * 60 * 1000;

const phoneOf = (student) => {
  const p = student.parents?.[0]?.parent;
  return p?.fatherPhone || p?.motherPhone || p?.guardianPhone || null;
};

/** The calendar day a session belongs to ("YYYY-MM-DD"). Session dates are stored as midnight UTC of that day. */
const sessionDayKey = (date) => new Date(date).toISOString().slice(0, 10);

/**
 * When will this school's parents be told?
 * → { mode: 'IMMEDIATE' | 'SCHEDULED' | 'OFF', at: Date|null, timezone }
 */
const absenceAlertPlan = async (institutionId, db = prisma) => {
  const row = await db.automationSchedule.findUnique({ where: { institutionId_jobKey: { institutionId, jobKey: 'ABSENCE_ALERT' } } }).catch(() => null);
  const timezone = row?.timezone || DEFAULT_TZ;
  if (!row) return { mode: 'IMMEDIATE', at: null, timezone }; // not set up yet → the old behaviour
  if (!row.enabled || row.pausedByPlatform) return { mode: 'OFF', at: null, timezone };
  if (row.mode === 'IMMEDIATE') return { mode: 'IMMEDIATE', at: null, timezone };
  return { mode: 'SCHEDULED', at: row.nextRunAt || null, timezone };
};

/** Is the platform / school letting absence SMS go at all? → null if yes, else the reason. */
const blockedReason = async (institutionId, db) => {
  const { isFeatureEnabled } = require('../features/resolveFeatures');
  if (!(await isFeatureEnabled(institutionId, 'attendance.absentee_sms'))) return 'Absentee SMS is switched off for this institution by the platform';
  const settings = await db.institutionSettings.findUnique({ where: { institutionId }, select: { staffAttendanceSmsEnabled: true } });
  if (settings && settings.staffAttendanceSmsEnabled === false) return 'Attendance SMS is turned off in Settings → SMS Gateway';
  return null;
};

/**
 * Sends the absence SMS for these students for one day — at most once per child per day.
 * trigger: IMMEDIATE (teacher saved) | SCHEDULE (the school's time) | MANUAL (admin's "send again": always sends)
 * → { sent, already, noPhone, failed, blocked? }
 */
const sendAbsenceAlerts = async ({ institutionId, studentIds, dayKey, trigger = 'IMMEDIATE', staffId = null, db = prisma, deps = {} }) => {
  const out = { sent: 0, already: 0, noPhone: 0, failed: 0 };
  const ids = [...new Set(studentIds || [])];
  if (!ids.length) return out;
  if (trigger !== 'MANUAL') {
    const reason = await (deps.blockedReason || blockedReason)(institutionId, db);
    if (reason) return { ...out, blocked: reason };
  }
  const send = deps.sendSMS || require('../utils/notifications').sendSMSNotification;
  const smsLang = deps.smsLanguage || require('../sms/smsLanguage');
  const date = new Date(`${dayKey}T00:00:00.000Z`);

  const students = await db.student.findMany({
    where: { id: { in: ids }, institutionId },
    select: {
      id: true, firstName: true, lastName: true,
      parents: { include: { parent: { select: { fatherPhone: true, motherPhone: true, guardianPhone: true } } } },
    },
  });
  const langs = await smsLang.languagesForStudents(db, institutionId, students.map((s) => s.id));

  for (const student of students) {
    const phone = phoneOf(student);
    if (!phone) { out.noPhone += 1; continue; }
    const key = { studentId_date: { studentId: student.id, date } };
    if (trigger === 'MANUAL') {
      await db.attendanceAlertLog.upsert({ where: key, create: { institutionId, studentId: student.id, date, trigger }, update: { trigger, sentAt: new Date() } }).catch(() => {});
    } else {
      try {
        await db.attendanceAlertLog.create({ data: { institutionId, studentId: student.id, date, trigger } });
      } catch (err) {
        if (err?.code === 'P2002') { out.already += 1; continue; } // the parent was already told today
        throw err;
      }
    }
    const name = `${student.firstName} ${student.lastName}`.trim();
    const ok = await send({
      to: phone,
      message: smsLang.smsText(trigger === 'MANUAL' ? 'ABSENT_REMINDER' : 'ABSENT', langs.get(student.id), { name }),
      institutionId,
      purpose: 'ATTENDANCE_ALERT',
      ...(staffId ? { sentByStaffId: staffId } : {}),
    }).catch((err) => { logger.error(`Absence SMS failed: ${err.message}`); return false; });
    if (ok) {
      out.sent += 1;
    } else {
      out.failed += 1;
      // not delivered → free the claim so a later save / run can still tell the parent
      if (trigger !== 'MANUAL') await db.attendanceAlertLog.delete({ where: key }).catch(() => {});
    }
  }
  return out;
};

/**
 * The school's chosen time: one SMS for every child whose latest record today is ABSENT and whose parent has not
 * been told yet. → { sent, message, skipped? }
 */
const runScheduledAbsenceAlerts = async (institutionId, { now = new Date(), timezone = DEFAULT_TZ, db = prisma, deps = {} } = {}) => {
  const dayKey = localDayKey(now, timezone);
  const dayStart = new Date(`${dayKey}T00:00:00.000Z`);
  const records = await db.attendanceRecord.findMany({
    where: {
      session: { institutionId, date: { gte: dayStart, lt: new Date(dayStart.getTime() + DAY_MS) } },
      student: { attendanceAlertLogs: { none: { date: dayStart } } },
    },
    select: { studentId: true, status: true, session: { select: { periodNumber: true, createdAt: true } } },
  });
  // each child's latest record that day
  const latest = new Map();
  for (const r of records) {
    const prev = latest.get(r.studentId);
    const later = !prev
      || (r.session.periodNumber ?? 0) > (prev.session.periodNumber ?? 0)
      || ((r.session.periodNumber ?? 0) === (prev.session.periodNumber ?? 0) && new Date(r.session.createdAt) > new Date(prev.session.createdAt));
    if (later) latest.set(r.studentId, r);
  }
  const absent = [...latest.values()].filter((r) => r.status === 'ABSENT').map((r) => r.studentId);
  if (!absent.length) return { sent: 0, message: records.length ? 'No child is absent (or every parent was already told)' : 'No attendance taken yet today' };

  const r = await sendAbsenceAlerts({ institutionId, studentIds: absent, dayKey, trigger: 'SCHEDULE', db, deps });
  if (r.blocked) return { sent: 0, skipped: r.blocked };
  const parts = [`${r.sent} parent${r.sent === 1 ? '' : 's'} told`];
  if (r.noPhone) parts.push(`${r.noPhone} without a phone number`);
  if (r.failed) parts.push(`${r.failed} SMS failed (will be tried at the next run)`);
  if (r.already) parts.push(`${r.already} already told`);
  return { sent: r.sent, message: parts.join(', ') };
};

module.exports = { absenceAlertPlan, sendAbsenceAlerts, runScheduledAbsenceAlerts, sessionDayKey, blockedReason, phoneOf };
