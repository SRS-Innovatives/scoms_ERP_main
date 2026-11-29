/**
 * Staff — Clubs & Societies Controller (read-only view of the institution's clubs)
 */
const { prisma, sendSuccess } = require('../../../shared');

const getClubs = async (req, res, next) => {
  try {
    const clubs = await prisma.club.findMany({
      where: { institutionId: req.institutionId },
      select: { id: true, name: true, description: true, inchargeName: true, _count: { select: { members: true } } },
      orderBy: { name: 'asc' },
      take: 200,
    });
    return sendSuccess(res, clubs, 'Clubs retrieved successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = { getClubs };
