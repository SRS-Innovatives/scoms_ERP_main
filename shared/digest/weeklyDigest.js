/**
 * Weekly "needs attention" digest — one look at the students who need someone to act:
 *   ATTENDANCE  attended less than 75% of recorded classes in the last 30 days
 *   FEES        have fees that are past their due date and still unpaid
 *   MARKS       failed 2+ subjects, or average below 40%, in exams of the last 60 days
 * buildDigest() computes it live (the admin page uses this); runWeeklyDigest() sends each
 * institution's admins/principals the whole picture and each class teacher their own section's,
 * as an in-app notification (+ push), once a week — a Notification row of type WEEKLY_DIGEST is
 * the "already sent" marker, so running the job often or after a restart never doubles up.
 * Nothing is sent when nobody needs attention. No migration: it only reads existing data.
 */
const prisma = require('../database/client');
const logger = require('../utils/logger');
const { pushNotificationsBatch } = require('../utils/notificationCenter');

const DAY = 24 * 60 * 60 * 1000;
const ATTENDED = ['PRESENT', 'LATE', 'ON_DUTY'];
const LIMITS = {
  attendanceDays: 30,
  attendancePercent: 75,
  attendanceMinRecords: 5, // too little data to judge below this
  marksDays: 60,
  marksAveragePercent: 40,
  marksFailedSubjects: 2,
  listCap: 100, // rows per list on the page (the real total is always reported)
};
const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;
const inr = (n) => `₹${round2(n).toLocaleString('en-IN')}`;

const STUDENT_SELECT = {
  id: true, firstName: true, lastName: true, admissionNumber: true, rollNumber: true, sectionId: true,
  course: { select: { name: true } }, section: { select: { name: true } },
};
const who = (s) => ({
  studentId: s.id,
  name: `${s.firstName} ${s.lastName}`.trim(),
  admissionNumber: s.admissionNumber,
  rollNumber: s.rollNumber,
  className: [s.course?.name, s.section?.name].filter(Boolean).join(' · ') || '—',
  sectionId: s.sectionId,
});

const studentWhere = (institutionId, sectionIds) => ({
  institutionId, deletedAt: null, status: 'ACTIVE', ...(sectionIds ? { sectionId: { in: sectionIds } } : {}),
});

const attendanceFlags = async (institutionId, sectionIds, now) => {
  const from = new Date(now.getTime() - LIMITS.attendanceDays * DAY);
  const groups = await prisma.attendanceRecord.groupBy({
    by: ['studentId', 'status'],
    _count: { _all: true },
    where: { session: { date: { gte: from, lte: now } }, student: studentWhere(institutionId, sectionIds) },
  });
  const per = new Map();
  groups.forEach((g) => {
    const e = per.get(g.studentId) || { total: 0, attended: 0 };
    e.total += g._count._all;
    if (ATTENDED.includes(g.status)) e.attended += g._count._all;
    per.set(g.studentId, e);
  });
  const low = [...per].filter(([, e]) => e.total >= LIMITS.attendanceMinRecords && (e.attended / e.total) * 100 < LIMITS.attendancePercent);
  if (!low.length) return [];
  const students = await prisma.student.findMany({ where: { id: { in: low.map(([id]) => id) } }, select: STUDENT_SELECT });
  const byId = new Map(students.map((s) => [s.id, s]));
  return low
    .map(([id, e]) => ({ ...who(byId.get(id)), percent: round1((e.attended / e.total) * 100), attended: e.attended, total: e.total }))
    .sort((a, b) => a.percent - b.percent);
};

const feeFlags = async (institutionId, sectionIds, now) => {
  const rows = await prisma.studentFeeAssignment.findMany({
    where: { dueAmount: { gt: 0 }, student: studentWhere(institutionId, sectionIds) },
    select: {
      studentId: true, dueAmount: true,
      feeStructure: { select: { dueDate: true } },
      installments: { select: { amount: true, paidAmount: true, dueDate: true, status: true } },
      student: { select: STUDENT_SELECT },
    },
    take: 20000,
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
    } else if (a.feeStructure?.dueDate && a.feeStructure.dueDate < now) {
      overdue = a.dueAmount; oldest = a.feeStructure.dueDate;
    }
    if (overdue <= 0.005) return;
    const e = per.get(a.studentId) || { student: a.student, overdue: 0, oldest: null };
    e.overdue += overdue;
    if (!e.oldest || oldest < e.oldest) e.oldest = oldest;
    per.set(a.studentId, e);
  });
  return [...per.values()]
    .map((e) => ({ ...who(e.student), overdue: round2(e.overdue), overdueDays: Math.floor((now - e.oldest) / DAY) }))
    .sort((a, b) => b.overdue - a.overdue);
};

const marksFlags = async (institutionId, sectionIds, now) => {
  const from = new Date(now.getTime() - LIMITS.marksDays * DAY);
  const marks = await prisma.studentMark.findMany({
    where: { isAbsent: false, examSchedule: { examDate: { gte: from, lte: now }, exam: { institutionId } }, student: studentWhere(institutionId, sectionIds) },
    select: {
      studentId: true, marksObtained: true,
      examSchedule: { select: { maxMarks: true, passMarks: true, subject: { select: { name: true } } } },
      student: { select: STUDENT_SELECT },
    },
    take: 100000,
  });
  const per = new Map();
  marks.forEach((m) => {
    const max = m.examSchedule.maxMarks;
    if (!(max > 0)) return;
    const e = per.get(m.studentId) || { student: m.student, got: 0, max: 0, failed: [] };
    e.got += m.marksObtained;
    e.max += max;
    if (m.marksObtained < m.examSchedule.passMarks) e.failed.push(m.examSchedule.subject?.name || 'Subject');
    per.set(m.studentId, e);
  });
  return [...per.values()]
    .map((e) => ({ ...who(e.student), averagePercent: round1((e.got / e.max) * 100), failedSubjects: [...new Set(e.failed)] }))
    .filter((e) => e.failedSubjects.length >= LIMITS.marksFailedSubjects || e.averagePercent < LIMITS.marksAveragePercent)
    .sort((a, b) => a.averagePercent - b.averagePercent);
};

/** The digest for one institution (optionally only some sections). Lists are capped; counts are not. */
const buildDigest = async (institutionId, { sectionIds = null, now = new Date() } = {}) => {
  const [attendance, fees, marks] = await Promise.all([
    attendanceFlags(institutionId, sectionIds, now),
    feeFlags(institutionId, sectionIds, now),
    marksFlags(institutionId, sectionIds, now),
  ]);
  const cap = (list) => list.slice(0, LIMITS.listCap);
  return {
    generatedAt: now,
    limits: LIMITS,
    counts: { attendance: attendance.length, fees: fees.length, marks: marks.length },
    totalFeeOverdue: round2(fees.reduce((s, f) => s + f.overdue, 0)),
    attendance: cap(attendance),
    fees: cap(fees),
    marks: cap(marks),
    // everyone flagged anywhere, for per-section splitting below
    _all: { attendance, fees, marks },
  };
};

const names = (list, n = 3) => {
  const first = list.slice(0, n).map((x) => x.name).join(', ');
  return list.length > n ? `${first} +${list.length - n} more` : first;
};

const summaryText = (d) => {
  const parts = [];
  if (d.counts.attendance) parts.push(`${d.counts.attendance} with attendance below ${LIMITS.attendancePercent}% (${names(d._all.attendance)})`);
  if (d.counts.fees) parts.push(`${d.counts.fees} with overdue fees, ${inr(d.totalFeeOverdue)} in all (${names(d._all.fees)})`);
  if (d.counts.marks) parts.push(`${d.counts.marks} with low marks (${names(d._all.marks)})`);
  return parts.join('. ');
};

const startOfWeekMarker = (now) => new Date(now.getTime() - 5 * DAY);

/** Send this week's digest for one institution. Returns { admins, teachers, skipped }. */
const sendInstitutionDigest = async (institutionId, now = new Date()) => {
  const result = { admins: 0, teachers: 0, skipped: 0 };
  const since = startOfWeekMarker(now);
  const alreadySent = async (userIds) => new Set(
    (await prisma.notification.findMany({ where: { userId: { in: userIds }, type: 'WEEKLY_DIGEST', createdAt: { gte: since } }, select: { userId: true } })).map((n) => n.userId),
  );

  const digest = await buildDigest(institutionId, { now });
  const items = [];

  const admins = await prisma.user.findMany({
    where: { institutionId, role: { in: ['INSTITUTE_ADMIN', 'PRINCIPAL'] }, status: 'ACTIVE', deletedAt: null },
    select: { id: true },
  });
  const adminIds = admins.map((u) => u.id);
  if (adminIds.length && (digest.counts.attendance || digest.counts.fees || digest.counts.marks)) {
    const done = await alreadySent(adminIds);
    const todo = adminIds.filter((id) => !done.has(id));
    result.skipped += adminIds.length - todo.length;
    if (todo.length) items.push({ userIds: todo, institutionId, title: 'Needs attention this week', message: summaryText(digest), type: 'WEEKLY_DIGEST', link: '/admin/reports/needs-attention', _kind: 'admins' });
  }

  // class teachers: only their own section's students
  const sections = await prisma.section.findMany({
    where: { classTeacherId: { not: null }, semester: { course: { institutionId } } },
    select: { id: true, classTeacher: { select: { userId: true, status: true } } },
  });
  const bySection = new Map();
  sections.filter((s) => s.classTeacher?.status === 'ACTIVE').forEach((s) => {
    const l = bySection.get(s.classTeacher.userId) || [];
    l.push(s.id);
    bySection.set(s.classTeacher.userId, l);
  });
  const teacherIds = [...bySection.keys()];
  const doneT = teacherIds.length ? await alreadySent(teacherIds) : new Set();
  for (const userId of teacherIds) {
    if (doneT.has(userId) || adminIds.includes(userId)) { result.skipped += 1; continue; }
    const mine = new Set(bySection.get(userId));
    const pick = (l) => l.filter((x) => mine.has(x.sectionId));
    const sub = { counts: {}, _all: { attendance: pick(digest._all.attendance), fees: pick(digest._all.fees), marks: pick(digest._all.marks) } };
    sub.counts = { attendance: sub._all.attendance.length, fees: sub._all.fees.length, marks: sub._all.marks.length };
    sub.totalFeeOverdue = round2(sub._all.fees.reduce((s, f) => s + f.overdue, 0));
    if (!sub.counts.attendance && !sub.counts.fees && !sub.counts.marks) continue;
    items.push({ userIds: [userId], institutionId, title: 'Students needing attention in your class', message: summaryText(sub), type: 'WEEKLY_DIGEST', link: null, _kind: 'teachers' });
  }

  if (items.length) {
    const sent = await pushNotificationsBatch(items);
    items.forEach((it, i) => { result[it._kind] += sent[i]; });
  }
  return result;
};

/** Every active institution. One institution failing never stops the others. */
const runWeeklyDigest = async (now = new Date()) => {
  const institutions = await prisma.institution.findMany({ where: { status: 'ACTIVE' }, select: { id: true } }).catch(() => []);
  let sent = 0;
  for (const { id } of institutions) {
    try {
      const r = await sendInstitutionDigest(id, now);
      sent += r.admins + r.teachers;
    } catch (err) {
      logger.error(`Weekly digest failed for institution ${id}: ${err.message}`);
    }
  }
  return sent;
};

module.exports = { buildDigest, sendInstitutionDigest, runWeeklyDigest, LIMITS, _internals: { summaryText } };
