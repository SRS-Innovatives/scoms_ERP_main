/**
 * Student — Grievance Controller
 */
const { prisma, sendSuccess, ValidationError } = require('../../../shared');

const MAX_SUBJECT = 150;
const MAX_DESCRIPTION = 2000;

const getMyGrievances = async (req, res, next) => {
  try {
    const grievances = await prisma.grievance.findMany({
      where: { studentId: req.user.studentId },
      select: { id: true, subject: true, description: true, status: true, resolution: true, createdAt: true, updatedAt: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return sendSuccess(res, grievances, 'Grievances retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const submitGrievance = async (req, res, next) => {
  try {
    const subject = typeof req.body.subject === 'string' ? req.body.subject.trim() : '';
    const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
    if (!subject || !description) throw new ValidationError('subject and description are required');
    if (subject.length > MAX_SUBJECT) throw new ValidationError(`The subject can be at most ${MAX_SUBJECT} characters`);
    if (description.length > MAX_DESCRIPTION) throw new ValidationError(`The description can be at most ${MAX_DESCRIPTION} characters`);

    const grievance = await prisma.grievance.create({
      data: { institutionId: req.institutionId, studentId: req.user.studentId, subject, description },
    });

    return sendSuccess(res, grievance, 'Confidential grievance logged to Student Cell', 201);
  } catch (err) {
    next(err);
  }
};

module.exports = { getMyGrievances, submitGrievance };
