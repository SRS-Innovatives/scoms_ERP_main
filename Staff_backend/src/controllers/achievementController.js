/**
 * Staff — Student Achievement / Event Certificate Entry Controller
 *
 * A staff member may only log an achievement for a student in a section they actually teach.
 */
const { prisma, sendSuccess, ValidationError, BusinessRuleError, findList, pushNotification } = require('../../../shared');
const { getTaughtSectionIds } = require('../../../shared/academic/taughtSections');
const { indiaToday, isRealDay } = require('../../../shared/utils/calendarDay');

const VALID_CATEGORIES = ['ACADEMIC', 'SPORTS', 'CULTURAL', 'TECHNICAL', 'OTHER'];
const MAX_TITLE = 150;
const MAX_DESCRIPTION = 500;
const SELECT = {
  id: true, title: true, description: true, category: true, awardedDate: true, createdAt: true,
  student: { select: { firstName: true, lastName: true, rollNumber: true, section: { select: { name: true } } } },
};

/** Achievements logged for students in this staff member's own sections, most recent first. */
const getAchievements = async (req, res, next) => {
  try {
    const sectionIds = await getTaughtSectionIds(req.user.staffId);
    if (sectionIds.length === 0) return sendSuccess(res, [], 'No assigned classes yet');

    const { rows: achievements, meta: listMeta } = await findList(prisma.studentAchievement, {
      where: { institutionId: req.institutionId, student: { sectionId: { in: sectionIds } } },
      select: SELECT,
      orderBy: { awardedDate: 'desc' },
    }, req);

    return sendSuccess(res, achievements, 'Achievements retrieved successfully', 200, listMeta);
  } catch (err) {
    next(err);
  }
};

const createAchievement = async (req, res, next) => {
  try {
    const { studentId, category } = req.body;
    const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
    const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
    const day = String(req.body.awardedDate || '').slice(0, 10);

    if (!studentId || !title || !day) throw new ValidationError('studentId, title and awardedDate are required');
    if (title.length > MAX_TITLE) throw new ValidationError(`The title can be at most ${MAX_TITLE} characters`);
    if (description.length > MAX_DESCRIPTION) throw new ValidationError(`The description can be at most ${MAX_DESCRIPTION} characters`);
    if (category && !VALID_CATEGORIES.includes(category)) throw new ValidationError(`category must be one of ${VALID_CATEGORIES.join(', ')}`);
    // a day that exists (30 Feb used to roll over to March, and a bad date failed as a server error)
    if (!isRealDay(day)) throw new ValidationError('awardedDate must be a valid date');
    if (day > indiaToday()) throw new ValidationError('The award date cannot be in the future');

    const sectionIds = await getTaughtSectionIds(req.user.staffId);
    const student = await prisma.student.findFirst({
      where: { id: studentId, institutionId: req.institutionId, sectionId: { in: sectionIds } },
      select: { id: true, userId: true },
    });
    if (!student) throw new BusinessRuleError('You may only log achievements for students in your own assigned classes');

    const achievement = await prisma.studentAchievement.create({
      data: {
        institutionId: req.institutionId,
        studentId,
        title,
        description: description || null,
        category: category || 'OTHER',
        awardedDate: new Date(day),
      },
      select: SELECT,
    });

    // Tell the student — it appears in their portfolio. Best-effort, never blocks.
    if (student.userId) {
      Promise.resolve(
        pushNotification({
          userId: student.userId,
          institutionId: req.institutionId,
          title: 'Achievement added to your portfolio',
          message: title,
          type: 'ACHIEVEMENT',
          link: '/student/achievements',
        }),
      ).catch(() => {});
    }

    return sendSuccess(res, achievement, 'Certificate / achievement recorded successfully', 201);
  } catch (err) {
    next(err);
  }
};

module.exports = { getAchievements, createAchievement };
