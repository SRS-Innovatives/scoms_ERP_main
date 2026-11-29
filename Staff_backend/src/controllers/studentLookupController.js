/**
 * Staff — "find one of my students" (a picker for forms: log an achievement, issue lab equipment…).
 *
 * Only students of the sections this staff member teaches, the same scope every student-facing action
 * of theirs is held to. Lean on purpose: just what a picker shows, at most 30 rows, so typing in the
 * search box is one small query, not a download of the class list.
 */
const { prisma, sendSuccess } = require('../../../shared');
const { getTaughtSectionIds } = require('../../../shared/academic/taughtSections');

const LIMIT = 30;

const searchMyStudents = async (req, res, next) => {
  try {
    const sectionIds = await getTaughtSectionIds(req.user.staffId);
    if (sectionIds.length === 0) return sendSuccess(res, [], 'No assigned classes yet');

    const term = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 60) : '';
    const students = await prisma.student.findMany({
      where: {
        institutionId: req.institutionId,
        sectionId: { in: sectionIds },
        ...(term && {
          OR: [
            { firstName: { contains: term, mode: 'insensitive' } },
            { lastName: { contains: term, mode: 'insensitive' } },
            { rollNumber: { contains: term, mode: 'insensitive' } },
            { admissionNumber: { contains: term, mode: 'insensitive' } },
          ],
        }),
      },
      select: { id: true, firstName: true, lastName: true, rollNumber: true, section: { select: { name: true } } },
      orderBy: [{ firstName: 'asc' }, { rollNumber: 'asc' }],
      take: LIMIT,
    });
    return sendSuccess(res, students, 'Students retrieved');
  } catch (err) {
    next(err);
  }
};

module.exports = { searchMyStudents, LIMIT };
