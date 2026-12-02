/**
 * Staff Report (Institute Admin → Reports → Staff Report) — teaching and non-teaching staff:
 *   headcount   active staff, teaching / non-teaching, by department, by designation, joined this year
 *   attendance  for one month, per person: present, absent, late, half-day, leave, attendance %; below 90 % flagged
 *   leave       approved leave days in the month by type; pending leave requests (any date)
 *   missing     staff with no department, qualification, bank account, PAN or emergency contact
 * No salary figures (they stay in Payroll). Only active, not-deleted staff. Everything is filtered by institutionId.
 *
 * Attendance % = (present + late + ½ half-day) ÷ (days marked, not counting leave days) × 100.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const LOW_ATTENDANCE = 90;
const LEAVE_TYPES = ['CASUAL', 'MEDICAL', 'EARNED', 'DUTY'];

const round1 = (n) => Math.round(n * 10) / 10;
const indiaMonth = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
const nameOf = (s) => `${s.firstName || ''} ${s.lastName || ''}`.trim() || s.employeeCode;
const blank = (v) => v == null || String(v).trim() === '';

/** "YYYY-MM" → [first day, first day of next month) as UTC midnights (StaffAttendance.date is a @db.Date). */
const monthRange = (month) => {
  const [y, m] = month.split('-').map(Number);
  return [new Date(Date.UTC(y, m - 1, 1)), new Date(Date.UTC(y, m, 1))];
};

/** Days of [start, end] (inclusive) that fall inside [from, to). */
const overlapDays = (start, end, from, to) => {
  const a = Math.max(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()), from.getTime());
  const b = Math.min(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()) + DAY_MS, to.getTime());
  return b > a ? Math.round((b - a) / DAY_MS) : 0;
};

const countBy = (list, keyOf) => {
  const m = new Map();
  for (const x of list) {
    const k = keyOf(x);
    if (!m.has(k)) m.set(k, { name: k, teaching: 0, nonTeaching: 0, total: 0 });
    const row = m.get(k);
    if (x.staffType === 'NON_TEACHING') row.nonTeaching += 1; else row.teaching += 1;
    row.total += 1;
  }
  return [...m.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
};

/**
 * @param {object} db Prisma client
 * @param {string} institutionId
 * @param {{ month?: string, now?: Date }} opts  month = "YYYY-MM" (default: this month, India)
 */
const buildStaffReport = async (db, institutionId, { month, now = new Date() } = {}) => {
  const thisMonth = indiaMonth(now);
  const chosen = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || '')) ? month : thisMonth;
  if (chosen > thisMonth) {
    const { ValidationError } = require('../errors/customErrors');
    throw new ValidationError('That month has not started yet');
  }
  const [from, to] = monthRange(chosen);

  const staff = await db.staff.findMany({
    where: { institutionId, deletedAt: null, status: 'ACTIVE' },
    orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    select: {
      id: true, employeeCode: true, firstName: true, lastName: true, designation: true, staffType: true, joiningDate: true,
      qualification: true, departmentId: true, department: { select: { name: true } },
      bankAccountNumber: true, panNumber: true, emergencyContactPhone: true,
    },
  });
  const ids = staff.map((s) => s.id);

  const [attendance, leaves, pending] = await Promise.all([
    ids.length ? db.staffAttendance.findMany({ where: { staffId: { in: ids }, date: { gte: from, lt: to } }, select: { staffId: true, status: true } }) : [],
    ids.length ? db.leaveRequest.findMany({
      where: { institutionId, staffId: { in: ids }, status: 'APPROVED', startDate: { lt: to }, endDate: { gte: from } },
      select: { staffId: true, type: true, startDate: true, endDate: true },
    }) : [],
    ids.length ? db.leaveRequest.findMany({
      where: { institutionId, staffId: { in: ids }, status: 'PENDING' },
      orderBy: { startDate: 'asc' },
      select: { id: true, staffId: true, type: true, startDate: true, endDate: true, reason: true },
    }) : [],
  ]);
  const byId = new Map(staff.map((s) => [s.id, s]));

  // ---- headcount
  const year = Number(thisMonth.slice(0, 4));
  const headcount = {
    total: staff.length,
    teaching: staff.filter((s) => s.staffType !== 'NON_TEACHING').length,
    nonTeaching: staff.filter((s) => s.staffType === 'NON_TEACHING').length,
    joinedThisYear: staff.filter((s) => s.joiningDate && Number(new Date(s.joiningDate).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 4)) === year).length,
    byDepartment: countBy(staff, (s) => s.department?.name || 'No department'),
    byDesignation: countBy(staff, (s) => s.designation || '—'),
  };

  // ---- attendance for the month
  const att = new Map();
  for (const a of attendance) {
    const r = att.get(a.staffId) || { PRESENT: 0, ABSENT: 0, LATE: 0, HALF_DAY: 0, LEAVE: 0 };
    if (r[a.status] !== undefined) r[a.status] += 1;
    att.set(a.staffId, r);
  }
  const attendanceRows = staff.map((s) => {
    const r = att.get(s.id) || { PRESENT: 0, ABSENT: 0, LATE: 0, HALF_DAY: 0, LEAVE: 0 };
    const working = r.PRESENT + r.ABSENT + r.LATE + r.HALF_DAY;
    const percent = working ? round1(((r.PRESENT + r.LATE + r.HALF_DAY / 2) / working) * 100) : null;
    return {
      staffId: s.id, name: nameOf(s), employeeCode: s.employeeCode, department: s.department?.name || null, staffType: s.staffType,
      present: r.PRESENT, absent: r.ABSENT, late: r.LATE, halfDay: r.HALF_DAY, leave: r.LEAVE,
      daysMarked: working + r.LEAVE,
      percent,
      low: percent != null && percent < LOW_ATTENDANCE,
    };
  });
  const marked = attendanceRows.filter((r) => r.percent != null);
  const attendanceSummary = {
    month: chosen,
    staffMarked: marked.length,
    notMarked: attendanceRows.length - marked.length,
    averagePercent: marked.length ? round1(marked.reduce((t, r) => t + r.percent, 0) / marked.length) : null,
    below90: marked.filter((r) => r.low).length,
  };

  // ---- leave in the month (approved), by type
  const leaveByStaff = new Map();
  for (const l of leaves) {
    const days = overlapDays(new Date(l.startDate), new Date(l.endDate), from, to);
    if (!days) continue;
    const r = leaveByStaff.get(l.staffId) || Object.fromEntries([...LEAVE_TYPES, 'OTHER'].map((t) => [t, 0]));
    r[LEAVE_TYPES.includes(l.type) ? l.type : 'OTHER'] += days;
    leaveByStaff.set(l.staffId, r);
  }
  const leaveRows = [...leaveByStaff.entries()].map(([staffId, r]) => ({
    staffId, name: nameOf(byId.get(staffId)), employeeCode: byId.get(staffId).employeeCode,
    casual: r.CASUAL, medical: r.MEDICAL, earned: r.EARNED, duty: r.DUTY, other: r.OTHER,
    total: r.CASUAL + r.MEDICAL + r.EARNED + r.DUTY + r.OTHER,
  })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const leaveTotals = leaveRows.reduce((t, r) => {
    ['casual', 'medical', 'earned', 'duty', 'other', 'total'].forEach((k) => { t[k] += r[k]; });
    return t;
  }, { casual: 0, medical: 0, earned: 0, duty: 0, other: 0, total: 0 });
  const pendingRows = pending.map((l) => ({
    id: l.id, staffId: l.staffId, name: nameOf(byId.get(l.staffId)), employeeCode: byId.get(l.staffId).employeeCode, type: l.type,
    from: new Date(l.startDate).toISOString().slice(0, 10), to: new Date(l.endDate).toISOString().slice(0, 10),
    days: overlapDays(new Date(l.startDate), new Date(l.endDate), new Date(0), new Date(8.64e15)), reason: l.reason,
  }));

  // ---- missing details
  const CHECKS = [
    ['Department', (s) => !s.departmentId],
    ['Qualification', (s) => blank(s.qualification)],
    ['Bank account', (s) => blank(s.bankAccountNumber)],
    ['PAN', (s) => blank(s.panNumber)],
    ['Emergency contact', (s) => blank(s.emergencyContactPhone)],
  ];
  const missing = staff
    .map((s) => ({ staffId: s.id, name: nameOf(s), employeeCode: s.employeeCode, designation: s.designation, missing: CHECKS.filter(([, isMissing]) => isMissing(s)).map(([label]) => label) }))
    .filter((r) => r.missing.length)
    .sort((x, y) => y.missing.length - x.missing.length || x.name.localeCompare(y.name));
  const missingCounts = CHECKS.map(([label]) => ({ field: label, staff: missing.filter((r) => r.missing.includes(label)).length }));

  return {
    month: chosen,
    headcount,
    attendance: { summary: attendanceSummary, rows: attendanceRows },
    leave: { totals: leaveTotals, rows: leaveRows, pending: pendingRows },
    missing: { counts: missingCounts, rows: missing },
  };
};

module.exports = { buildStaffReport, overlapDays, LOW_ATTENDANCE };
