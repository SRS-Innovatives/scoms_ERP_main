/**
 * Institute Admin Library Controller
 *
 * Book (catalog, totalCopies/availableCopies) -> BookIssue (circulation: issue/return,
 * overdue fine at ₹5/day computed on return). Fine collection is tracked via
 * BookIssue.finePaid rather than a separate ledger since it's a single flat charge per issue.
 */
const {
  prisma,
  sendSuccess,
  NotFoundError,
  ValidationError,
  BusinessRuleError, findList } = require('../../../shared');
const { assertNoFeeHold } = require('../../../shared/fees/feePolicy');

const FINE_PER_DAY = 5;
const LENDING_DAYS = 14;

// ============================================================
// Book Catalog
// ============================================================
const getBooks = async (req, res, next) => {
  try {
    const books = await prisma.book.findMany({
      where: { institutionId: req.institutionId },
      orderBy: { title: 'asc' },
    });
    return sendSuccess(res, books, 'Books retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const createBook = async (req, res, next) => {
  try {
    const { title, author, isbn, category, totalCopies } = req.body;
    if (!title || !author) throw new ValidationError('title and author are required');

    const copies = Number(totalCopies) || 1;
    const book = await prisma.book.create({
      data: {
        institutionId: req.institutionId,
        title,
        author,
        isbn: isbn || null,
        category: category || null,
        totalCopies: copies,
        availableCopies: copies,
      },
    });
    return sendSuccess(res, book, 'Book added to catalog successfully', 201);
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Circulation — Issue / Return
// ============================================================
const issueBook = async (req, res, next) => {
  try {
    const { bookId, studentId } = req.body;
    if (!bookId || !studentId) throw new ValidationError('bookId and studentId are required');

    const book = await prisma.book.findFirst({ where: { id: bookId, institutionId: req.institutionId } });
    if (!book) throw new NotFoundError('Book not found or access denied');
    if (book.availableCopies <= 0) throw new BusinessRuleError('No copies available for this book right now');

    const student = await prisma.student.findFirst({ where: { id: studentId, institutionId: req.institutionId } });
    if (!student) throw new NotFoundError('Student not found or access denied');
    // the Fee Policy may stop library issues while fees are overdue
    await assertNoFeeHold(prisma, { institutionId: req.institutionId, studentId: student.id, type: 'LIBRARY' });

    const alreadyHeld = await prisma.bookIssue.findFirst({ where: { bookId, studentId, status: 'ISSUED' } });
    if (alreadyHeld) throw new BusinessRuleError('This student already has this book issued');

    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + LENDING_DAYS);

    const [issue] = await prisma.$transaction([
      prisma.bookIssue.create({ data: { bookId, studentId, dueDate } }),
      prisma.book.update({ where: { id: bookId }, data: { availableCopies: { decrement: 1 } } }),
    ]);

    return sendSuccess(res, issue, `Book issued successfully. Due date: ${dueDate.toDateString()}`, 201);
  } catch (err) {
    next(err);
  }
};

const getActiveIssues = async (req, res, next) => {
  try {
    const { rows: issues, meta: listMeta } = await findList(prisma.bookIssue, {
      where: { status: 'ISSUED', book: { institutionId: req.institutionId } },
      include: {
        book: { select: { title: true, author: true } },
        student: { select: { firstName: true, lastName: true, rollNumber: true } },
      },
      orderBy: { dueDate: 'asc' },
    }, req, { max: 10000 });
    return sendSuccess(res, issues, 'Active issues retrieved successfully', 200, listMeta);
  } catch (err) {
    next(err);
  }
};

const returnBook = async (req, res, next) => {
  try {
    const { issueId } = req.body;
    if (!issueId) throw new ValidationError('issueId is required');

    const issue = await prisma.bookIssue.findFirst({
      where: { id: issueId, status: 'ISSUED', book: { institutionId: req.institutionId } },
      include: { book: true },
    });
    if (!issue) throw new NotFoundError('Active book issue not found or access denied');

    const now = new Date();
    const overdueDays = Math.max(0, Math.ceil((now - issue.dueDate) / (1000 * 60 * 60 * 24)));
    const fineAmount = overdueDays * FINE_PER_DAY;

    const [updated] = await prisma.$transaction([
      prisma.bookIssue.update({
        where: { id: issueId },
        data: { status: 'RETURNED', returnedAt: now, fineAmount },
      }),
      prisma.book.update({ where: { id: issue.bookId }, data: { availableCopies: { increment: 1 } } }),
    ]);

    return sendSuccess(
      res,
      updated,
      fineAmount > 0 ? `Book returned. ${overdueDays} day(s) overdue — ₹${fineAmount} fine due.` : 'Book returned. No overdue fine.'
    );
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Fines
// ============================================================
const getFines = async (req, res, next) => {
  try {
    const { rows: fines, meta: listMeta } = await findList(prisma.bookIssue, {
      where: { status: 'RETURNED', fineAmount: { gt: 0 }, book: { institutionId: req.institutionId } },
      include: {
        book: { select: { title: true } },
        student: { select: { firstName: true, lastName: true, rollNumber: true } },
      },
      orderBy: { returnedAt: 'desc' },
    }, req);
    return sendSuccess(res, fines, 'Library fines retrieved successfully', 200, listMeta);
  } catch (err) {
    next(err);
  }
};

const collectFine = async (req, res, next) => {
  try {
    const { id } = req.params;
    const issue = await prisma.bookIssue.findFirst({ where: { id, book: { institutionId: req.institutionId } } });
    if (!issue) throw new NotFoundError('Book issue not found');

    const updated = await prisma.bookIssue.update({ where: { id }, data: { finePaid: true } });
    return sendSuccess(res, updated, 'Fine collected successfully');
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Reports
// ============================================================
const getLibraryReports = async (req, res, next) => {
  try {
    const [books, activeIssues, overdueCount] = await Promise.all([
      prisma.book.findMany({ where: { institutionId: req.institutionId }, orderBy: { title: 'asc' } }),
      prisma.bookIssue.count({ where: { status: 'ISSUED', book: { institutionId: req.institutionId } } }),
      prisma.bookIssue.count({ where: { status: 'ISSUED', dueDate: { lt: new Date() }, book: { institutionId: req.institutionId } } }),
    ]);

    const totalCopies = books.reduce((sum, b) => sum + b.totalCopies, 0);
    const availableCopies = books.reduce((sum, b) => sum + b.availableCopies, 0);

    return sendSuccess(res, {
      books,
      totalTitles: books.length,
      totalCopies,
      availableCopies,
      issuedCopies: totalCopies - availableCopies,
      activeIssues,
      overdueCount,
    }, 'Library report generated successfully');
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Library Membership (formal card registration — entirely optional; issueBook above
// never checks for a membership record, so an institution that skips this keeps
// working exactly as it always has)
// ============================================================
// The membership number is the student's admission number — see shared/library/membership.js
const membership = require('../../../shared/library/membership');

const getMembers = async (req, res, next) => {
  try {
    const { sectionId, status, search } = req.query;
    return sendSuccess(res, await membership.listMembers(prisma, req.institutionId, { sectionId, status, search }), 'Library members');
  } catch (err) {
    next(err);
  }
};

const registerMember = async (req, res, next) => {
  try {
    // extra answers from Library Form Builder (only SuperAdmin-approved fields are shown by the form)
    const { studentId, customFields } = req.body || {};
    const member = await membership.registerOne(prisma, req.institutionId, { studentId, customFields });
    return sendSuccess(res, member, `${member.name} is now a library member (${member.membershipNumber})`, 201);
  } catch (err) {
    next(err);
  }
};

/** Every active student of a class who is not a member yet. */
const registerClassMembers = async (req, res, next) => {
  try {
    const r = await membership.registerClass(prisma, req.institutionId, { sectionId: req.body?.sectionId });
    const msg = r.added ? `${r.added} student${r.added === 1 ? '' : 's'} added to the library${r.alreadyMembers ? ` (${r.alreadyMembers} already members)` : ''}`
      : r.students ? 'Every student in this class is already a member' : 'This class has no active students';
    return sendSuccess(res, r, msg, r.added ? 201 : 200);
  } catch (err) {
    next(err);
  }
};

const updateMemberStatus = async (req, res, next) => {
  try {
    const updated = await membership.setStatus(prisma, req.institutionId, req.params.id, req.body?.status);
    return sendSuccess(res, updated, `Membership status updated to ${updated.status}`);
  } catch (err) {
    next(err);
  }
};

/** Printed library cards: active members of a class (or one student). */
const getCards = async (req, res, next) => {
  try {
    const { sectionId, studentId } = req.query;
    return sendSuccess(res, await membership.cardData(prisma, req.institutionId, { sectionId, studentId }), 'Library cards');
  } catch (err) {
    next(err);
  }
};

/** Issue Book: the number typed or scanned from a library card → the student. */
const lookupCard = async (req, res, next) => {
  try {
    const found = await membership.lookup(prisma, req.institutionId, req.query.code);
    if (!found) throw new NotFoundError('No student has that number');
    return sendSuccess(res, found, 'Student found');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  registerClassMembers,
  getCards,
  lookupCard,
  getBooks,
  createBook,
  issueBook,
  getActiveIssues,
  returnBook,
  getFines,
  collectFine,
  getLibraryReports,
  getMembers,
  registerMember,
  updateMemberStatus,
};
