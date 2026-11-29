/**
 * Institute Admin → "Send new password" (a temporary password by SMS / email, changed at the next login)
 * for someone of this institution: a student, a student's parent, or a staff member.
 * Body: { studentId, who: 'STUDENT' | 'PARENT' } or { staffId } or { userId }.
 */
const { prisma, sendSuccess, ValidationError, NotFoundError } = require('../../../shared');
const { issueTempPassword } = require('../../../shared/auth/tempPassword');

const resolveUserId = async (institutionId, body) => {
  if (body.studentId) {
    const s = await prisma.student.findFirst({
      where: { id: String(body.studentId), institutionId },
      select: { userId: true, parents: { select: { parent: { select: { userId: true } } } } },
    });
    if (!s) throw new NotFoundError('Student not found');
    if (body.who === 'PARENT') {
      const parentUserId = s.parents[0]?.parent?.userId;
      if (!parentUserId) throw new ValidationError('This student has no parent login');
      return parentUserId;
    }
    return s.userId;
  }
  if (body.staffId) {
    const st = await prisma.staff.findFirst({ where: { id: String(body.staffId), institutionId }, select: { userId: true } });
    if (!st) throw new NotFoundError('Staff member not found');
    return st.userId;
  }
  if (body.userId) return String(body.userId);
  throw new ValidationError('Say whose password to send');
};

const sendTempPassword = async (req, res, next) => {
  try {
    const userId = await resolveUserId(req.institutionId, req.body || {});
    if (userId === req.user.id) throw new ValidationError('Change your own password from your profile instead');
    const target = await prisma.user.findFirst({ where: { id: userId, institutionId: req.institutionId, deletedAt: null }, select: { role: true } });
    if (!target) throw new NotFoundError('User not found in this institution');
    if (['SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(target.role)) throw new ValidationError('Not allowed for this account');
    const r = await issueTempPassword(prisma, { userId, byUserId: req.user.id, institutionId: req.institutionId });
    return sendSuccess(res, r, r.delivered ? `A new temporary password was sent to ${r.sentTo.join(' and ')}` : 'No mobile or email on file — give this temporary password to the person yourself');
  } catch (err) { return next(err); }
};

module.exports = { sendTempPassword };
