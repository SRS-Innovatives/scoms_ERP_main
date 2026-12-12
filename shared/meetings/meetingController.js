/**
 * Online Meetings HTTP handlers — the same for the Staff backend (a teacher's own meetings) and the Institute
 * Admin backend (every meeting of the school). The rules live in meetingService.js.
 *
 *   GET    /meetings                 { upcoming, past, nextBefore }   ?before=<iso> for older; admin: ?sectionId= &hostStaffId=
 *   GET    /meetings/options         the classes this user may hold meetings for
 *   GET    /meetings/students?sectionId=   a class's students (for a one-parent meeting)
 *   POST   /meetings                 schedule
 *   PATCH  /meetings/:id             change time / title / agenda
 *   POST   /meetings/:id/cancel      { reason? }
 *   POST   /meetings/:id/join        → { url } to open
 *   GET    /meetings/:id/attendance  families invited / joined
 */
const prisma = require('../database/client');
const { sendSuccess, ValidationError } = require('../index');
const svc = require('./meetingService');

const isAdminPortal = (req) => !req.user.staffId || ['INSTITUTE_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(req.user.role);
const wrap = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (err) { next(err); } };

const list = wrap(async (req, res) => {
  const opts = { before: req.query.before, take: Math.min(Number(req.query.take) || 20, 50) };
  const data = isAdminPortal(req)
    ? await svc.listForInstitution(prisma, req.institutionId, { ...opts, sectionId: req.query.sectionId, hostStaffId: req.query.hostStaffId })
    : await svc.listForStaff(prisma, req.institutionId, req.user, opts);
  return sendSuccess(res, data, 'Meetings');
});

const options = wrap(async (req, res) => {
  const allowed = await svc.allowedSectionIds(prisma, req.user, req.institutionId);
  const sections = await prisma.section.findMany({
    where: { semester: { course: { institutionId: req.institutionId } }, ...(allowed ? { id: { in: allowed } } : {}) },
    select: { id: true, name: true, semester: { select: { course: { select: { name: true } } } }, _count: { select: { students: { where: { status: 'ACTIVE' } } } } },
    orderBy: [{ semester: { course: { name: 'asc' } } }, { name: 'asc' }],
  });
  return sendSuccess(res, {
    classes: sections.map((s) => ({ id: s.id, name: [s.semester?.course?.name, s.name].filter(Boolean).join(' - '), students: s._count.students })),
  }, 'Meeting options');
});

const students = wrap(async (req, res) => {
  const sectionId = String(req.query.sectionId || '');
  if (!sectionId) throw new ValidationError('Choose a class');
  const allowed = await svc.allowedSectionIds(prisma, req.user, req.institutionId);
  if (allowed && !allowed.includes(sectionId)) return sendSuccess(res, [], 'Students');
  const rows = await prisma.student.findMany({
    where: { sectionId, institutionId: req.institutionId, status: 'ACTIVE' },
    select: { id: true, firstName: true, lastName: true, rollNumber: true, _count: { select: { parents: true } } },
    orderBy: [{ rollNumber: 'asc' }, { firstName: 'asc' }],
  });
  return sendSuccess(res, rows.map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName || ''}`.trim(), rollNumber: s.rollNumber, hasParentLogin: s._count.parents > 0 })), 'Students');
});

const create = wrap(async (req, res) => {
  const result = await svc.createMeeting(prisma, { institutionId: req.institutionId, user: req.user, body: req.body || {} });
  const told = `${result.parentsTold} parent${result.parentsTold === 1 ? '' : 's'} told in the app${result.smsQueued ? `, ${result.smsQueued} SMS on the way` : ''}`;
  return sendSuccess(res, result, `Meeting scheduled — ${told}`, 201);
});

const update = wrap(async (req, res) => sendSuccess(res, await svc.updateMeeting(prisma, { institutionId: req.institutionId, user: req.user, id: req.params.id, body: req.body || {} }), 'Meeting updated'));

const cancel = wrap(async (req, res) => sendSuccess(res, await svc.cancelMeeting(prisma, { institutionId: req.institutionId, user: req.user, id: req.params.id, reason: req.body?.reason }), 'Meeting cancelled — everyone invited has been told'));

const join = wrap(async (req, res) => {
  const staff = req.user.staffId ? await prisma.staff.findUnique({ where: { id: req.user.staffId }, select: { firstName: true, lastName: true } }) : null;
  const displayName = staff ? `${staff.firstName} ${staff.lastName || ''}`.trim() : 'School office';
  return sendSuccess(res, await svc.joinMeeting(prisma, { institutionId: req.institutionId, user: req.user, id: req.params.id, displayName }), 'Opening the meeting');
});

const attendance = wrap(async (req, res) => sendSuccess(res, await svc.attendance(prisma, { institutionId: req.institutionId, user: req.user, id: req.params.id }), 'Meeting attendance'));

/** mounts the routes on a router (the caller has already applied auth + tenant) */
const mountMeetingRoutes = (router, { requireModule }) => {
  router.use('/meetings', requireModule('online_meetings'));
  router.get('/meetings', list);
  router.get('/meetings/options', options);
  router.get('/meetings/students', students);
  router.post('/meetings', create);
  router.patch('/meetings/:id', update);
  router.post('/meetings/:id/cancel', cancel);
  router.post('/meetings/:id/join', join);
  router.get('/meetings/:id/attendance', attendance);
};

module.exports = { mountMeetingRoutes, list, options, students, create, update, cancel, join, attendance };
