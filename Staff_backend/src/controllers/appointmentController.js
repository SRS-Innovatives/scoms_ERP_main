/**
 * Staff — Appointment Requests Controller (counselling / mentorship slot approvals)
 *
 * A teacher sees only the requests booked WITH them (staffId = me) and can only answer those.
 */
const { prisma, sendSuccess, NotFoundError, ValidationError, BusinessRuleError, pushNotificationToMany } = require('../../../shared');

const VALID_STATUSES = ['APPROVED', 'REJECTED', 'COMPLETED'];
const LIST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'COMPLETED'];
// where a request may go from where it is now; REJECTED and COMPLETED are final
const NEXT = { PENDING: ['APPROVED', 'REJECTED'], APPROVED: ['COMPLETED', 'REJECTED'], REJECTED: [], COMPLETED: [] };

/** "14 Nov 2026" from a stored calendar date (midnight UTC — read in UTC so no time zone shifts it). */
const dayText = (d) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const WORDS = { APPROVED: 'approved', REJECTED: 'declined', COMPLETED: 'marked as completed' };

const getMyAppointments = async (req, res, next) => {
  try {
    const { status } = req.query;
    if (status && !LIST_STATUSES.includes(status)) throw new ValidationError(`status must be one of ${LIST_STATUSES.join(', ')}`);
    const appointments = await prisma.appointment.findMany({
      where: { staffId: req.user.staffId, ...(status && { status }) },
      select: {
        id: true, slotDate: true, slotTime: true, purpose: true, status: true, createdAt: true,
        student: { select: { firstName: true, lastName: true, rollNumber: true, section: { select: { name: true } } } },
      },
      orderBy: [{ slotDate: 'desc' }, { slotTime: 'desc' }],
      take: 200,
    });
    return sendSuccess(res, appointments, 'Appointments retrieved');
  } catch (err) {
    next(err);
  }
};

const updateAppointmentStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    if (!VALID_STATUSES.includes(status)) throw new ValidationError(`status must be one of ${VALID_STATUSES.join(', ')}`);

    const appointment = await prisma.appointment.findFirst({
      where: { id, staffId: req.user.staffId },
      select: {
        id: true, status: true, slotDate: true, slotTime: true,
        student: { select: { firstName: true, userId: true, parents: { select: { parent: { select: { userId: true } } } } } },
      },
    });
    if (!appointment) throw new NotFoundError('Appointment not found or access denied');

    if (appointment.status === status) return sendSuccess(res, { id, status }, `Appointment already ${WORDS[status]}`); // a double tap
    if (!(NEXT[appointment.status] || []).includes(status)) {
      throw new BusinessRuleError(`A ${String(appointment.status).toLowerCase()} appointment cannot be ${WORDS[status]}`);
    }

    const updated = await prisma.appointment.update({ where: { id }, data: { status }, select: { id: true, status: true } });

    // Tell the student and their linked parents (a parent may have booked it). Best-effort — never blocks.
    const studentUserIds = [appointment.student?.userId].filter(Boolean);
    const parentUserIds = (appointment.student?.parents || []).map((p) => p.parent?.userId).filter(Boolean);
    const when = `${dayText(appointment.slotDate)} at ${appointment.slotTime}`;
    prisma.staff
      .findUnique({ where: { id: req.user.staffId }, select: { firstName: true, lastName: true } })
      .then((t) => {
        const teacher = [t?.firstName, t?.lastName].filter(Boolean).join(' ') || 'your teacher';
        const title = `Appointment ${status === 'REJECTED' ? 'declined' : status.toLowerCase()}`;
        return Promise.all([
          studentUserIds.length &&
            pushNotificationToMany({
              userIds: studentUserIds,
              institutionId: req.institutionId,
              title,
              message: `Your appointment with ${teacher} on ${when} was ${WORDS[status]}.`,
              type: 'APPOINTMENT',
              link: '/student/appointments',
            }),
          parentUserIds.length &&
            pushNotificationToMany({
              userIds: [...new Set(parentUserIds)],
              institutionId: req.institutionId,
              title,
              message: `${appointment.student?.firstName || 'Your child'}'s appointment with ${teacher} on ${when} was ${WORDS[status]}.`,
              type: 'APPOINTMENT',
              link: '/student/appointments',
            }),
        ]);
      })
      .catch(() => {});

    return sendSuccess(res, updated, `Appointment ${WORDS[status]}`);
  } catch (err) {
    next(err);
  }
};

module.exports = { getMyAppointments, updateAppointmentStatus };
