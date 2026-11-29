/**
 * Student early warning — HTTP handlers for two portals:
 *   admin  Institute Admin: the whole school, fee reasons included, limits + "Recalculate now", SMS to parents
 *   staff  Staff portal / staff app: class teachers see their own sections; Principal / Vice Principal the
 *          whole school. Never any fee information. In-app messages to parents only.
 */
const prisma = require('../database/client');
const { sendSuccess } = require('../utils/responseFormatter');
const { getStaffScope } = require('../academic/teachingScope');
const ew = require('./earlyWarning');

const wrap = (fn) => async (req, res, next) => { try { return await fn(req, res); } catch (err) { return next(err); } };

/** Who wrote a note: the staff member's name, or "School office" for an admin account without a staff profile
 * (teachers read the history — an admin's login email is not shown to them). */
const authorOf = async (req) => {
  const staff = await prisma.staff.findFirst({ where: { userId: req.user.id }, select: { firstName: true, lastName: true } });
  const name = staff ? `${staff.firstName} ${staff.lastName}`.trim() : null;
  return { id: req.user.id, name: name || 'School office' };
};

const ADMIN = { admin: true };
const filters = (q) => ({ level: q.level, sectionId: q.sectionId, courseId: q.courseId, q: q.q, followUpDue: q.followUpDue === 'true' });

const admin = {
  list: wrap(async (req, res) => sendSuccess(res, await ew.listRisks(prisma, req.institutionId, ADMIN, filters(req.query)), 'Students at risk')),
  detail: wrap(async (req, res) => sendSuccess(res, await ew.studentDetail(prisma, req.institutionId, ADMIN, req.params.studentId), 'Student')),
  addNote: wrap(async (req, res) => sendSuccess(res, await ew.addNote(prisma, req.institutionId, ADMIN, req.params.studentId, await authorOf(req), req.body), 'Saved', 201)),
  message: wrap(async (req, res) => {
    const r = await ew.messageParents(prisma, req.institutionId, ADMIN, req.params.studentId, await authorOf(req), req.body);
    return sendSuccess(res, r, `Message sent${r.sms ? ` (${r.sms} SMS)` : ''}`);
  }),
  settings: wrap(async (req, res) => sendSuccess(res, await ew.settingsOf(prisma, req.institutionId), 'Early-warning settings')),
  saveSettings: wrap(async (req, res) => sendSuccess(res, await ew.saveSettings(prisma, req.institutionId, req.body), 'Settings saved — press Recalculate to apply them now')),
  recalculate: wrap(async (req, res) => {
    const r = await ew.computeInstitution(prisma, req.institutionId, { notify: true });
    return sendSuccess(res, r, `Done — ${r.AT_RISK} at risk, ${r.WATCH} to watch`);
  }),
};

/** Staff scope: Principal / VP → whole school (null), others → the sections they are class teacher of. */
const staffScope = async (req) => {
  const scope = await getStaffScope(req.user, req.institutionId);
  return { admin: false, sectionIds: scope.viewsWholeInstitution ? null : scope.classTeacherSectionIds, wholeSchool: scope.viewsWholeInstitution };
};

const staff = {
  list: wrap(async (req, res) => {
    const scope = await staffScope(req);
    if (scope.sectionIds && !scope.sectionIds.length) {
      return sendSuccess(res, { items: [], summary: { WATCH: 0, AT_RISK: 0 }, lastRunAt: null, notClassTeacher: true }, 'Students at risk');
    }
    const data = await ew.listRisks(prisma, req.institutionId, scope, filters(req.query));
    return sendSuccess(res, { ...data, wholeSchool: scope.wholeSchool }, 'Students at risk');
  }),
  detail: wrap(async (req, res) => sendSuccess(res, await ew.studentDetail(prisma, req.institutionId, await staffScope(req), req.params.studentId), 'Student')),
  addNote: wrap(async (req, res) => sendSuccess(res, await ew.addNote(prisma, req.institutionId, await staffScope(req), req.params.studentId, await authorOf(req), req.body), 'Saved', 201)),
  message: wrap(async (req, res) => {
    const r = await ew.messageParents(prisma, req.institutionId, await staffScope(req), req.params.studentId, await authorOf(req), { message: req.body?.message });
    return sendSuccess(res, r, 'Message sent to the parents in the app');
  }),
};

module.exports = { admin, staff };
