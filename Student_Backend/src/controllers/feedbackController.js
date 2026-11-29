/**
 * Student — Anonymous Course/Faculty Feedback Controller
 *
 * True anonymity: this controller never returns studentId anywhere — only whether the
 * calling student has already submitted feedback for a subject (so the UI can disable
 * the form), never the content or identity tied to any other student's submission.
 */
const { prisma, sendSuccess, ValidationError } = require('../../../shared');
const { studentSubjectWhere } = require('../../../shared/academic/electives');

/** Subjects for the student's own course, each flagged with whether feedback was already given. */
const getFeedbackSubjects = async (req, res, next) => {
  try {
    const student = await prisma.student.findUnique({ where: { id: req.user.studentId }, select: { courseId: true } });
    if (!student?.courseId) return sendSuccess(res, [], 'Subjects retrieved');

    const subjects = await prisma.subject.findMany({
      where: studentSubjectWhere({ id: req.user.studentId, courseId: student.courseId }) /* core subjects + this student's electives */,
      select: {
        id: true,
        name: true,
        courseFeedback: { where: { studentId: req.user.studentId }, select: { rating: true } },
      },
      orderBy: { name: 'asc' },
    });

    const withStatus = subjects.map((s) => ({
      id: s.id,
      name: s.name,
      alreadySubmitted: s.courseFeedback.length > 0,
      myRating: s.courseFeedback[0]?.rating ?? null,
    }));

    return sendSuccess(res, withStatus, 'Subjects retrieved');
  } catch (err) {
    next(err);
  }
};

const submitFeedback = async (req, res, next) => {
  try {
    const { subjectId } = req.body;
    const rating = Number(req.body.rating);
    const comments = typeof req.body.comments === 'string' ? req.body.comments.trim().slice(0, 1000) || null : null;
    if (!subjectId || !req.body.rating) throw new ValidationError('subjectId and rating are required');
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new ValidationError('rating must be a whole number from 1 to 5');

    // Only a subject this student actually studies — same rule as the list above. Without it a
    // student could post feedback against any subject id, including another school's.
    const me = await prisma.student.findUnique({ where: { id: req.user.studentId }, select: { courseId: true } });
    const mine = me?.courseId
      ? await prisma.subject.findFirst({ where: { id: subjectId, ...studentSubjectWhere({ id: req.user.studentId, courseId: me.courseId }) }, select: { id: true } })
      : null;
    if (!mine) throw new ValidationError('You can only give feedback on your own subjects');

    const existing = await prisma.courseFeedback.findUnique({
      where: { studentId_subjectId: { studentId: req.user.studentId, subjectId } },
    });
    if (existing) throw new ValidationError('Feedback already submitted for this subject');

    await prisma.courseFeedback.create({
      data: { studentId: req.user.studentId, subjectId, rating, comments },
    });

    // Never return the created row — reinforces that nothing identity-linked comes back.
    return sendSuccess(res, null, 'Anonymous feedback submitted. Thank you!', 201);
  } catch (err) {
    next(err);
  }
};

module.exports = { getFeedbackSubjects, submitFeedback };
