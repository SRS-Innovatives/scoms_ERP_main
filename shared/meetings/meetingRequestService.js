/**
 * Meeting requests — a parent asks a teacher for a one-parent online meeting about their child
 * (part of the optional module `online_meetings`; each school can switch it off: InstitutionSettings.parentMeetingRequests).
 *
 *   Parent   asks the class teacher or a teacher of the child's class: topic, a short message, 1–3 preferred times
 *            (not on a Sunday / holiday). At most one waiting request per teacher per child, and 3 per child.
 *   Teacher  accepts (one of the parent's times or another time) → a normal PARENT meeting is made
 *            (meetingService: link, 15-minutes-before reminder, who joined) — or declines with a reason.
 *   Office   (Institute Admin / Principal / Vice Principal) sees every request of the school and can answer for
 *            the teacher; the meeting is still the teacher's.
 *   Expiry   a request nobody answered before the last preferred time becomes EXPIRED (the meeting reminder job).
 *
 * Queries: every list is one indexed query with only the fields the screens show; the badge is one count;
 * accepting is one transaction that claims the request first, so a double tap never makes two meetings.
 */
const { ROLES } = require('../constants/roles');
const { ValidationError, NotFoundError, AuthorizationError } = require('../errors/customErrors');
const meetings = require('./meetingService');
const { offDaysBetween } = require('../academic/offDays');

const TOPICS = { STUDIES: 'Studies', BEHAVIOUR: 'Behaviour', HEALTH: 'Health', FEES: 'Fees', OTHER: 'Other' };
const MAX_WAITING_PER_CHILD = 3;
const MAX_DAYS_AHEAD = 60;
const MIN_HOURS_AHEAD = 1;
const IST_MS = 5.5 * 3600_000;
const OFFICE_ROLES = [ROLES.INSTITUTE_ADMIN, ROLES.SUPER_ADMIN, ROLES.PLATFORM_ADMIN, ROLES.PRINCIPAL, ROLES.VICE_PRINCIPAL];

const istDay = (d) => new Date(new Date(d).getTime() + IST_MS).toISOString().slice(0, 10);
const personName = (p) => (p ? `${p.firstName || ''} ${p.lastName || ''}`.trim() : null);
const className = (section) => [section?.semester?.course?.name, section?.name].filter(Boolean).join(' - ');
const when = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const isOffice = (user) => OFFICE_ROLES.includes(user.role);

const REQUEST_SELECT = {
  id: true, studentId: true, staffId: true, topic: true, message: true, status: true, reason: true,
  preferred1At: true, preferred2At: true, preferred3At: true, lastPreferredAt: true,
  meetingId: true, decidedAt: true, createdAt: true, parentUserId: true,
  student: { select: { id: true, firstName: true, lastName: true, rollNumber: true, section: { select: { name: true, semester: { select: { course: { select: { name: true } } } } } } } },
  parent: { select: { fatherName: true, motherName: true, guardianName: true, fatherPhone: true, motherPhone: true, guardianPhone: true } },
  staff: { select: { id: true, firstName: true, lastName: true } },
  meeting: { select: { id: true, title: true, scheduledAt: true, durationMins: true, status: true } },
};

/** a WAITING request whose times have all passed counts as EXPIRED even before the job has run */
const statusOf = (r, now = new Date()) => (r.status === 'WAITING' && new Date(r.lastPreferredAt) <= now ? 'EXPIRED' : r.status);

const shape = (r, { forParent = false } = {}) => ({
  id: r.id,
  status: statusOf(r),
  topic: r.topic,
  topicLabel: TOPICS[r.topic] || r.topic,
  message: r.message,
  preferredTimes: [r.preferred1At, r.preferred2At, r.preferred3At].filter(Boolean),
  reason: r.reason,
  createdAt: r.createdAt,
  decidedAt: r.decidedAt,
  student: { id: r.student.id, name: personName(r.student), rollNumber: r.student.rollNumber, className: className(r.student.section) },
  teacher: { id: r.staff.id, name: personName(r.staff) },
  meeting: r.meeting ? { id: r.meeting.id, title: r.meeting.title, scheduledAt: r.meeting.scheduledAt, durationMins: r.meeting.durationMins, status: r.meeting.status } : null,
  ...(forParent ? {} : {
    parent: {
      name: r.parent.fatherName || r.parent.motherName || r.parent.guardianName || 'Parent',
      phone: r.parent.fatherPhone || r.parent.motherPhone || r.parent.guardianPhone || null,
    },
  }),
});

// ---------------------------------------------------------------- the school's switch

const requestsEnabled = async (db, institutionId) => {
  const row = await db.institutionSettings.findUnique({ where: { institutionId }, select: { parentMeetingRequests: true } });
  return row ? row.parentMeetingRequests !== false : true;
};

const setRequestsEnabled = async (db, institutionId, on) => {
  const value = on !== false;
  await db.institutionSettings.upsert({ where: { institutionId }, update: { parentMeetingRequests: value }, create: { institutionId, parentMeetingRequests: value } });
  return { parentMeetingRequests: value };
};

// ---------------------------------------------------------------- parent side

/** the parent's child (this school) — the given one, else the child the login is on */
const myChild = async (db, institutionId, user, studentId) => {
  if (user.role !== ROLES.PARENT || !user.parentId) throw new AuthorizationError('Only a parent can ask for a meeting');
  const id = studentId || user.studentId;
  const link = id ? await db.parentStudent.findFirst({
    where: { parentId: user.parentId, studentId: id, student: { institutionId, status: 'ACTIVE' } },
    select: { student: { select: { id: true, firstName: true, sectionId: true } } },
  }) : null;
  if (!link) throw new NotFoundError('Choose one of your children');
  if (!link.student.sectionId) throw new ValidationError('Your child has no class yet');
  return link.student;
};

/** the class teacher + the teachers of the child's class (two queries, run together) */
const teachersOf = async (db, institutionId, sectionId) => {
  const [section, mappings] = await Promise.all([
    db.section.findFirst({ where: { id: sectionId, semester: { course: { institutionId } } }, select: { classTeacher: { select: { id: true, firstName: true, lastName: true, user: { select: { status: true } } } } } }),
    db.subjectTeacherMapping.findMany({
      where: { sectionId, subject: { institutionId } },
      select: { subject: { select: { name: true } }, staff: { select: { id: true, firstName: true, lastName: true, user: { select: { status: true } } } } },
    }),
  ]);
  const byId = new Map();
  const add = (s, extra) => {
    if (!s || s.user?.status !== 'ACTIVE') return;
    const t = byId.get(s.id) || { id: s.id, name: personName(s), classTeacher: false, subjects: [] };
    if (extra.classTeacher) t.classTeacher = true;
    if (extra.subject && !t.subjects.includes(extra.subject)) t.subjects.push(extra.subject);
    byId.set(s.id, t);
  };
  add(section?.classTeacher, { classTeacher: true });
  mappings.forEach((m) => add(m.staff, { subject: m.subject?.name }));
  return [...byId.values()].sort((a, b) => (b.classTeacher - a.classTeacher) || a.name.localeCompare(b.name));
};

/** everything the "Request a meeting" form needs in one call: on/off, teachers, the off days ahead */
const requestForm = async (db, institutionId, user, studentId) => {
  const enabled = await requestsEnabled(db, institutionId);
  if (!enabled) return { enabled, teachers: [], offDays: [], topics: TOPICS, maxDaysAhead: MAX_DAYS_AHEAD };
  const child = await myChild(db, institutionId, user, studentId);
  const today = istDay(new Date());
  const last = istDay(Date.now() + MAX_DAYS_AHEAD * 86_400_000);
  const [teachers, off] = await Promise.all([teachersOf(db, institutionId, child.sectionId), offDaysBetween(db, institutionId, today, last)]);
  return {
    enabled,
    child: { id: child.id, name: child.firstName },
    teachers,
    offDays: [...off.entries()].map(([date, label]) => ({ date, label })),
    topics: TOPICS,
    maxDaysAhead: MAX_DAYS_AHEAD,
  };
};

const cleanTimes = async (db, institutionId, list) => {
  const raw = (Array.isArray(list) ? list : []).filter(Boolean);
  if (!raw.length) throw new ValidationError('Choose at least one time that suits you');
  if (raw.length > 3) throw new ValidationError('Choose at most 3 times');
  const times = raw.map((t) => new Date(t));
  if (times.some((t) => Number.isNaN(t.getTime()))) throw new ValidationError('One of the times is not valid');
  const now = Date.now();
  if (times.some((t) => t.getTime() < now + MIN_HOURS_AHEAD * 3600_000)) throw new ValidationError(`Choose times at least ${MIN_HOURS_AHEAD} hour from now`);
  if (times.some((t) => t.getTime() > now + MAX_DAYS_AHEAD * 86_400_000)) throw new ValidationError(`Choose times within the next ${MAX_DAYS_AHEAD} days`);
  if (new Set(times.map((t) => t.getTime())).size !== times.length) throw new ValidationError('Choose different times');
  times.sort((a, b) => a - b);
  const off = await offDaysBetween(db, institutionId, istDay(times[0]), istDay(times[times.length - 1]));
  const closed = times.find((t) => off.has(istDay(t)));
  if (closed) throw new ValidationError(`${istDay(closed)} is a school holiday (${off.get(istDay(closed))}) — choose another day`);
  return times;
};

/** body: { studentId?, staffId, topic, message?, preferredTimes: [iso, …] } */
const createRequest = async (db, { institutionId, user, body }) => {
  if (!(await requestsEnabled(db, institutionId))) throw new ValidationError('Your school has turned off meeting requests');
  const child = await myChild(db, institutionId, user, body.studentId);
  const teachers = await teachersOf(db, institutionId, child.sectionId);
  const teacher = teachers.find((t) => t.id === body.staffId);
  if (!teacher) throw new ValidationError('Choose a teacher of your child’s class');
  const topic = String(body.topic || '').toUpperCase();
  if (!TOPICS[topic]) throw new ValidationError('Choose what the meeting is about');
  const message = body.message ? String(body.message).trim() : '';
  if (message.length > 500) throw new ValidationError('The message can be at most 500 characters');
  const times = await cleanTimes(db, institutionId, body.preferredTimes);

  const now = new Date();
  const waiting = await db.onlineMeetingRequest.findMany({
    where: { studentId: child.id, status: 'WAITING', lastPreferredAt: { gt: now } },
    select: { staffId: true },
  });
  if (waiting.some((w) => w.staffId === teacher.id)) throw new ValidationError(`You already have a request waiting with ${teacher.name}`);
  if (waiting.length >= MAX_WAITING_PER_CHILD) throw new ValidationError(`You can have at most ${MAX_WAITING_PER_CHILD} requests waiting for ${child.firstName}`);

  const created = await db.onlineMeetingRequest.create({
    data: {
      institutionId, studentId: child.id, parentId: user.parentId, parentUserId: user.id, staffId: teacher.id,
      topic, message: message || null,
      preferred1At: times[0], preferred2At: times[1] || null, preferred3At: times[2] || null,
      lastPreferredAt: times[times.length - 1],
    },
    select: REQUEST_SELECT,
  });
  const staffUser = await db.staff.findUnique({ where: { id: teacher.id }, select: { userId: true } });
  if (staffUser?.userId) {
    const { pushNotificationToMany } = require('../utils/notificationCenter');
    await pushNotificationToMany({
      userIds: [staffUser.userId], institutionId, type: 'MEETING', link: '/staff/meetings',
      title: 'A parent asked for a meeting',
      message: `Parent of ${child.firstName} (${TOPICS[topic]}) — first choice ${when(times[0])}. Open Meetings → Requests.`,
    });
  }
  return shape(created, { forParent: true });
};

/** a parent's requests, all their children of this school — one query */
const listForParent = async (db, institutionId, user) => {
  if (user.role !== ROLES.PARENT || !user.parentId) return { enabled: false, requests: [] };
  const [enabled, rows] = await Promise.all([
    requestsEnabled(db, institutionId),
    db.onlineMeetingRequest.findMany({ where: { institutionId, parentId: user.parentId }, select: REQUEST_SELECT, orderBy: { createdAt: 'desc' }, take: 30 }),
  ]);
  return { enabled, requests: rows.map((r) => shape(r, { forParent: true })) };
};

const cancelRequest = async (db, { institutionId, user, id }) => {
  const done = await db.onlineMeetingRequest.updateMany({
    where: { id, institutionId, parentId: user.parentId || '__none__', status: 'WAITING' },
    data: { status: 'CANCELLED', decidedAt: new Date(), decidedById: user.id },
  });
  if (!done.count) {
    const exists = await db.onlineMeetingRequest.findFirst({ where: { id, institutionId, parentId: user.parentId || '__none__' }, select: { status: true } });
    if (!exists) throw new NotFoundError('Request not found');
    throw new ValidationError('This request was already answered');
  }
  const row = await db.onlineMeetingRequest.findUnique({ where: { id }, select: REQUEST_SELECT });
  return shape(row, { forParent: true });
};

// ---------------------------------------------------------------- teacher / office side

const staffWhere = (institutionId, user, { staffId } = {}) => {
  if (isOffice(user) || !user.staffId) return { institutionId, ...(staffId ? { staffId } : {}) };
  return { institutionId, staffId: user.staffId };
};

/** waiting (soonest first) + the last 30 answered — two queries, run together */
const listForStaff = async (db, institutionId, user, { staffId } = {}) => {
  const where = staffWhere(institutionId, user, { staffId });
  const now = new Date();
  const [waiting, answered, enabled] = await Promise.all([
    db.onlineMeetingRequest.findMany({ where: { ...where, status: 'WAITING', lastPreferredAt: { gt: now } }, select: REQUEST_SELECT, orderBy: { preferred1At: 'asc' }, take: 100 }),
    db.onlineMeetingRequest.findMany({
      where: { ...where, OR: [{ status: { not: 'WAITING' } }, { lastPreferredAt: { lte: now } }] },
      select: REQUEST_SELECT, orderBy: { updatedAt: 'desc' }, take: 30,
    }),
    requestsEnabled(db, institutionId),
  ]);
  return { enabled, waiting: waiting.map((r) => shape(r)), answered: answered.map((r) => shape(r)) };
};

/** the badge: waiting requests for this teacher (office: the whole school) — one count */
const waitingCount = async (db, institutionId, user) => ({
  waiting: await db.onlineMeetingRequest.count({ where: { ...staffWhere(institutionId, user), status: 'WAITING', lastPreferredAt: { gt: new Date() } } }),
});

const loadForDecision = async (db, { institutionId, user, id }) => {
  const r = await db.onlineMeetingRequest.findFirst({ where: { id, institutionId }, select: { ...REQUEST_SELECT, institutionId: true, student: { select: { ...REQUEST_SELECT.student.select, sectionId: true } } } });
  if (!r) throw new NotFoundError('Request not found');
  if (!isOffice(user) && r.staffId !== user.staffId) throw new AuthorizationError('This request was sent to another teacher');
  if (statusOf(r) !== 'WAITING') throw new ValidationError(statusOf(r) === 'EXPIRED' ? 'The parent’s times have passed — this request has expired' : 'This request was already answered');
  return r;
};

/**
 * Accept → makes the meeting (host: the teacher asked, even when the office accepts).
 * body: { slot?: 1|2|3 (one of the parent's times) | scheduledAt?: iso, durationMins?, title?, provider?: JITSI|LINK, externalUrl? }
 */
const acceptRequest = async (db, { institutionId, user, id, body = {} }) => {
  const r = await loadForDecision(db, { institutionId, user, id });
  const slot = Number(body.slot);
  const chosen = [1, 2, 3].includes(slot) ? r[`preferred${slot}At`] : body.scheduledAt;
  if (!chosen) throw new ValidationError('Choose one of the parent’s times or another time');
  const { at, mins } = meetings.checkTime(chosen, body.durationMins ?? 20);
  const provider = body.provider === 'LINK' ? 'LINK' : 'JITSI';
  const externalUrl = provider === 'LINK' ? meetings.cleanLink(body.externalUrl) : null;
  const title = String(body.title || `About ${r.student.firstName} — ${TOPICS[r.topic] || 'Meeting'}`).trim().slice(0, 150);
  if (!r.student.sectionId) throw new ValidationError('This student has no class');

  const meeting = await db.$transaction(async (tx) => {
    const claimed = await tx.onlineMeetingRequest.updateMany({
      where: { id, status: 'WAITING' },
      data: { status: 'ACCEPTED', decidedAt: new Date(), decidedById: user.id },
    });
    if (!claimed.count) throw new ValidationError('This request was already answered');
    const m = await tx.onlineMeeting.create({
      data: {
        institutionId, kind: 'PARENT', title, agenda: r.message, sectionId: r.student.sectionId, studentId: r.studentId,
        hostStaffId: r.staffId, createdById: user.id, scheduledAt: at, durationMins: mins, provider, externalUrl,
        roomName: `scoms-${require('crypto').randomBytes(16).toString('hex')}`,
      },
      select: { ...meetings.MEETING_SELECT, institutionId: true },
    });
    await tx.onlineMeetingRequest.update({ where: { id }, data: { meetingId: m.id } });
    return m;
  });
  // the parents (and the teacher, when the office accepted) are told
  await meetings.notify(db, meeting, { title: 'Your meeting request was accepted', message: `${title} — ${when(at)}. Open Meetings to join.` });
  const row = await db.onlineMeetingRequest.findUnique({ where: { id }, select: REQUEST_SELECT });
  return shape(row);
};

/** decline with a short reason — the parent is told */
const declineRequest = async (db, { institutionId, user, id, reason }) => {
  const why = String(reason || '').trim();
  if (why.length < 3) throw new ValidationError('Tell the parent why (a short reason)');
  if (why.length > 300) throw new ValidationError('The reason can be at most 300 characters');
  const r = await loadForDecision(db, { institutionId, user, id });
  const done = await db.onlineMeetingRequest.updateMany({
    where: { id, status: 'WAITING' },
    data: { status: 'DECLINED', reason: why, decidedAt: new Date(), decidedById: user.id },
  });
  if (!done.count) throw new ValidationError('This request was already answered');
  const { pushNotificationToMany } = require('../utils/notificationCenter');
  await pushNotificationToMany({
    userIds: [r.parentUserId], institutionId, type: 'MEETING', link: '/student/meetings',
    title: 'Meeting request declined',
    message: `${personName(r.staff)} could not take the meeting about ${r.student.firstName}: ${why}`,
  });
  const row = await db.onlineMeetingRequest.findUnique({ where: { id }, select: REQUEST_SELECT });
  return shape(row);
};

// ---------------------------------------------------------------- expiry (runs with the meeting reminder job)

/** WAITING requests whose last preferred time has passed → EXPIRED, the parent told once (each row claimed) */
const expireDue = async (db = require('../database/client'), now = new Date()) => {
  const due = await db.onlineMeetingRequest.findMany({
    where: { status: 'WAITING', lastPreferredAt: { lte: now } },
    select: { id: true, institutionId: true, parentUserId: true, student: { select: { firstName: true } }, staff: { select: { firstName: true, lastName: true } } },
    take: 200,
  });
  if (!due.length) return { expired: 0 };
  const { pushNotificationToMany } = require('../utils/notificationCenter');
  let expired = 0;
  for (const r of due) {
    const claimed = await db.onlineMeetingRequest.updateMany({ where: { id: r.id, status: 'WAITING' }, data: { status: 'EXPIRED', decidedAt: now } });
    if (!claimed.count) continue;
    expired += 1;
    await pushNotificationToMany({
      userIds: [r.parentUserId], institutionId: r.institutionId, type: 'MEETING', link: '/student/meetings',
      title: 'Meeting request expired',
      message: `${personName(r.staff)} did not answer before your chosen times for ${r.student.firstName}. You can ask again.`,
    });
  }
  return { expired };
};

module.exports = {
  TOPICS, requestsEnabled, setRequestsEnabled, requestForm, createRequest, listForParent, cancelRequest,
  listForStaff, waitingCount, acceptRequest, declineRequest, expireDue, teachersOf, statusOf,
};
