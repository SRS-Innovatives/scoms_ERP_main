/**
 * Online Meetings — parent-teacher meetings by video (optional module `online_meetings`).
 *
 *   CLASS   every parent of a class is invited. The guest list is never stored per parent: it is worked out
 *           from the class when needed (one meeting row for 60 families), so a child joining the class later
 *           is included and nothing has to be kept in step.
 *   PARENT  the parents of one student.
 *
 * Video: a free Jitsi Meet room (meet.jit.si) with a long random name, opened in its own tab / the phone's
 * browser — free meet.jit.si cuts calls embedded in another page after 5 minutes, so it is never embedded.
 * Or the host's own Google Meet / Zoom / Teams link (provider LINK).
 *
 * Who: a teacher for the classes they teach or are class teacher of; an HOD for their department's classes;
 * Principal / Vice Principal and the Institute Admin for every class. Parents join only meetings of their own
 * children; a student login sees none.
 *
 * Queries are kept to a fixed few per request whatever the number of meetings or children:
 *   - lists: one query for the meetings (+ the names they show), one grouped count of families per class, one
 *     grouped count of who joined — never one query per meeting;
 *   - a parent's list: one query for their children, one for all those children's meetings (class + own);
 *   - the reminder job: one query a minute; each meeting is claimed before its alert so it goes once, even
 *     with several servers running.
 */
const crypto = require('crypto');
const { ROLES } = require('../constants/roles');
const { ValidationError, NotFoundError, AuthorizationError } = require('../errors/customErrors');

const JOIN_EARLY_MINS = 10; // parents can join this long before the start
const HOST_EARLY_MINS = 30; // the host can open the room earlier
const JOIN_LATE_MINS = 30; // … and everyone until this long after the planned end
const MAX_DAYS_AHEAD = 180;
const LINK_HOSTS = [/(^|\.)meet\.google\.com$/, /(^|\.)zoom\.us$/, /(^|\.)teams\.microsoft\.com$/, /(^|\.)teams\.live\.com$/, /(^|\.)meet\.jit\.si$/];
const LEADER_ROLES = [ROLES.PRINCIPAL, ROLES.VICE_PRINCIPAL];
const MANAGER_ROLES = [ROLES.INSTITUTE_ADMIN, ROLES.SUPER_ADMIN, ROLES.PLATFORM_ADMIN];

const MEETING_SELECT = {
  id: true, kind: true, title: true, agenda: true, sectionId: true, studentId: true, hostStaffId: true, createdById: true,
  scheduledAt: true, durationMins: true, provider: true, status: true, cancelReason: true, createdAt: true,
  section: { select: { id: true, name: true, semester: { select: { course: { select: { name: true } } } } } },
  student: { select: { id: true, firstName: true, lastName: true, rollNumber: true } },
  hostStaff: { select: { id: true, firstName: true, lastName: true } },
};

const endOf = (m) => new Date(new Date(m.scheduledAt).getTime() + m.durationMins * 60_000);
const stateOf = (m, now = new Date()) => {
  if (m.status === 'CANCELLED') return 'CANCELLED';
  if (now < new Date(m.scheduledAt)) return 'UPCOMING';
  if (now <= endOf(m)) return 'LIVE';
  return 'ENDED';
};
const canJoinNow = (m, { host = false } = {}, now = new Date()) => m.status !== 'CANCELLED'
  && now >= new Date(new Date(m.scheduledAt).getTime() - (host ? HOST_EARLY_MINS : JOIN_EARLY_MINS) * 60_000)
  && now <= new Date(endOf(m).getTime() + JOIN_LATE_MINS * 60_000);
const className = (section) => [section?.semester?.course?.name, section?.name].filter(Boolean).join(' - ');
const personName = (p) => (p ? `${p.firstName || ''} ${p.lastName || ''}`.trim() : null);
const when = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

// ---------------------------------------------------------------- who may schedule for which classes

/** the classes this user may hold meetings for → null = every class of the school */
const allowedSectionIds = async (db, user, institutionId) => {
  if (MANAGER_ROLES.includes(user.role) || LEADER_ROLES.includes(user.role)) return null;
  if (!user.staffId) throw new AuthorizationError('Only staff can hold meetings');
  const [mappings, classTeacher, staff] = await Promise.all([
    db.subjectTeacherMapping.findMany({ where: { staffId: user.staffId, subject: { institutionId } }, select: { sectionId: true } }),
    db.section.findMany({ where: { classTeacherId: user.staffId, semester: { course: { institutionId } } }, select: { id: true } }),
    user.role === ROLES.HOD ? db.staff.findFirst({ where: { id: user.staffId, institutionId }, select: { departmentId: true } }) : null,
  ]);
  const ids = new Set([...mappings.map((m) => m.sectionId), ...classTeacher.map((s) => s.id)]);
  if (staff?.departmentId) {
    const dept = await db.section.findMany({ where: { semester: { course: { institutionId, departmentId: staff.departmentId } } }, select: { id: true } });
    dept.forEach((s) => ids.add(s.id));
  }
  return [...ids];
};

/** the user may manage this meeting: its host, a school-wide role, or (for a meeting with no host) any manager */
const canManage = (user, meeting) => MANAGER_ROLES.includes(user.role) || LEADER_ROLES.includes(user.role)
  || (user.staffId && meeting.hostStaffId === user.staffId);

// ---------------------------------------------------------------- the guest list (worked out, never stored)

/** the parents invited → [{ userId, phone, studentId, childName }] — one query */
const invitedParents = async (db, meeting) => {
  const links = await db.parentStudent.findMany({
    where: meeting.kind === 'PARENT'
      ? { studentId: meeting.studentId }
      : { student: { sectionId: meeting.sectionId, status: 'ACTIVE' } },
    select: {
      studentId: true,
      student: { select: { firstName: true } },
      parent: { select: { userId: true, fatherPhone: true, motherPhone: true, guardianPhone: true } },
    },
  });
  return links.map((l) => ({
    userId: l.parent.userId,
    phone: l.parent.fatherPhone || l.parent.motherPhone || l.parent.guardianPhone || null,
    studentId: l.studentId,
    childName: l.student.firstName,
  }));
};

// ---------------------------------------------------------------- shaping lists (fixed number of queries)

/** adds state, invited / joined counts — two grouped queries for the whole page, whatever its size */
const withCounts = async (db, meetings, { viewerUserId } = {}) => {
  if (!meetings.length) return [];
  const classIds = [...new Set(meetings.filter((m) => m.kind === 'CLASS').map((m) => m.sectionId))];
  const [families, joins, mine] = await Promise.all([
    classIds.length
      ? db.student.groupBy({ by: ['sectionId'], where: { sectionId: { in: classIds }, status: 'ACTIVE', parents: { some: {} } }, _count: { _all: true } })
      : [],
    db.onlineMeetingJoin.groupBy({ by: ['meetingId'], where: { meetingId: { in: meetings.map((m) => m.id) }, role: ROLES.PARENT }, _count: { _all: true } }),
    viewerUserId ? db.onlineMeetingJoin.findMany({ where: { userId: viewerUserId, meetingId: { in: meetings.map((m) => m.id) } }, select: { meetingId: true } }) : [],
  ]);
  const familiesBy = new Map(families.map((f) => [f.sectionId, f._count._all]));
  const joinedBy = new Map(joins.map((j) => [j.meetingId, j._count._all]));
  const iJoined = new Set(mine.map((j) => j.meetingId));
  return meetings.map((m) => ({
    id: m.id,
    kind: m.kind,
    title: m.title,
    agenda: m.agenda,
    scheduledAt: m.scheduledAt,
    durationMins: m.durationMins,
    endsAt: endOf(m),
    provider: m.provider,
    status: m.status,
    state: stateOf(m),
    cancelReason: m.cancelReason,
    class: { id: m.sectionId, name: className(m.section) },
    student: m.student ? { id: m.student.id, name: personName(m.student), rollNumber: m.student.rollNumber } : null,
    host: m.hostStaff ? { id: m.hostStaff.id, name: personName(m.hostStaff) } : null,
    invitedFamilies: m.kind === 'PARENT' ? 1 : (familiesBy.get(m.sectionId) || 0),
    joinedParents: joinedBy.get(m.id) || 0,
    ...(viewerUserId ? { youJoined: iJoined.has(m.id) } : {}),
  }));
};

/** upcoming (soonest first) + a page of past (latest first; `before` = the cursor) in one response */
const upcomingAndPast = async (db, where, { before, take = 20, viewerUserId } = {}) => {
  const now = new Date();
  // "upcoming" also keeps meetings still running / just ended (their Join window is open)
  const cutoff = new Date(now.getTime() - 6 * 3600_000);
  const pastBefore = before && !Number.isNaN(new Date(before).getTime()) ? new Date(before) : cutoff;
  const [upcoming, past] = await Promise.all([
    before ? [] : db.onlineMeeting.findMany({ where: { ...where, scheduledAt: { gte: cutoff } }, select: MEETING_SELECT, orderBy: { scheduledAt: 'asc' }, take: 100 }),
    db.onlineMeeting.findMany({ where: { ...where, scheduledAt: { lt: pastBefore } }, select: MEETING_SELECT, orderBy: { scheduledAt: 'desc' }, take: take + 1 }),
  ]);
  const more = past.length > take;
  const page = past.slice(0, take);
  const shaped = await withCounts(db, [...upcoming, ...page], { viewerUserId });
  const recent = shaped.slice(0, upcoming.length);
  // still to come, running, or just over with Join still open → upcoming; the rest of the last hours → past
  const current = (m) => new Date(m.endsAt).getTime() + JOIN_LATE_MINS * 60_000 > now.getTime();
  return {
    upcoming: recent.filter(current),
    past: [...recent.filter((m) => !current(m)).reverse(), ...shaped.slice(upcoming.length)],
    nextBefore: more ? page[page.length - 1].scheduledAt : null,
    // Jitsi meetings run inside SCOMS (own server) — the screens show the room in place instead of a new tab
    videoInside: (await require('./videoProvider').activeVideo()).provider === 'JITSI_OWN',
  };
};

/** a teacher's meetings (the ones they host) */
const listForStaff = (db, institutionId, user, opts) =>
  upcomingAndPast(db, { institutionId, hostStaffId: user.staffId || '__none__' }, opts);

/** every meeting of the school (Institute Admin), optionally one class / teacher */
const listForInstitution = (db, institutionId, { sectionId, hostStaffId, ...opts } = {}) =>
  upcomingAndPast(db, { institutionId, ...(sectionId ? { sectionId } : {}), ...(hostStaffId ? { hostStaffId } : {}) }, opts);

/** a parent's meetings, all children together — one query for the children, one for their meetings */
const listForParent = async (db, institutionId, user, opts = {}) => {
  if (user.role !== ROLES.PARENT || !user.parentId) return { upcoming: [], past: [], nextBefore: null, children: [] };
  const links = await db.parentStudent.findMany({
    where: { parentId: user.parentId, student: { institutionId } },
    select: { student: { select: { id: true, firstName: true, sectionId: true } } },
  });
  const kids = links.map((l) => l.student);
  const sectionIds = [...new Set(kids.map((k) => k.sectionId).filter(Boolean))];
  if (!kids.length) return { upcoming: [], past: [], nextBefore: null, children: [] };
  const result = await upcomingAndPast(db, {
    institutionId,
    OR: [{ kind: 'CLASS', sectionId: { in: sectionIds } }, { kind: 'PARENT', studentId: { in: kids.map((k) => k.id) } }],
  }, { ...opts, viewerUserId: user.id });
  // which of my children each meeting is about
  const label = (m) => (m.student ? kids.filter((k) => k.id === m.student.id) : kids.filter((k) => k.sectionId === m.class.id)).map((k) => k.firstName);
  const tag = (list) => list.map((m) => ({ ...m, forChildren: label(m) }));
  return { upcoming: tag(result.upcoming), past: tag(result.past), nextBefore: result.nextBefore, videoInside: result.videoInside };
};

// ---------------------------------------------------------------- notifications

const notify = async (db, meeting, { title, message, sms = false, schoolName }) => {
  const { pushNotificationToMany } = require('../utils/notificationCenter');
  const parents = await invitedParents(db, meeting);
  const parentIds = [...new Set(parents.map((p) => p.userId))];
  const hostUserId = meeting.hostStaffId
    ? (await db.staff.findUnique({ where: { id: meeting.hostStaffId }, select: { userId: true } }))?.userId
    : null;
  await Promise.all([
    parentIds.length && pushNotificationToMany({ userIds: parentIds, institutionId: meeting.institutionId, title, message, type: 'MEETING', link: '/student/meetings' }),
    hostUserId && pushNotificationToMany({ userIds: [hostUserId], institutionId: meeting.institutionId, title, message, type: 'MEETING', link: '/staff/meetings' }),
  ].filter(Boolean)).catch(() => {});
  if (sms) {
    // one SMS per phone (brothers / sisters share it); sent in the background
    const { sendSMSNotification } = require('../utils/notifications');
    const phones = [...new Set(parents.map((p) => p.phone).filter(Boolean))];
    const text = `Dear Parent, online meeting "${String(meeting.title).slice(0, 40)}" on ${when(meeting.scheduledAt)}. Join from the SCOMS app. - ${schoolName || 'School'}`;
    (async () => {
      for (const to of phones) await sendSMSNotification({ to, message: text, institutionId: meeting.institutionId, purpose: 'MEETING' }).catch(() => {});
    })();
    return { parentsTold: parentIds.length, smsQueued: phones.length };
  }
  return { parentsTold: parentIds.length, smsQueued: 0 };
};

// ---------------------------------------------------------------- create / change / cancel

const cleanLink = (url) => {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { throw new ValidationError('Enter the full meeting link (https://…)'); }
  if (u.protocol !== 'https:' || !LINK_HOSTS.some((re) => re.test(u.hostname))) {
    throw new ValidationError('Use a Google Meet, Zoom, Microsoft Teams or Jitsi link (https://…)');
  }
  return u.toString();
};

const checkTime = (scheduledAt, durationMins) => {
  const at = new Date(scheduledAt);
  if (Number.isNaN(at.getTime())) throw new ValidationError('Choose the date and time of the meeting');
  if (at.getTime() < Date.now() - 5 * 60_000) throw new ValidationError('The meeting time has already passed');
  if (at.getTime() > Date.now() + MAX_DAYS_AHEAD * 86_400_000) throw new ValidationError(`Meetings can be planned up to ${MAX_DAYS_AHEAD} days ahead`);
  const mins = Number(durationMins ?? 30);
  if (!Number.isInteger(mins) || mins < 10 || mins > 240) throw new ValidationError('Length must be between 10 and 240 minutes');
  return { at, mins };
};

/**
 * Schedules a meeting. body: { kind: CLASS|PARENT, sectionId, studentId?, title, agenda?, scheduledAt,
 * durationMins?, provider?: JITSI|LINK, externalUrl?, sendSms? }
 */
const createMeeting = async (db, { institutionId, user, body }) => {
  const kind = body.kind === 'PARENT' ? 'PARENT' : body.kind === 'CLASS' ? 'CLASS' : null;
  if (!kind) throw new ValidationError('Choose a whole-class meeting or a one-parent meeting');
  const title = String(body.title || '').trim();
  if (!title) throw new ValidationError('Give the meeting a title');
  if (title.length > 150) throw new ValidationError('The title can be at most 150 characters');
  const agenda = body.agenda ? String(body.agenda).trim().slice(0, 1000) : null;
  const { at, mins } = checkTime(body.scheduledAt, body.durationMins);
  const provider = body.provider === 'LINK' ? 'LINK' : 'JITSI';
  const externalUrl = provider === 'LINK' ? cleanLink(body.externalUrl) : null;

  let sectionId = body.sectionId || null;
  let studentId = null;
  if (kind === 'PARENT') {
    const student = await db.student.findFirst({ where: { id: body.studentId || '', institutionId, status: 'ACTIVE' }, select: { id: true, sectionId: true } });
    if (!student) throw new NotFoundError('Choose a student of this school');
    if (!student.sectionId) throw new ValidationError('This student has no class yet');
    studentId = student.id;
    sectionId = student.sectionId;
  }
  const section = sectionId ? await db.section.findFirst({ where: { id: sectionId, semester: { course: { institutionId } } }, select: { id: true } }) : null;
  if (!section) throw new NotFoundError('Choose a class of this school');
  const allowed = await allowedSectionIds(db, user, institutionId);
  if (allowed && !allowed.includes(sectionId)) throw new AuthorizationError('You can hold meetings only for the classes you teach');

  const meeting = await db.onlineMeeting.create({
    data: {
      institutionId, kind, title, agenda, sectionId, studentId,
      hostStaffId: user.staffId || null, createdById: user.id,
      scheduledAt: at, durationMins: mins, provider, externalUrl,
      roomName: `scoms-${crypto.randomBytes(16).toString('hex')}`,
    },
    select: { ...MEETING_SELECT, institutionId: true },
  });
  const school = await db.institution.findUnique({ where: { id: institutionId }, select: { name: true } });
  const told = await notify(db, meeting, {
    title: kind === 'CLASS' ? 'Online parent meeting' : 'Online meeting with the teacher',
    message: `${title} — ${when(at)}. Open Meetings to join.`,
    sms: body.sendSms === true,
    schoolName: school?.name,
  });
  const [shaped] = await withCounts(db, [meeting]);
  return { meeting: shaped, ...told };
};

const loadManaged = async (db, { institutionId, user, id }) => {
  const meeting = await db.onlineMeeting.findFirst({ where: { id, institutionId }, select: { ...MEETING_SELECT, institutionId: true } });
  if (!meeting) throw new NotFoundError('Meeting not found');
  if (!canManage(user, meeting)) throw new AuthorizationError('Only the teacher holding this meeting can change it');
  return meeting;
};

/** reschedule (scheduledAt / durationMins / title / agenda) — parents are told when the time changes */
const updateMeeting = async (db, { institutionId, user, id, body }) => {
  const meeting = await loadManaged(db, { institutionId, user, id });
  if (meeting.status === 'CANCELLED') throw new ValidationError('This meeting was cancelled');
  const data = {};
  if (body.title !== undefined) {
    const t = String(body.title).trim();
    if (!t || t.length > 150) throw new ValidationError('The title must be 1–150 characters');
    data.title = t;
  }
  if (body.agenda !== undefined) data.agenda = body.agenda ? String(body.agenda).trim().slice(0, 1000) : null;
  const moved = body.scheduledAt !== undefined || body.durationMins !== undefined;
  if (moved) {
    const { at, mins } = checkTime(body.scheduledAt ?? meeting.scheduledAt, body.durationMins ?? meeting.durationMins);
    data.scheduledAt = at;
    data.durationMins = mins;
    data.reminderSentAt = null; // the new time gets its own reminder
  }
  const updated = await db.onlineMeeting.update({ where: { id }, data, select: { ...MEETING_SELECT, institutionId: true } });
  if (moved && updated.scheduledAt.getTime() !== new Date(meeting.scheduledAt).getTime()) {
    await notify(db, updated, { title: 'Meeting time changed', message: `${updated.title} — now ${when(updated.scheduledAt)}.` });
  }
  const [shaped] = await withCounts(db, [updated]);
  return shaped;
};

const cancelMeeting = async (db, { institutionId, user, id, reason }) => {
  const meeting = await loadManaged(db, { institutionId, user, id });
  if (meeting.status === 'CANCELLED') return (await withCounts(db, [meeting]))[0];
  const cancelled = await db.onlineMeeting.update({
    where: { id },
    data: { status: 'CANCELLED', cancelReason: reason ? String(reason).trim().slice(0, 300) : null },
    select: { ...MEETING_SELECT, institutionId: true },
  });
  await notify(db, cancelled, { title: 'Meeting cancelled', message: `${cancelled.title} (${when(cancelled.scheduledAt)}) is cancelled.${cancelled.cancelReason ? ` ${cancelled.cancelReason}` : ''}` });
  return (await withCounts(db, [cancelled]))[0];
};

// ---------------------------------------------------------------- join + attendance

/**
 * Join: checks the person may join and that it is time, records the join, returns the link to open.
 * Parents: only meetings of their own children. Staff: the host, or anyone who may manage it.
 */
const joinMeeting = async (db, { institutionId, user, id, displayName }) => {
  const meeting = await db.onlineMeeting.findFirst({
    where: { id, institutionId },
    select: { id: true, kind: true, title: true, sectionId: true, studentId: true, hostStaffId: true, scheduledAt: true, durationMins: true, status: true, provider: true, roomName: true, externalUrl: true },
  });
  if (!meeting) throw new NotFoundError('Meeting not found');
  if (meeting.status === 'CANCELLED') throw new ValidationError('This meeting was cancelled');
  let studentId = null;
  let host = false;
  if (user.role === ROLES.PARENT) {
    const mine = await db.parentStudent.findFirst({
      where: {
        parentId: user.parentId || '__none__',
        ...(meeting.kind === 'PARENT' ? { studentId: meeting.studentId } : { student: { sectionId: meeting.sectionId, status: 'ACTIVE' } }),
      },
      select: { studentId: true },
    });
    if (!mine) throw new AuthorizationError('This meeting is not for your child');
    studentId = mine.studentId;
  } else if (user.role === ROLES.STUDENT) {
    throw new AuthorizationError('Parent meetings are for parents');
  } else {
    host = Boolean(user.staffId && user.staffId === meeting.hostStaffId);
    if (!host && !canManage(user, meeting)) {
      const allowed = await allowedSectionIds(db, user, institutionId);
      if (allowed && !allowed.includes(meeting.sectionId)) throw new AuthorizationError('This meeting is not for your classes');
    }
  }
  if (!canJoinNow(meeting, { host: host || user.role !== ROLES.PARENT })) {
    const opens = new Date(new Date(meeting.scheduledAt).getTime() - (host ? HOST_EARLY_MINS : JOIN_EARLY_MINS) * 60_000);
    throw new ValidationError(Date.now() < opens.getTime() ? `You can join from ${when(opens)}` : 'This meeting is over');
  }
  await db.onlineMeetingJoin.upsert({
    where: { meetingId_userId: { meetingId: meeting.id, userId: user.id } },
    update: { lastJoinedAt: new Date(), joinCount: { increment: 1 } },
    create: { institutionId, meetingId: meeting.id, userId: user.id, studentId, role: user.role },
  });
  // free meet.jit.si (own tab), a host's own link, or the own Jitsi server (inside SCOMS, with a one-time pass;
  // the teacher / office joins as host) — shared/meetings/videoProvider.js
  const asHost = user.role !== ROLES.PARENT && (host || canManage(user, meeting));
  const target = await require('./videoProvider').joinTarget(meeting, { displayName: displayName || 'Guest', userId: user.id, host: asHost });
  return { ...target, provider: meeting.provider, title: meeting.title };
};

/** who was invited and who joined — families of the class (or the one student), staff who joined */
const attendance = async (db, { institutionId, user, id }) => {
  const meeting = await db.onlineMeeting.findFirst({ where: { id, institutionId }, select: { ...MEETING_SELECT, institutionId: true } });
  if (!meeting) throw new NotFoundError('Meeting not found');
  if (!canManage(user, meeting)) {
    const allowed = await allowedSectionIds(db, user, institutionId);
    if (allowed && !allowed.includes(meeting.sectionId)) throw new AuthorizationError('This meeting is not for your classes');
  }
  const [students, joins] = await Promise.all([
    db.student.findMany({
      where: meeting.kind === 'PARENT' ? { id: meeting.studentId } : { sectionId: meeting.sectionId, status: 'ACTIVE' },
      select: { id: true, firstName: true, lastName: true, rollNumber: true, parents: { select: { parent: { select: { userId: true } } } } },
      orderBy: [{ rollNumber: 'asc' }, { firstName: 'asc' }],
    }),
    db.onlineMeetingJoin.findMany({ where: { meetingId: id }, select: { userId: true, studentId: true, role: true, firstJoinedAt: true, joinCount: true } }),
  ]);
  const byStudent = new Map();
  joins.filter((j) => j.role === ROLES.PARENT).forEach((j) => { if (!byStudent.has(j.studentId)) byStudent.set(j.studentId, j); });
  const byUser = new Map(joins.map((j) => [j.userId, j]));
  const families = students.map((s) => {
    const joined = byStudent.get(s.id) || s.parents.map((p) => byUser.get(p.parent.userId)).find(Boolean) || null;
    return { studentId: s.id, name: personName(s), rollNumber: s.rollNumber, hasParentLogin: s.parents.length > 0, joined: Boolean(joined), joinedAt: joined?.firstJoinedAt || null };
  });
  return {
    meeting: (await withCounts(db, [meeting]))[0],
    families,
    joinedFamilies: families.filter((f) => f.joined).length,
    staffJoined: joins.filter((j) => j.role !== ROLES.PARENT).length,
  };
};

// ---------------------------------------------------------------- the 15-minutes-before reminder

/** one query a minute; each meeting is claimed (reminderSentAt set) before its alert, so it goes out once */
const sendDueReminders = async (db = require('../database/client'), now = new Date()) => {
  const due = await db.onlineMeeting.findMany({
    where: { status: 'SCHEDULED', reminderSentAt: null, scheduledAt: { gt: now, lte: new Date(now.getTime() + 15 * 60_000) } },
    select: { ...MEETING_SELECT, institutionId: true },
    take: 200,
  });
  let sent = 0;
  for (const m of due) {
    const claimed = await db.onlineMeeting.updateMany({ where: { id: m.id, reminderSentAt: null }, data: { reminderSentAt: now } });
    if (!claimed.count) continue; // another server took it
    await notify(db, m, { title: 'Meeting starts soon', message: `${m.title} starts at ${when(m.scheduledAt)}. Open Meetings to join.` });
    sent += 1;
  }
  return { due: due.length, sent };
};

let timer = null;
const startMeetingReminderJob = (logger) => {
  if (timer) return;
  const tick = () => {
    sendDueReminders().catch((err) => logger?.warn?.(`Meeting reminders failed: ${err.message}`));
    // parents' meeting requests nobody answered in time → expired (meetingRequestService)
    require('./meetingRequestService').expireDue().catch((err) => logger?.warn?.(`Meeting request expiry failed: ${err.message}`));
  };
  timer = setInterval(tick, 60_000);
  timer.unref?.();
  setTimeout(tick, 15_000).unref?.();
};

module.exports = {
  createMeeting, updateMeeting, cancelMeeting, joinMeeting, attendance,
  listForStaff, listForInstitution, listForParent, invitedParents, allowedSectionIds,
  sendDueReminders, startMeetingReminderJob, canJoinNow, stateOf,
  // used by meetingRequestService (accepting a parent's request makes a meeting)
  notify, checkTime, cleanLink, withCounts, MEETING_SELECT,
};
