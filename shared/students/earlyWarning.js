/**
 * Student early warning — a simple, explainable score (no AI) that flags students who are slipping,
 * so a teacher can act before the final exams.
 *
 * Signals (each can be switched off and its limits changed by the Institute Admin):
 *   ATTENDANCE  % attended in the last N days (below 75% = watch, below 65% = at risk) and a fall of
 *               15+ points against the N days before
 *   MARKS       the latest exam: subjects failed (1 = watch, 2+ = at risk), average below 40%, and a fall
 *               of 15+ points in the average against the exam before
 *   HOMEWORK    assignments for the student's class due in the last N days and not submitted
 *   DISCIPLINE  a major / severe incident, or 2+ minor ones, in the last N days
 *   FEES        fees overdue for 60+ days — Institute Admin only: teachers never see fee information,
 *               so every student has a second score/level without it (staffScore / staffLevel)
 *
 * Points add up (max 100): 40+ = AT_RISK, 20+ = WATCH, else OK. Every point comes with a plain-words
 * reason ("Attendance 62% in the last 30 days (was 91%)").
 *
 * computeInstitution() runs every night (earlyWarningJob.js) and on "Recalculate now". It writes only
 * students who are or were flagged, and tells a class teacher in-app when one of their students newly
 * turns AT_RISK. Parents are never told automatically — staff decide (messageParents).
 */
const { formatClassLabel } = require('../utils/classLabel');
const { NotFoundError, ValidationError, AuthorizationError } = require('../errors/customErrors');

const DAY = 24 * 60 * 60 * 1000;
const ATTENDED = ['PRESENT', 'LATE', 'ON_DUTY'];
const LEVELS = ['OK', 'WATCH', 'AT_RISK'];
const ACTIONS = {
  CALLED_PARENT: 'Called the parent',
  MET_PARENT: 'Met the parent',
  COUNSELLING: 'Counselling',
  EXTRA_CLASSES: 'Extra classes / remedial',
  MESSAGE_SENT: 'Message sent to parents',
  NOTE: 'Note',
};

const DEFAULTS = {
  watchScore: 20,
  riskScore: 40,
  attendance: { on: true, days: 30, watchPct: 75, riskPct: 65, dropPct: 15, minRecords: 5 },
  marks: { on: true, days: 180, lowAvgPct: 40, dropPct: 15 },
  homework: { on: true, days: 30, missing: 3 },
  discipline: { on: true, days: 60 },
  fees: { on: true, overdueDays: 60 },
};

const round1 = (n) => Math.round(n * 10) / 10;
const clampInt = (v, min, max, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };
const dayKey = (d) => new Date(d.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10); // IST date

// ------------------------------------------------------------------ settings
const merge = (saved) => {
  const s = saved && typeof saved === 'object' ? saved : {};
  const out = { watchScore: s.watchScore ?? DEFAULTS.watchScore, riskScore: s.riskScore ?? DEFAULTS.riskScore, lastRunAt: s.lastRunAt || null };
  for (const k of ['attendance', 'marks', 'homework', 'discipline', 'fees']) out[k] = { ...DEFAULTS[k], ...(s[k] || {}) };
  return out;
};

const settingsOf = async (db, institutionId) => {
  const row = await db.institutionSettings.findUnique({ where: { institutionId }, select: { earlyWarning: true } });
  return merge(row?.earlyWarning);
};

/** Validates and saves the limits (Institute Admin). */
const saveSettings = async (db, institutionId, body = {}) => {
  const cur = await settingsOf(db, institutionId);
  const b = body || {};
  const on = (sig) => (b[sig]?.on === undefined ? cur[sig].on : Boolean(b[sig].on));
  const next = {
    watchScore: clampInt(b.watchScore, 5, 95, cur.watchScore),
    riskScore: clampInt(b.riskScore, 10, 100, cur.riskScore),
    lastRunAt: cur.lastRunAt,
    attendance: {
      on: on('attendance'),
      days: clampInt(b.attendance?.days, 7, 120, cur.attendance.days),
      watchPct: clampInt(b.attendance?.watchPct, 1, 100, cur.attendance.watchPct),
      riskPct: clampInt(b.attendance?.riskPct, 1, 100, cur.attendance.riskPct),
      dropPct: clampInt(b.attendance?.dropPct, 1, 100, cur.attendance.dropPct),
      minRecords: clampInt(b.attendance?.minRecords, 1, 100, cur.attendance.minRecords),
    },
    marks: {
      on: on('marks'),
      days: clampInt(b.marks?.days, 30, 400, cur.marks.days),
      lowAvgPct: clampInt(b.marks?.lowAvgPct, 1, 100, cur.marks.lowAvgPct),
      dropPct: clampInt(b.marks?.dropPct, 1, 100, cur.marks.dropPct),
    },
    homework: { on: on('homework'), days: clampInt(b.homework?.days, 7, 120, cur.homework.days), missing: clampInt(b.homework?.missing, 1, 50, cur.homework.missing) },
    discipline: { on: on('discipline'), days: clampInt(b.discipline?.days, 7, 365, cur.discipline.days) },
    fees: { on: on('fees'), overdueDays: clampInt(b.fees?.overdueDays, 1, 365, cur.fees.overdueDays) },
  };
  if (next.riskScore <= next.watchScore) throw new ValidationError('"At risk" must need more points than "Watch"');
  if (next.attendance.riskPct > next.attendance.watchPct) throw new ValidationError('The "at risk" attendance limit must be at or below the "watch" limit');
  await db.institutionSettings.upsert({ where: { institutionId }, update: { earlyWarning: next }, create: { institutionId, earlyWarning: next } });
  return next;
};

// ------------------------------------------------------------------ signals (one institution, batched)
const attendanceSignal = async (db, institutionId, cfg, now) => {
  const cur = new Date(now.getTime() - cfg.days * DAY);
  const prev = new Date(cur.getTime() - cfg.days * DAY);
  const count = async (from, to) => {
    const groups = await db.attendanceRecord.groupBy({
      by: ['studentId', 'status'],
      _count: { _all: true },
      where: { session: { institutionId, date: { gte: from, lt: to } }, student: { institutionId, deletedAt: null, status: 'ACTIVE' } },
    });
    const per = new Map();
    groups.forEach((g) => {
      const e = per.get(g.studentId) || { total: 0, attended: 0 };
      e.total += g._count._all;
      if (ATTENDED.includes(g.status)) e.attended += g._count._all;
      per.set(g.studentId, e);
    });
    return per;
  };
  const [now30, before] = await Promise.all([count(cur, now), count(prev, cur)]);
  const out = new Map();
  for (const [id, e] of now30) {
    if (e.total < cfg.minRecords) continue;
    const pct = round1((e.attended / e.total) * 100);
    const b = before.get(id);
    const was = b && b.total >= cfg.minRecords ? round1((b.attended / b.total) * 100) : null;
    const reasons = [];
    const wasText = was != null && was - pct >= 5 ? ` (was ${was}%)` : '';
    if (pct < cfg.riskPct) reasons.push({ signal: 'ATTENDANCE', points: 40, text: `Attendance ${pct}% in the last ${cfg.days} days${wasText}` });
    else if (pct < cfg.watchPct) reasons.push({ signal: 'ATTENDANCE', points: 20, text: `Attendance ${pct}% in the last ${cfg.days} days${wasText}` });
    if (was != null && was - pct >= cfg.dropPct) {
      if (reasons.length) reasons[0].points += 10;
      else reasons.push({ signal: 'ATTENDANCE', points: 10, text: `Attendance fell from ${was}% to ${pct}%` });
    }
    if (reasons.length) out.set(id, reasons);
  }
  return out;
};

const marksSignal = async (db, institutionId, cfg, now) => {
  const from = new Date(now.getTime() - cfg.days * DAY);
  const marks = await db.studentMark.findMany({
    where: { isAbsent: false, examSchedule: { examDate: { gte: from, lte: now }, exam: { institutionId } }, student: { institutionId, deletedAt: null, status: 'ACTIVE' } },
    select: { studentId: true, marksObtained: true, examSchedule: { select: { examId: true, examDate: true, maxMarks: true, passMarks: true, subject: { select: { name: true } }, exam: { select: { name: true } } } } },
    take: 300000,
  });
  // student → exam → { name, date, got, max, failed[] }
  const per = new Map();
  marks.forEach((m) => {
    const s = m.examSchedule;
    if (!(s.maxMarks > 0)) return;
    const exams = per.get(m.studentId) || new Map();
    const e = exams.get(s.examId) || { name: s.exam?.name || 'Exam', date: s.examDate, got: 0, max: 0, failed: [] };
    e.got += m.marksObtained;
    e.max += s.maxMarks;
    if (s.examDate > e.date) e.date = s.examDate;
    if (m.marksObtained < s.passMarks) e.failed.push(s.subject?.name || 'Subject');
    exams.set(s.examId, e);
    per.set(m.studentId, exams);
  });
  const out = new Map();
  for (const [id, exams] of per) {
    const list = [...exams.values()].sort((a, b) => b.date - a.date);
    const last = list[0];
    const avg = round1((last.got / last.max) * 100);
    const failed = [...new Set(last.failed)];
    const reasons = [];
    if (failed.length >= 2) reasons.push({ signal: 'MARKS', points: 40, text: `Failed ${failed.length} subjects in ${last.name}: ${failed.slice(0, 4).join(', ')}${failed.length > 4 ? '…' : ''}` });
    else if (failed.length === 1) reasons.push({ signal: 'MARKS', points: 15, text: `Failed ${failed[0]} in ${last.name}` });
    if (avg < cfg.lowAvgPct) reasons.push({ signal: 'MARKS', points: 15, text: `Average ${avg}% in ${last.name}` });
    if (list[1]) {
      const prevAvg = round1((list[1].got / list[1].max) * 100);
      if (prevAvg - avg >= cfg.dropPct) reasons.push({ signal: 'MARKS', points: 15, text: `Average fell from ${prevAvg}% (${list[1].name}) to ${avg}% (${last.name})` });
    }
    if (reasons.length) out.set(id, reasons);
  }
  return out;
};

const homeworkSignal = async (db, institutionId, cfg, now, students) => {
  const from = new Date(now.getTime() - cfg.days * DAY);
  const assignments = await db.assignment.findMany({
    where: { institutionId, status: 'PUBLISHED', dueDate: { gte: from, lt: now } },
    select: { id: true, className: true },
  });
  if (!assignments.length) return new Map();
  const subs = await db.assignmentSubmission.findMany({ where: { assignmentId: { in: assignments.map((a) => a.id) } }, select: { assignmentId: true, studentId: true } });
  const done = new Set(subs.map((s) => `${s.assignmentId}|${s.studentId}`));
  const byClass = new Map();
  assignments.forEach((a) => { const l = byClass.get(a.className) || []; l.push(a.id); byClass.set(a.className, l); });
  const out = new Map();
  for (const s of students) {
    if (!s.course || !s.section) continue;
    const ids = byClass.get(formatClassLabel(s.course.name, s.section.name));
    if (!ids) continue;
    const missing = ids.filter((id) => !done.has(`${id}|${s.id}`)).length;
    if (missing >= cfg.missing) {
      out.set(s.id, [{ signal: 'HOMEWORK', points: missing >= cfg.missing * 2 ? 20 : 15, text: `${missing} of ${ids.length} homework not submitted in the last ${cfg.days} days` }]);
    }
  }
  return out;
};

const disciplineSignal = async (db, institutionId, cfg, now) => {
  const from = new Date(now.getTime() - cfg.days * DAY);
  const rows = await db.disciplineRecord.findMany({ where: { institutionId, incidentDate: { gte: from, lte: now } }, select: { studentId: true, category: true } });
  const per = new Map();
  rows.forEach((r) => {
    const e = per.get(r.studentId) || { serious: 0, minor: 0 };
    if (['MAJOR', 'SEVERE'].includes(String(r.category).toUpperCase())) e.serious += 1; else e.minor += 1;
    per.set(r.studentId, e);
  });
  const out = new Map();
  for (const [id, e] of per) {
    if (e.serious) out.set(id, [{ signal: 'DISCIPLINE', points: 20, text: `${e.serious} serious discipline incident${e.serious > 1 ? 's' : ''} in the last ${cfg.days} days` }]);
    else if (e.minor >= 2) out.set(id, [{ signal: 'DISCIPLINE', points: 10, text: `${e.minor} discipline incidents in the last ${cfg.days} days` }]);
  }
  return out;
};

const feeSignal = async (db, institutionId, cfg, now) => {
  const rows = await db.studentFeeAssignment.findMany({
    where: { dueAmount: { gt: 0 }, student: { institutionId, deletedAt: null, status: 'ACTIVE' } },
    select: { studentId: true, dueAmount: true, feeStructure: { select: { dueDate: true } }, installments: { select: { amount: true, paidAmount: true, dueDate: true, status: true } } },
    take: 50000,
  });
  const per = new Map();
  rows.forEach((a) => {
    let overdue = 0;
    let oldest = null;
    if (a.installments.length) {
      a.installments.forEach((i) => {
        const left = i.amount - i.paidAmount;
        if (i.status !== 'PAID' && left > 0.005 && i.dueDate < now) { overdue += left; if (!oldest || i.dueDate < oldest) oldest = i.dueDate; }
      });
    } else if (a.feeStructure?.dueDate && a.feeStructure.dueDate < now) { overdue = a.dueAmount; oldest = a.feeStructure.dueDate; }
    if (overdue <= 0.005) return;
    const e = per.get(a.studentId) || { overdue: 0, oldest };
    e.overdue += overdue;
    if (oldest < e.oldest) e.oldest = oldest;
    per.set(a.studentId, e);
  });
  const out = new Map();
  for (const [id, e] of per) {
    const days = Math.floor((now - e.oldest) / DAY);
    if (days >= cfg.overdueDays) out.set(id, [{ signal: 'FEES', points: 10, text: `Fees of ₹${Math.round(e.overdue).toLocaleString('en-IN')} overdue for ${days} days` }]);
  }
  return out;
};

// ------------------------------------------------------------------ scoring
const levelOf = (score, s) => (score >= s.riskScore ? 'AT_RISK' : score >= s.watchScore ? 'WATCH' : 'OK');
const reasonKey = (list) => JSON.stringify((Array.isArray(list) ? list : []).map((r) => [r.signal, r.points, r.text]));
const scoreOf = (reasons) => Math.min(100, reasons.reduce((t, r) => t + r.points, 0));

/** Pure: reasons → both levels. Exported for tests. */
const assess = (reasons, settings) => {
  const sorted = [...reasons].sort((a, b) => b.points - a.points);
  const score = scoreOf(sorted);
  const staffScore = scoreOf(sorted.filter((r) => r.signal !== 'FEES'));
  return { reasons: sorted, score, level: levelOf(score, settings), staffScore, staffLevel: levelOf(staffScore, settings) };
};

const pushHistory = (history, now, score, level) => {
  const h = Array.isArray(history) ? [...history] : [];
  const d = dayKey(now);
  const last = h[h.length - 1];
  if (last && last.d === d) h[h.length - 1] = { d, s: score, l: level };
  else if (!last || last.l !== level || Math.abs(last.s - score) >= 5 || (now - new Date(last.d)) >= 7 * DAY) h.push({ d, s: score, l: level });
  return h.slice(-20);
};

/**
 * Recompute every active student of one institution. Returns counts.
 * notify: tell class teachers about students who newly turned AT_RISK (the nightly run does; tests may not).
 */
const computeInstitution = async (db, institutionId, { now = new Date(), notify = true } = {}) => {
  const settings = await settingsOf(db, institutionId);
  const students = await db.student.findMany({
    where: { institutionId, deletedAt: null, status: 'ACTIVE' },
    select: { id: true, firstName: true, lastName: true, sectionId: true, course: { select: { name: true } }, section: { select: { name: true, classTeacher: { select: { userId: true, status: true } } } } },
  });
  const none = async () => new Map();
  const [att, mk, hw, dc, fe] = await Promise.all([
    settings.attendance.on ? attendanceSignal(db, institutionId, settings.attendance, now) : none(),
    settings.marks.on ? marksSignal(db, institutionId, settings.marks, now) : none(),
    settings.homework.on ? homeworkSignal(db, institutionId, settings.homework, now, students) : none(),
    settings.discipline.on ? disciplineSignal(db, institutionId, settings.discipline, now) : none(),
    settings.fees.on ? feeSignal(db, institutionId, settings.fees, now) : none(),
  ]);
  const existing = new Map((await db.studentRisk.findMany({ where: { institutionId } })).map((r) => [r.studentId, r]));

  const counts = { students: students.length, WATCH: 0, AT_RISK: 0, changed: 0, newlyAtRisk: 0 };
  const writes = [];
  const alerts = new Map(); // class teacher userId → [names]
  for (const s of students) {
    const reasons = [att, mk, hw, dc, fe].flatMap((m) => m.get(s.id) || []);
    const a = assess(reasons, settings);
    if (a.level !== 'OK') counts[a.level] += 1;
    const prev = existing.get(s.id);
    if (!prev && a.level === 'OK') continue; // never flagged: no row
    // compare values, not JSON text (Postgres jsonb stores object keys in its own order)
    const same = prev && prev.level === a.level && prev.score === a.score && prev.staffLevel === a.staffLevel && reasonKey(prev.reasons) === reasonKey(a.reasons);
    if (same) continue;
    counts.changed += 1;
    const data = {
      level: a.level, score: a.score, staffLevel: a.staffLevel, staffScore: a.staffScore, reasons: a.reasons,
      history: pushHistory(prev?.history, now, a.score, a.level), computedAt: now,
      ...(prev && prev.level === a.level ? {} : { levelSince: now }),
    };
    writes.push(prev ? db.studentRisk.update({ where: { id: prev.id }, data }) : db.studentRisk.create({ data: { institutionId, studentId: s.id, ...data } }));
    if (a.staffLevel === 'AT_RISK' && prev?.staffLevel !== 'AT_RISK') {
      counts.newlyAtRisk += 1;
      const t = s.section?.classTeacher;
      if (t?.userId && t.status === 'ACTIVE') { const l = alerts.get(t.userId) || []; l.push(`${s.firstName} ${s.lastName}`.trim()); alerts.set(t.userId, l); }
    }
  }
  for (let i = 0; i < writes.length; i += 200) await db.$transaction(writes.slice(i, i + 200));
  await db.institutionSettings.upsert({ where: { institutionId }, update: { earlyWarning: { ...settings, lastRunAt: now } }, create: { institutionId, earlyWarning: { ...settings, lastRunAt: now } } });

  if (notify && alerts.size) {
    const { pushNotificationsBatch } = require('../utils/notificationCenter');
    const items = [...alerts].map(([userId, names]) => ({
      userIds: [userId], institutionId, type: 'EARLY_WARNING',
      title: names.length === 1 ? `${names[0]} needs attention` : `${names.length} students in your class need attention`,
      message: `Now marked "at risk": ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` +${names.length - 5} more` : ''}. See Students at Risk for the reasons.`,
      link: '/staff/students/at-risk',
    }));
    await pushNotificationsBatch(items).catch(() => {});
  }
  return counts;
};

// ------------------------------------------------------------------ reading (admin = everything, staff = their scope, no fees)
/**
 * scope: { admin: true } or { sectionIds: [...] } (staff: class-teacher sections; null = whole school).
 * Filters: level (WATCH | AT_RISK | ALL, default flagged = WATCH + AT_RISK), sectionId, courseId, q.
 */
const listRisks = async (db, institutionId, scope, { level, sectionId, courseId, q, followUpDue } = {}) => {
  const admin = Boolean(scope.admin);
  const lf = admin ? 'level' : 'staffLevel';
  const where = { institutionId };
  if (level === 'ALL') where[lf] = { in: LEVELS };
  else if (LEVELS.includes(level)) where[lf] = level;
  else where[lf] = { in: ['WATCH', 'AT_RISK'] };
  if (followUpDue) where.followUpAt = { lte: new Date() };
  const studentWhere = { deletedAt: null, status: 'ACTIVE' };
  if (!admin && scope.sectionIds) studentWhere.sectionId = { in: scope.sectionIds };
  if (sectionId) studentWhere.sectionId = !admin && scope.sectionIds && !scope.sectionIds.includes(sectionId) ? '__none__' : sectionId;
  if (courseId) studentWhere.courseId = courseId;
  if (q && String(q).trim()) {
    const t = String(q).trim();
    studentWhere.OR = [{ firstName: { contains: t, mode: 'insensitive' } }, { lastName: { contains: t, mode: 'insensitive' } }, { admissionNumber: { contains: t, mode: 'insensitive' } }];
  }
  where.student = studentWhere;
  const rows = await db.studentRisk.findMany({
    where,
    orderBy: [{ [admin ? 'score' : 'staffScore']: 'desc' }, { levelSince: 'asc' }],
    take: 1000,
    select: {
      studentId: true, level: true, score: true, staffLevel: true, staffScore: true, reasons: true, levelSince: true, followUpAt: true, computedAt: true,
      student: { select: { firstName: true, lastName: true, admissionNumber: true, rollNumber: true, sectionId: true, course: { select: { name: true } }, section: { select: { name: true } } } },
    },
  });
  const ids = rows.map((r) => r.studentId);
  const lastNotes = ids.length ? await db.studentRiskNote.findMany({ where: { institutionId, studentId: { in: ids } }, orderBy: { createdAt: 'desc' }, distinct: ['studentId'], select: { studentId: true, action: true, createdAt: true, authorName: true } }) : [];
  const noteBy = new Map(lastNotes.map((n) => [n.studentId, n]));
  const items = rows.map((r) => shape(r, admin, noteBy.get(r.studentId)));
  const summary = { WATCH: 0, AT_RISK: 0 };
  items.forEach((i) => { if (summary[i.level] !== undefined) summary[i.level] += 1; });
  const settings = await settingsOf(db, institutionId);
  return { items, summary, lastRunAt: settings.lastRunAt };
};

const shape = (r, admin, lastNote) => ({
  studentId: r.studentId,
  name: `${r.student.firstName} ${r.student.lastName}`.trim(),
  admissionNumber: r.student.admissionNumber,
  rollNumber: r.student.rollNumber,
  sectionId: r.student.sectionId,
  className: [r.student.course?.name, r.student.section?.name].filter(Boolean).join(' · ') || '—',
  level: admin ? r.level : r.staffLevel,
  score: admin ? r.score : r.staffScore,
  reasons: (Array.isArray(r.reasons) ? r.reasons : []).filter((x) => admin || x.signal !== 'FEES'),
  levelSince: r.levelSince,
  followUpAt: r.followUpAt,
  computedAt: r.computedAt,
  lastAction: lastNote ? { action: lastNote.action, label: ACTIONS[lastNote.action] || lastNote.action, at: lastNote.createdAt, by: lastNote.authorName } : null,
});

/** The student must be in this institution and (for staff) in their scope. */
const assertInScope = async (db, institutionId, scope, studentId) => {
  const s = await db.student.findFirst({ where: { id: studentId, institutionId, deletedAt: null }, select: { id: true, sectionId: true, firstName: true, lastName: true, userId: true } });
  if (!s) throw new NotFoundError('Student not found');
  if (!scope.admin && scope.sectionIds && !scope.sectionIds.includes(s.sectionId)) throw new AuthorizationError('This student is not in your class');
  return s;
};

const studentDetail = async (db, institutionId, scope, studentId) => {
  await assertInScope(db, institutionId, scope, studentId);
  const admin = Boolean(scope.admin);
  const [risk, notes, parents] = await Promise.all([
    db.studentRisk.findUnique({ where: { studentId }, select: { studentId: true, level: true, score: true, staffLevel: true, staffScore: true, reasons: true, levelSince: true, followUpAt: true, computedAt: true, history: true, student: { select: { firstName: true, lastName: true, admissionNumber: true, rollNumber: true, sectionId: true, course: { select: { name: true } }, section: { select: { name: true } } } } } }),
    db.studentRiskNote.findMany({ where: { institutionId, studentId }, orderBy: { createdAt: 'desc' }, take: 50 }),
    parentsOf(db, studentId),
  ]);
  const history = (Array.isArray(risk?.history) ? risk.history : []).map((h) => (admin ? h : { d: h.d })); // staff: dates only (the full score includes fees)
  return {
    risk: risk ? { ...shape(risk, admin), history } : null,
    notes: notes.map((n) => ({ id: n.id, action: n.action, label: ACTIONS[n.action] || n.action, note: n.note, followUpAt: n.followUpAt, by: n.authorName, at: n.createdAt })),
    parents: parents.map((p) => ({ name: p.name, hasApp: Boolean(p.userId), hasPhone: Boolean(p.phone) })),
    actions: Object.entries(ACTIONS).filter(([k]) => k !== 'MESSAGE_SENT').map(([value, label]) => ({ value, label })),
  };
};

const parentsOf = async (db, studentId) => {
  const s = await db.student.findUnique({
    where: { id: studentId },
    select: { parents: { select: { parent: { select: { userId: true, guardianName: true, fatherName: true, motherName: true, guardianPhone: true, fatherPhone: true, motherPhone: true, user: { select: { mobile: true, status: true } } } } } } },
  });
  return (s?.parents || []).map(({ parent: p }) => ({
    userId: p?.userId && p?.user?.status !== 'INACTIVE' ? p.userId : null,
    name: p?.guardianName || p?.fatherName || p?.motherName || 'Parent',
    phone: p?.guardianPhone || p?.fatherPhone || p?.motherPhone || p?.user?.mobile || null,
  }));
};

const addNote = async (db, institutionId, scope, studentId, user, body = {}) => {
  await assertInScope(db, institutionId, scope, studentId);
  const action = String(body.action || 'NOTE').toUpperCase();
  if (!ACTIONS[action] || action === 'MESSAGE_SENT') throw new ValidationError('Choose what was done');
  const note = body.note == null ? null : String(body.note).trim().slice(0, 1000) || null;
  if (action === 'NOTE' && !note) throw new ValidationError('Write the note');
  let followUpAt = null;
  if (body.followUpAt) {
    followUpAt = new Date(body.followUpAt);
    if (Number.isNaN(followUpAt.getTime())) throw new ValidationError('Follow-up date is not valid');
  }
  const created = await db.studentRiskNote.create({ data: { institutionId, studentId, authorUserId: user.id, authorName: user.name, action, note, followUpAt } });
  // the student's next follow-up date: set by this note, or cleared when a note without one is added
  await db.studentRisk.updateMany({ where: { studentId, institutionId }, data: { followUpAt } });
  return created;
};

/**
 * A message to the student's parents (staff decide; never automatic): in the app always, and by SMS
 * when the Institute Admin asks for it (uses SMS credits).
 */
const messageParents = async (db, institutionId, scope, studentId, user, body = {}) => {
  const s = await assertInScope(db, institutionId, scope, studentId);
  const text = String(body.message || '').trim();
  if (text.length < 5) throw new ValidationError('Write the message');
  if (text.length > 500) throw new ValidationError('Keep the message under 500 characters');
  const wantSms = Boolean(body.sms) && Boolean(scope.admin);
  const parents = await parentsOf(db, studentId);
  const userIds = [...new Set(parents.map((p) => p.userId).filter(Boolean))];
  const phones = [...new Set(parents.map((p) => p.phone).filter(Boolean))];
  if (!userIds.length && !(wantSms && phones.length)) throw new ValidationError('No parent account or phone number is on record for this student');
  const { pushNotificationsBatch } = require('../utils/notificationCenter');
  const name = `${s.firstName} ${s.lastName}`.trim();
  let inApp = 0;
  if (userIds.length) {
    const sent = await pushNotificationsBatch([{ userIds, institutionId, type: 'SCHOOL_MESSAGE', title: `About ${name}`, message: text, link: null }]).catch(() => [0]);
    inApp = sent[0] || 0;
  }
  let sms = 0;
  if (wantSms) {
    const notifications = require('../utils/notifications');
    for (const to of phones) {
      // eslint-disable-next-line no-await-in-loop
      if (await notifications.sendSMSNotification({ to, message: text.slice(0, 300), institutionId, purpose: 'EARLY_WARNING' }).catch(() => false)) sms += 1;
    }
  }
  await db.studentRiskNote.create({ data: { institutionId, studentId, authorUserId: user.id, authorName: user.name, action: 'MESSAGE_SENT', note: `${text}${wantSms ? ` (SMS to ${sms} number${sms === 1 ? '' : 's'})` : ''}` } });
  return { inApp, sms, parents: parents.length };
};

module.exports = {
  DEFAULTS, ACTIONS, LEVELS,
  settingsOf, saveSettings, assess, computeInstitution, listRisks, studentDetail, addNote, messageParents,
  _internals: { attendanceSignal, marksSignal, homeworkSignal, disciplineSignal, feeSignal, pushHistory, merge },
};
