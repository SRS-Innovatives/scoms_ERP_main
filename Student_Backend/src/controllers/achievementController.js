/**
 * Student — Achievements Portfolio Controller
 */
const { prisma, sendSuccess, ValidationError } = require('../../../shared');

const VALID_CATEGORIES = ['ACADEMIC', 'SPORTS', 'CULTURAL', 'TECHNICAL', 'OTHER'];
const MAX_TITLE = 150;
const MAX_DESCRIPTION = 500;

const { indiaToday, isRealDay } = require('../../../shared/utils/calendarDay');

const getMyAchievements = async (req, res, next) => {
  try {
    const achievements = await prisma.studentAchievement.findMany({
      where: { studentId: req.user.studentId },
      select: { id: true, title: true, description: true, category: true, awardedDate: true },
      orderBy: { awardedDate: 'desc' },
      take: 200,
    });
    return sendSuccess(res, achievements, 'Achievements retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const addAchievement = async (req, res, next) => {
  try {
    const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
    const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
    const { category } = req.body;
    const day = String(req.body.awardedDate || '').slice(0, 10);

    if (!title || !day) throw new ValidationError('title and awardedDate are required');
    if (title.length > MAX_TITLE) throw new ValidationError(`The title can be at most ${MAX_TITLE} characters`);
    if (description.length > MAX_DESCRIPTION) throw new ValidationError(`The description can be at most ${MAX_DESCRIPTION} characters`);
    if (category && !VALID_CATEGORIES.includes(category)) throw new ValidationError(`category must be one of ${VALID_CATEGORIES.join(', ')}`);
    // a day that exists (an invalid one used to reach the database and fail as a server error)
    if (!isRealDay(day)) throw new ValidationError('awardedDate must be a valid date');
    if (day > indiaToday()) throw new ValidationError('The award date cannot be in the future');

    const achievement = await prisma.studentAchievement.create({
      data: {
        institutionId: req.institutionId,
        studentId: req.user.studentId,
        title,
        description: description || null,
        category: category || 'OTHER',
        awardedDate: new Date(day),
      },
      select: { id: true, title: true, description: true, category: true, awardedDate: true },
    });

    return sendSuccess(res, achievement, 'Achievement added to your portfolio', 201);
  } catch (err) {
    next(err);
  }
};

module.exports = { getMyAchievements, addAchievement };
