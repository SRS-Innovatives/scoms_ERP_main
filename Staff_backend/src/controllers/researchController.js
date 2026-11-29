/**
 * Staff Research & Publications Controller — a faculty member's own record of papers,
 * patents, conference talks and book chapters. University-specific in practice (gated
 * behind the 'research' module), but any institution that turns the module on can use it.
 */
const { prisma, sendSuccess, NotFoundError, ValidationError } = require('../../../shared');
const { isRealDay } = require('../../../shared/utils/calendarDay');

const PUBLICATION_TYPES = ['JOURNAL', 'CONFERENCE', 'PATENT', 'BOOK_CHAPTER'];
const LIMITS = { title: 300, journalName: 200, doiOrLink: 300, coAuthors: 300, description: 1000 };
const SELECT = {
  id: true, title: true, publicationType: true, journalName: true, publicationDate: true,
  doiOrLink: true, coAuthors: true, description: true,
};
// schemes that run code or open other apps — never stored in a field the app turns into a link
const UNSAFE_SCHEME = /^\s*(javascript|data|file|vbscript|intent|content|blob):/i;

/** A trimmed optional text field: undefined = not sent, null = cleared, else the text (bounded). */
const text = (value, field) => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw new ValidationError(`${field} must be text`);
  const v = value.trim();
  if (v.length > LIMITS[field]) throw new ValidationError(`${field} can be at most ${LIMITS[field]} characters`);
  return v || null;
};

/** The publication date as a real calendar day (a typo like 2026-02-30 used to roll over silently). */
const dateOf = (value) => {
  const day = String(value).slice(0, 10);
  if (!isRealDay(day)) throw new ValidationError('publicationDate must be a valid date');
  return new Date(day);
};

const clean = (body, { requireAll }) => {
  const title = text(body.title, 'title');
  if (requireAll && !title) throw new ValidationError('title and publicationDate are required');
  if (title === null) throw new ValidationError('title cannot be empty');
  if (requireAll && !body.publicationDate) throw new ValidationError('title and publicationDate are required');
  if (body.publicationType !== undefined && !PUBLICATION_TYPES.includes(body.publicationType)) {
    throw new ValidationError(`publicationType must be one of: ${PUBLICATION_TYPES.join(', ')}`);
  }
  const doiOrLink = text(body.doiOrLink, 'doiOrLink');
  if (doiOrLink && UNSAFE_SCHEME.test(doiOrLink)) throw new ValidationError('doiOrLink must be a web address (https://…), a DOI or a patent number');
  return {
    ...(title !== undefined && { title }),
    ...(body.publicationType !== undefined && { publicationType: body.publicationType }),
    ...(text(body.journalName, 'journalName') !== undefined && { journalName: text(body.journalName, 'journalName') }),
    ...(body.publicationDate !== undefined && { publicationDate: dateOf(body.publicationDate) }),
    ...(doiOrLink !== undefined && { doiOrLink }),
    ...(text(body.coAuthors, 'coAuthors') !== undefined && { coAuthors: text(body.coAuthors, 'coAuthors') }),
    ...(text(body.description, 'description') !== undefined && { description: text(body.description, 'description') }),
  };
};

/** This staff member's own publications, newest first. */
const getMyPublications = async (req, res, next) => {
  try {
    const publications = await prisma.researchPublication.findMany({
      where: { staffId: req.user.staffId },
      select: SELECT,
      orderBy: { publicationDate: 'desc' },
      take: 300,
    });
    return sendSuccess(res, publications, 'Publications retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const createPublication = async (req, res, next) => {
  try {
    const data = clean(req.body, { requireAll: true });
    const publication = await prisma.researchPublication.create({
      data: {
        institutionId: req.institutionId,
        staffId: req.user.staffId,
        publicationType: 'JOURNAL',
        ...data,
      },
      select: SELECT,
    });
    return sendSuccess(res, publication, 'Publication added successfully', 201);
  } catch (err) {
    next(err);
  }
};

const updatePublication = async (req, res, next) => {
  try {
    const { id } = req.params;
    const existing = await prisma.researchPublication.findFirst({ where: { id, staffId: req.user.staffId }, select: { id: true } });
    if (!existing) throw new NotFoundError('Publication not found or access denied');

    const publication = await prisma.researchPublication.update({
      where: { id },
      data: clean(req.body, { requireAll: false }),
      select: SELECT,
    });
    return sendSuccess(res, publication, 'Publication updated successfully');
  } catch (err) {
    next(err);
  }
};

const deletePublication = async (req, res, next) => {
  try {
    const { id } = req.params;
    const existing = await prisma.researchPublication.findFirst({ where: { id, staffId: req.user.staffId }, select: { id: true } });
    if (!existing) throw new NotFoundError('Publication not found or access denied');

    await prisma.researchPublication.delete({ where: { id } });
    return sendSuccess(res, null, 'Publication deleted successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getMyPublications,
  createPublication,
  updatePublication,
  deletePublication,
};
