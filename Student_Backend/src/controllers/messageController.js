/**
 * Student — Teacher Messaging Controller
 *
 * A student can only message staff who actually teach their own section (resolved via
 * real SubjectTeacherMapping), and can only ever see conversations they are a party to.
 */
const { prisma, sendSuccess, NotFoundError, ValidationError, findConversation, pushNotification } = require('../../../shared');

const MAX_LENGTH = 2000;

/** My teachers, each with the latest message between us (`lastMessage`, or null) so the app can
 * show a chat list — one message query for all teachers, not one per teacher. */
const getMyTeachers = async (req, res, next) => {
  try {
    const student = await prisma.student.findUnique({ where: { id: req.user.studentId }, select: { sectionId: true } });
    if (!student?.sectionId) return sendSuccess(res, [], 'Teachers retrieved');

    const mappings = await prisma.subjectTeacherMapping.findMany({
      where: { sectionId: student.sectionId },
      include: { staff: { select: { userId: true, firstName: true, lastName: true, designation: true } }, subject: { select: { name: true } } },
      distinct: ['staffId'],
    });

    const teacherUserIds = mappings.map((m) => m.staff.userId).filter(Boolean);
    const recent = teacherUserIds.length
      ? await prisma.message.findMany({
          where: {
            OR: [
              { senderId: req.user.id, receiverId: { in: teacherUserIds } },
              { receiverId: req.user.id, senderId: { in: teacherUserIds } },
            ],
          },
          orderBy: { createdAt: 'desc' },
          take: 500,
          select: { senderId: true, receiverId: true, content: true, createdAt: true },
        })
      : [];
    const last = new Map();
    for (const m of recent) {
      const other = m.senderId === req.user.id ? m.receiverId : m.senderId;
      if (!last.has(other)) last.set(other, { content: m.content.slice(0, 140), createdAt: m.createdAt, fromMe: m.senderId === req.user.id });
    }

    const teachers = mappings.map((m) => ({
      userId: m.staff.userId,
      name: `${m.staff.firstName} ${m.staff.lastName}`,
      designation: m.staff.designation,
      subject: m.subject.name,
      lastMessage: last.get(m.staff.userId) || null,
    }));

    return sendSuccess(res, teachers, 'Teachers retrieved');
  } catch (err) {
    next(err);
  }
};

const isMyTeacher = async (studentSectionId, teacherUserId) => {
  const mapping = await prisma.subjectTeacherMapping.findFirst({
    where: { sectionId: studentSectionId, staff: { userId: teacherUserId } },
  });
  return Boolean(mapping);
};

const getConversation = async (req, res, next) => {
  try {
    const { withUserId } = req.query;
    if (!withUserId) throw new ValidationError('withUserId is required');

    const student = await prisma.student.findUnique({ where: { id: req.user.studentId }, select: { sectionId: true } });
    if (!(await isMyTeacher(student?.sectionId, withUserId))) throw new NotFoundError('Teacher not found or access denied');

    // Latest 200 messages (oldest-first, as before) — not the thread's entire history;
    // ?before=<date> pages back through older ones
    const { rows: messages, meta } = await findConversation(prisma, req.user.id, withUserId, req);

    return sendSuccess(res, messages, 'Conversation retrieved', 200, meta);
  } catch (err) {
    next(err);
  }
};

const sendMessage = async (req, res, next) => {
  try {
    const { receiverId } = req.body;
    const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';
    if (!receiverId || !content) throw new ValidationError('receiverId and content are required');
    if (content.length > MAX_LENGTH) throw new ValidationError(`A message can be at most ${MAX_LENGTH} characters`);

    const student = await prisma.student.findUnique({ where: { id: req.user.studentId }, select: { sectionId: true, firstName: true, lastName: true } });
    if (!(await isMyTeacher(student?.sectionId, receiverId))) throw new NotFoundError('Teacher not found or access denied');

    const message = await prisma.message.create({
      data: { senderId: req.user.id, receiverId, content },
    });

    // Tell the teacher (bell + push). Best-effort — never blocks sending.
    Promise.resolve(
      pushNotification({
        userId: receiverId,
        institutionId: req.institutionId,
        title: `Message from ${[student?.firstName, student?.lastName].filter(Boolean).join(' ') || 'a student'}`,
        message: content.length > 120 ? `${content.slice(0, 117)}…` : content,
        type: 'MESSAGE',
        link: '/staff/messages',
      }),
    ).catch(() => {});

    return sendSuccess(res, message, 'Message sent', 201);
  } catch (err) {
    next(err);
  }
};

module.exports = { getMyTeachers, getConversation, sendMessage };
