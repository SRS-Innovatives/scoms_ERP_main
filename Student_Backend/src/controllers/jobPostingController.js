/**
 * Student — Internships & Placements Controller
 */
const { prisma, sendSuccess, NotFoundError, ValidationError, BusinessRuleError } = require('../../../shared');

const TYPES = ['INTERNSHIP', 'PLACEMENT'];

const { indiaToday } = require('../../../shared/utils/calendarDay');
/** The last day a posting accepts applications — through the end of that calendar day. */
const deadlinePassed = (deadline) => Boolean(deadline) && indiaToday() > new Date(deadline).toISOString().slice(0, 10);

const getPostings = async (req, res, next) => {
  try {
    const type = TYPES.includes(req.query.type) ? req.query.type : null;
    const postings = await prisma.jobPosting.findMany({
      where: { institutionId: req.institutionId, status: 'OPEN', ...(type && { type }) },
      select: {
        id: true, title: true, company: true, type: true, location: true, compensation: true,
        description: true, eligibility: true, applicationDeadline: true, createdAt: true,
        applications: { where: { studentId: req.user.studentId }, select: { id: true, status: true, appliedAt: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const withStatus = postings.map((p) => ({
      ...p,
      myApplication: p.applications[0] || null,
      deadlinePassed: deadlinePassed(p.applicationDeadline),
      applications: undefined,
    }));
    return sendSuccess(res, withStatus, 'Job postings retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const applyToPosting = async (req, res, next) => {
  try {
    const { jobPostingId } = req.body;
    if (!jobPostingId) throw new ValidationError('jobPostingId is required');

    const posting = await prisma.jobPosting.findFirst({ where: { id: jobPostingId, institutionId: req.institutionId, status: 'OPEN' } });
    if (!posting) throw new NotFoundError('Job posting not found or no longer open');

    const existing = await prisma.jobApplication.findUnique({
      where: { jobPostingId_studentId: { jobPostingId, studentId: req.user.studentId } },
    });
    if (existing) return sendSuccess(res, existing, 'Already applied to this posting');

    // applications close at the end of the deadline day, even if nobody has closed the posting yet
    if (deadlinePassed(posting.applicationDeadline)) throw new BusinessRuleError('The deadline for this posting has passed');

    let application;
    try {
      application = await prisma.jobApplication.create({ data: { jobPostingId, studentId: req.user.studentId } });
    } catch (err) {
      // a double tap: the other request already saved it — same answer as "already applied"
      if (err?.code === 'P2002') {
        const saved = await prisma.jobApplication.findUnique({
          where: { jobPostingId_studentId: { jobPostingId, studentId: req.user.studentId } },
        });
        return sendSuccess(res, saved, 'Already applied to this posting');
      }
      throw err;
    }

    return sendSuccess(res, application, `Application submitted for ${posting.title} at ${posting.company}`, 201);
  } catch (err) {
    next(err);
  }
};

const getMyApplications = async (req, res, next) => {
  try {
    const applications = await prisma.jobApplication.findMany({
      where: { studentId: req.user.studentId },
      select: {
        id: true, status: true, appliedAt: true,
        jobPosting: { select: { title: true, company: true, type: true } },
      },
      orderBy: { appliedAt: 'desc' },
      take: 100,
    });
    return sendSuccess(res, applications, 'Applications retrieved successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = { getPostings, applyToPosting, getMyApplications };
