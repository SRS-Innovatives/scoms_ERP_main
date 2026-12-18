/**
 * Staff — Student Leave Approval Controller
 *
 * The CLASS TEACHER of a section decides its students' leave (Principal/VP: any section,
 * HOD: their department). A subject teacher of that section sees the requests, read-only.
 * Rules live in shared/academic/teachingScope.js.
 */
const { prisma, sendSuccess, NotFoundError, ValidationError, AuthorizationError, teachingScope, pushNotificationToMany } = require('../../../shared');
const { hasValue } = require('../../../shared/media/mediaUrl');
const workflow = require('../../../shared/workflow/engine');
const { withSchoolDays, leaveDaysText } = require('../../../shared/academic/offDays');

const VALID_STATUSES = ['APPROVED', 'REJECTED'];

const getStudentLeaves = async (req, res, next) => {
  try {
    const [decideSectionIds, scope] = await Promise.all([
      teachingScope.getLeaveApprovalSectionIds(req.user, req.institutionId),
      teachingScope.getStaffScope(req.user, req.institutionId),
    ]);
    const teachSectionIds = scope.assignments.map((a) => a.sectionId).filter(Boolean);
    const visibleSectionIds = [...new Set([...decideSectionIds, ...teachSectionIds])];
    if (visibleSectionIds.length === 0) return sendSuccess(res, [], 'Student leave requests retrieved');

    // attachments aren't shown in the list — say whether there is one instead of sending every file
    const leaves = await prisma.leaveRequest.findMany({
      where: { institutionId: req.institutionId, studentId: { not: null }, student: { sectionId: { in: visibleSectionIds } } },
      omit: { attachmentUrl: true },
      include: { student: { select: { firstName: true, lastName: true, rollNumber: true, sectionId: true, section: { select: { name: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
    const withAttachment = await hasValue(prisma, 'LeaveRequest', 'attachmentUrl', leaves.map((l) => l.id));
    leaves.forEach((l) => { l.hasAttachment = withAttachment.get(l.id) || false; });
    // school days in each leave — Sundays and the school's holidays not counted; one holiday query for the list
    await withSchoolDays(prisma, req.institutionId, leaves);

    // canDecide: true only where this staff member is the deciding authority — and never while
    // the request is in the school's approval chain (it is decided in My Approvals then)
    const withChain = await workflow.withChainInfo('STUDENT_LEAVE', leaves, req.institutionId);
    const withRights = withChain.map((l) => ({ ...l, canDecide: !l.approvalChain && decideSectionIds.includes(l.student?.sectionId) }));
    return sendSuccess(res, withRights, 'Student leave requests retrieved');
  } catch (err) {
    next(err);
  }
};

const updateStudentLeaveStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    if (!VALID_STATUSES.includes(status)) throw new ValidationError(`status must be one of ${VALID_STATUSES.join(', ')}`);

    const leave = await prisma.leaveRequest.findFirst({
      where: { id, institutionId: req.institutionId, studentId: { not: null } },
      select: {
        id: true,
        startDate: true,
        endDate: true,
        student: { select: { sectionId: true, userId: true, firstName: true, parents: { select: { parent: { select: { userId: true } } } } } },
      },
    });
    if (!leave) throw new NotFoundError('Leave request not found or access denied');
    const sectionIds = await teachingScope.getLeaveApprovalSectionIds(req.user, req.institutionId);
    if (!sectionIds.includes(leave.student?.sectionId)) {
      throw new AuthorizationError("Only the student's class teacher can approve or reject this leave");
    }
    await workflow.assertNotInChain('STUDENT_LEAVE', id, req.institutionId);

    const updated = await prisma.leaveRequest.update({
      where: { id },
      data: { status, approvedBy: req.user.email },
      omit: { attachmentUrl: true },
    });

    // Let the student AND their linked parents know (a parent may have applied from the
    // parent app). Best-effort — never blocks the decision itself.
    const days = await leaveDaysText(prisma, req.institutionId, leave.startDate, leave.endDate);
    const parentUserIds = (leave.student?.parents || []).map((p) => p.parent?.userId).filter(Boolean);
    const title = `Leave ${status === 'APPROVED' ? 'Approved' : 'Rejected'}`;
    Promise.all([
      pushNotificationToMany({
        userIds: [leave.student?.userId].filter(Boolean),
        institutionId: req.institutionId,
        title,
        message: `Your leave request for ${days} was ${status.toLowerCase()} by your class teacher.`,
        type: 'LEAVE',
        link: '/student/leave',
      }),
      parentUserIds.length
        ? pushNotificationToMany({
            userIds: [...new Set(parentUserIds)],
            institutionId: req.institutionId,
            title,
            message: `${leave.student?.firstName || 'Your child'}'s leave request for ${days} was ${status.toLowerCase()} by the class teacher.`,
            type: 'LEAVE',
            link: '/student/leave',
          })
        : null,
    ]).catch(() => {});

    return sendSuccess(res, updated, `Leave request ${status.toLowerCase()}`);
  } catch (err) {
    next(err);
  }
};

module.exports = { getStudentLeaves, updateStudentLeaveStatus };
