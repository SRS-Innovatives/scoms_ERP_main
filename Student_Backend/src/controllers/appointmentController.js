/**
 * Student — Counselling / Mentorship Appointment Booking Controller
 *
 * A student can only book with staff who actually teach their section (same
 * SubjectTeacherMapping-derived directory used by Messaging), never an arbitrary staffId.
 */
const { prisma, sendSuccess, NotFoundError, ValidationError, pushNotification } = require('../../../shared');

const MAX_PURPOSE = 300;
const TIME_24H = /^([01]\d|2[0-3]):[0-5]\d$/;
const { indiaToday, isRealDay } = require('../../../shared/utils/calendarDay');

const getMyTeachers = async (req, res, next) => {
  try {
    const student = await prisma.student.findUnique({ where: { id: req.user.studentId }, select: { sectionId: true } });
    if (!student?.sectionId) return sendSuccess(res, [], 'Teachers retrieved');

    const mappings = await prisma.subjectTeacherMapping.findMany({
      where: { sectionId: student.sectionId },
      include: { staff: { select: { id: true, firstName: true, lastName: true, designation: true } } },
      distinct: ['staffId'],
    });

    const teachers = mappings.map((m) => ({ id: m.staff.id, name: `${m.staff.firstName} ${m.staff.lastName}`, designation: m.staff.designation }));
    return sendSuccess(res, teachers, 'Teachers retrieved');
  } catch (err) {
    next(err);
  }
};

const getMyAppointments = async (req, res, next) => {
  try {
    const appointments = await prisma.appointment.findMany({
      where: { studentId: req.user.studentId },
      select: {
        id: true, slotDate: true, slotTime: true, purpose: true, status: true, createdAt: true,
        staff: { select: { firstName: true, lastName: true, designation: true } },
      },
      orderBy: { slotDate: 'desc' },
      take: 100,
    });
    return sendSuccess(res, appointments, 'Appointments retrieved');
  } catch (err) {
    next(err);
  }
};

const bookAppointment = async (req, res, next) => {
  try {
    const { staffId, slotTime } = req.body;
    const day = String(req.body.slotDate || '').slice(0, 10);
    const purpose = typeof req.body.purpose === 'string' ? req.body.purpose.trim() : '';
    if (!staffId || !day || !slotTime) throw new ValidationError('staffId, slotDate and slotTime are required');
    if (!isRealDay(day)) throw new ValidationError('slotDate must be a valid date');
    if (day < indiaToday()) throw new ValidationError('Choose today or a later date');
    if (!TIME_24H.test(String(slotTime))) throw new ValidationError('slotTime must be a time like 14:30');
    if (purpose.length > MAX_PURPOSE) throw new ValidationError(`The reason can be at most ${MAX_PURPOSE} characters`);

    const student = await prisma.student.findUnique({ where: { id: req.user.studentId }, select: { sectionId: true, firstName: true, lastName: true } });
    const isMyTeacher = await prisma.subjectTeacherMapping.findFirst({ where: { sectionId: student?.sectionId, staffId } });
    if (!isMyTeacher) throw new NotFoundError('Teacher not found or access denied');

    // the same request twice (a double tap, a retry) must not book the slot twice
    const slotDay = new Date(day);
    const duplicate = await prisma.appointment.findFirst({
      where: { studentId: req.user.studentId, staffId, slotDate: slotDay, slotTime, status: { in: ['PENDING', 'APPROVED'] } },
      select: { id: true },
    });
    if (duplicate) throw new ValidationError('You already have a request with this teacher for that date and time');

    const appointment = await prisma.appointment.create({
      data: { institutionId: req.institutionId, studentId: req.user.studentId, staffId, slotDate: slotDay, slotTime, purpose: purpose || null },
    });

    // Tell the teacher (bell + push). Best-effort — never blocks booking.
    prisma.staff
      .findUnique({ where: { id: staffId }, select: { userId: true } })
      .then((t) =>
        t?.userId
          ? pushNotification({
              userId: t.userId,
              institutionId: req.institutionId,
              title: 'New appointment request',
              message: `${[student?.firstName, student?.lastName].filter(Boolean).join(' ') || 'A student'} asked to meet on ${day} at ${slotTime}.`,
              type: 'APPOINTMENT',
              link: '/staff/appointments',
            })
          : null,
      )
      .catch(() => {});

    return sendSuccess(res, appointment, 'Appointment slot requested', 201);
  } catch (err) {
    next(err);
  }
};

module.exports = { getMyTeachers, getMyAppointments, bookAppointment };
