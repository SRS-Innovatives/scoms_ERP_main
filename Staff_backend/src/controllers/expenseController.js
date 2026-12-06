/**
 * Staff Portal — Expense Logging Controller (Accountant role)
 *
 * Trimmed port of IntituteAdmin_Backend's expenseController — only the surface an
 * Accountant needs (EXPENSES_VIEW, EXPENSES_CREATE). Approving/rejecting/marking-paid
 * (EXPENSES_APPROVE) stays an Institute Admin responsibility and is left out here.
 */
const { prisma, sendSuccess, NotFoundError, ValidationError, BusinessRuleError, findList } = require('../../../shared');
const { indiaToday, isRealDay } = require('../../../shared/utils/calendarDay');
const workflow = require('../../../shared/workflow/engine');

const CATEGORIES = ['UTILITIES', 'MAINTENANCE', 'SUPPLIES', 'TRANSPORT', 'EVENTS', 'MARKETING', 'PROFESSIONAL_FEES', 'SALARY_ADVANCE', 'OTHER'];
const STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'PAID'];
const MAX_AMOUNT = 100_000_000; // ₹10 crore: far past any real entry, so a slipped zero is caught
const MAX_TITLE = 150;
const MAX_DESCRIPTION = 500;
const round2 = (n) => Math.round(n * 100) / 100;

const getExpenses = async (req, res, next) => {
  try {
    const { status, category } = req.query;
    // an unknown value used to reach the database and fail as a server error
    if (status && !STATUSES.includes(status)) throw new ValidationError(`status must be one of ${STATUSES.join(', ')}`);
    if (category && !CATEGORIES.includes(category)) throw new ValidationError(`category must be one of ${CATEGORIES.join(', ')}`);

    const { rows, meta: listMeta } = await findList(prisma.expense, {
      where: {
        institutionId: req.institutionId,
        ...(status && { status }),
        ...(category && { category }),
      },
      select: {
        id: true, category: true, title: true, description: true, amount: true, expenseDate: true, status: true,
        rejectionReason: true, requestedById: true, createdAt: true,
        vendor: { select: { name: true } },
      },
      orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
    }, req);
    // the app shows a Delete button only where the server would allow it: your own entry, still pending
    const expenses = rows.map(({ requestedById, ...e }) => ({ ...e, canDelete: e.status === 'PENDING' && requestedById === req.user.id }));
    // where a pending expense is in the school's approval chain (step, waiting for whom)
    return sendSuccess(res, await workflow.withChainInfo('EXPENSE', expenses, req.institutionId), 'Expenses retrieved successfully', 200, listMeta);
  } catch (err) {
    next(err);
  }
};

/** Count and total per status — one grouped query (it used to be four). */
const getExpenseSummary = async (req, res, next) => {
  try {
    const rows = await prisma.expense.groupBy({
      by: ['status'],
      where: { institutionId: req.institutionId },
      _sum: { amount: true },
      _count: true,
    });
    const of = (status) => {
      const r = rows.find((x) => x.status === status);
      return { count: r ? r._count : 0, amount: r?._sum.amount || 0 };
    };
    return sendSuccess(res, { pending: of('PENDING'), approved: of('APPROVED'), paid: of('PAID'), rejected: of('REJECTED') }, 'Expense summary retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const createExpense = async (req, res, next) => {
  try {
    const { category = 'OTHER', vendorId } = req.body;
    const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
    const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
    const day = String(req.body.expenseDate || '').slice(0, 10);
    if (!title || req.body.amount === undefined || req.body.amount === '' || !day) throw new ValidationError('title, amount and expenseDate are required');
    if (title.length > MAX_TITLE) throw new ValidationError(`The title can be at most ${MAX_TITLE} characters`);
    if (description.length > MAX_DESCRIPTION) throw new ValidationError(`The description can be at most ${MAX_DESCRIPTION} characters`);
    if (!CATEGORIES.includes(category)) throw new ValidationError(`category must be one of ${CATEGORIES.join(', ')}`);

    // "abc" and "" used to slip past `amount <= 0` (a comparison with NaN is false) and fail in the database
    const amount = round2(Number(req.body.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw new ValidationError('amount must be a number greater than 0');
    if (amount > MAX_AMOUNT) throw new ValidationError('That amount is too large — check for an extra zero');
    if (!isRealDay(day)) throw new ValidationError('expenseDate must be a valid date');
    if (day > indiaToday()) throw new ValidationError('An expense cannot be dated in the future');

    if (vendorId) {
      const vendor = await prisma.vendor.findFirst({ where: { id: vendorId, institutionId: req.institutionId }, select: { id: true } });
      if (!vendor) throw new NotFoundError('Vendor not found or access denied');
    }

    const expense = await prisma.expense.create({
      data: {
        institutionId: req.institutionId,
        category,
        title,
        description: description || null,
        amount,
        expenseDate: new Date(day),
        vendorId: vendorId || null,
        requestedById: req.user.id,
      },
      select: { id: true, category: true, title: true, description: true, amount: true, expenseDate: true, status: true },
    });
    // the school's Expense approval chain, if it has an active one (shared/workflow/engine.js)
    const chain = await workflow.startIfConfigured({ type: 'EXPENSE', entityId: expense.id, institutionId: req.institutionId, startedById: req.user.id, amount: expense.amount });
    return sendSuccess(res, { ...expense, canDelete: true }, chain ? 'Expense logged — it now goes through the approval chain' : 'Expense logged successfully', 201);
  } catch (err) {
    next(err);
  }
};

const deleteExpense = async (req, res, next) => {
  try {
    const { id } = req.params;
    const existing = await prisma.expense.findFirst({ where: { id, institutionId: req.institutionId }, select: { id: true, status: true, requestedById: true } });
    if (!existing) throw new NotFoundError('Expense not found');
    // your own entry only — a colleague's (or the admin's) pending entry is theirs to withdraw
    if (existing.requestedById !== req.user.id) throw new BusinessRuleError('You can only delete an expense you logged yourself');
    if (existing.status !== 'PENDING') throw new BusinessRuleError('Only a PENDING expense can be deleted — a decided expense is a financial record, not something to erase');

    // the status check is repeated in the delete itself, so an expense approved a moment ago is not erased
    const gone = await prisma.expense.deleteMany({ where: { id, status: 'PENDING', requestedById: req.user.id } });
    if (gone.count === 0) throw new BusinessRuleError('This expense was just decided, so it can no longer be deleted');
    await workflow.cancelRunning('EXPENSE', id, req.institutionId);
    return sendSuccess(res, null, 'Expense deleted');
  } catch (err) {
    next(err);
  }
};

module.exports = { getExpenses, getExpenseSummary, createExpense, deleteExpense, CATEGORIES };
