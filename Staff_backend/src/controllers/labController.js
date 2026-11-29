/**
 * Staff — Lab Equipment & Asset Register
 *
 * Reuses the institution-wide Asset ledger (already real, built for Institute Admin's
 * Inventory module), scoped to lab-related categories so a teacher sees only their own
 * lab's equipment, not furniture/IT assets across the whole campus.
 *
 * Stock is real: what can be issued is the quantity minus what is still out with students. (It used
 * to be possible to issue any number of units, and any asset of the school, lab gear or not.)
 */
const { prisma, sendSuccess, ValidationError, BusinessRuleError, findList } = require('../../../shared');
const { getTaughtSectionIds } = require('../../../shared/academic/taughtSections');
const { isRealDay } = require('../../../shared/utils/calendarDay');

const LAB_CATEGORY = 'Lab Instrument';
const CONDITIONS = ['GOOD', 'NEEDS_REPAIR', 'DAMAGED', 'DISPOSED'];
const NOT_ISSUABLE = ['DAMAGED', 'DISPOSED'];
const MAX_UNITS = 10000;
const LIMIT = { assetTag: 60, name: 150, location: 150, remarks: 200 };
const ASSET_SELECT = { id: true, assetTag: true, name: true, category: true, location: true, quantity: true, condition: true, calibrationDueDate: true, createdAt: true };

const requiredText = (value, field) => {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v) throw new ValidationError(`${field} is required`);
  if (v.length > LIMIT[field]) throw new ValidationError(`${field} can be at most ${LIMIT[field]} characters`);
  return v;
};
const optionalText = (value, field) => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new ValidationError(`${field} must be text`);
  const v = value.trim();
  if (v.length > LIMIT[field]) throw new ValidationError(`${field} can be at most ${LIMIT[field]} characters`);
  return v || null;
};
const wholeUnits = (value, field) => {
  const n = value === undefined || value === '' ? 1 : Number(value);
  if (!Number.isInteger(n) || n < 1 || n > MAX_UNITS) throw new ValidationError(`${field} must be a whole number from 1 to ${MAX_UNITS}`);
  return n;
};

/** Units of each asset still out with students: assetId → number. One grouped query for the whole list. */
const outstandingFor = async (assetIds, db = prisma) => {
  if (assetIds.length === 0) return new Map();
  const rows = await db.equipmentIssue.groupBy({ by: ['assetId'], where: { assetId: { in: assetIds }, returnedAt: null }, _sum: { quantity: true } });
  return new Map(rows.map((r) => [r.assetId, r._sum.quantity || 0]));
};

/** Lab equipment with how many units are out and how many are free. ?page= pages it; ?q= searches name or tag. */
const getLabAssets = async (req, res, next) => {
  try {
    const term = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
    const { rows: assets, meta } = await findList(prisma.asset, {
      where: {
        institutionId: req.institutionId,
        category: LAB_CATEGORY,
        ...(term && { OR: [{ name: { contains: term, mode: 'insensitive' } }, { assetTag: { contains: term, mode: 'insensitive' } }] }),
      },
      select: ASSET_SELECT,
      orderBy: { createdAt: 'desc' },
    }, req);
    const out = await outstandingFor(assets.map((a) => a.id));
    const withStock = assets.map((a) => ({ ...a, issuedQuantity: out.get(a.id) || 0, availableQuantity: Math.max(0, a.quantity - (out.get(a.id) || 0)) }));
    return sendSuccess(res, withStock, 'Lab assets retrieved successfully', 200, meta);
  } catch (err) {
    next(err);
  }
};

const createLabAsset = async (req, res, next) => {
  try {
    const assetTag = requiredText(req.body.assetTag, 'assetTag');
    const name = requiredText(req.body.name, 'name');
    const location = optionalText(req.body.location, 'location');
    const quantity = wholeUnits(req.body.quantity, 'quantity');
    const condition = req.body.condition || 'GOOD';
    if (!CONDITIONS.includes(condition)) throw new ValidationError(`condition must be one of ${CONDITIONS.join(', ')}`);
    let calibrationDueDate = null;
    if (req.body.calibrationDueDate) {
      const day = String(req.body.calibrationDueDate).slice(0, 10);
      if (!isRealDay(day)) throw new ValidationError('calibrationDueDate must be a valid date');
      calibrationDueDate = new Date(day);
    }

    let asset;
    try {
      asset = await prisma.asset.create({
        data: { institutionId: req.institutionId, assetTag, name, category: LAB_CATEGORY, location, quantity, condition, calibrationDueDate },
        select: ASSET_SELECT,
      });
    } catch (err) {
      if (err?.code === 'P2002') throw new BusinessRuleError(`An item with the tag “${assetTag}” is already in the register`);
      throw err;
    }

    return sendSuccess(res, { ...asset, issuedQuantity: 0, availableQuantity: asset.quantity }, 'Lab equipment added to register', 201);
  } catch (err) {
    next(err);
  }
};

/**
 * Equipment issued by this staff member to students of their own sections. `?status=out` (not yet returned)
 * or `returned`; without it, everything (as before). Bounded to the latest 300.
 */
const getIssuedEquipment = async (req, res, next) => {
  try {
    const { status } = req.query;
    if (status && !['out', 'returned'].includes(status)) throw new ValidationError('status must be out or returned');
    const sectionIds = await getTaughtSectionIds(req.user.staffId);
    if (sectionIds.length === 0) return sendSuccess(res, [], 'Equipment issue log retrieved successfully');

    const issues = await prisma.equipmentIssue.findMany({
      where: {
        staffId: req.user.staffId,
        // only students still in a class this staff member teaches — filtered in the query, not afterwards
        student: { sectionId: { in: sectionIds } },
        ...(status === 'out' && { returnedAt: null }),
        ...(status === 'returned' && { returnedAt: { not: null } }),
      },
      select: {
        id: true, quantity: true, issuedAt: true, returnedAt: true, remarks: true,
        asset: { select: { name: true, assetTag: true } },
        student: { select: { firstName: true, lastName: true, rollNumber: true, section: { select: { name: true } } } },
      },
      orderBy: { issuedAt: 'desc' },
      take: 300,
    });
    return sendSuccess(res, issues, 'Equipment issue log retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/** Issues lab equipment to a student in the staff member's own section — never more than is in stock. */
const issueEquipment = async (req, res, next) => {
  try {
    const { assetId, studentId } = req.body;
    if (!assetId || !studentId) throw new ValidationError('assetId and studentId are required');
    const quantity = wholeUnits(req.body.quantity, 'quantity');
    const remarks = optionalText(req.body.remarks, 'remarks');

    const sectionIds = await getTaughtSectionIds(req.user.staffId);
    const student = await prisma.student.findFirst({
      where: { id: studentId, institutionId: req.institutionId, sectionId: { in: sectionIds } },
      select: { id: true },
    });
    if (!student) throw new ValidationError('You may only issue equipment to students in your own assigned classes');

    const issue = await prisma.$transaction(async (tx) => {
      // lab gear only (the whole school's assets used to be issuable), and only what can be handed out
      const asset = await tx.asset.findFirst({
        where: { id: assetId, institutionId: req.institutionId, category: LAB_CATEGORY },
        select: { id: true, name: true, quantity: true, condition: true },
      });
      if (!asset) throw new ValidationError('Equipment not found');
      if (NOT_ISSUABLE.includes(asset.condition)) throw new BusinessRuleError(`${asset.name} is ${asset.condition.toLowerCase()} and cannot be issued`);

      const out = (await outstandingFor([asset.id], tx)).get(asset.id) || 0;
      const available = asset.quantity - out;
      if (quantity > available) {
        throw new BusinessRuleError(available <= 0 ? `All ${asset.quantity} unit(s) of ${asset.name} are already issued` : `Only ${available} of ${asset.name} ${available === 1 ? 'is' : 'are'} available`);
      }
      return tx.equipmentIssue.create({
        data: { assetId, studentId, staffId: req.user.staffId, quantity, remarks },
        select: { id: true, quantity: true, issuedAt: true, returnedAt: true, remarks: true },
      });
    });

    return sendSuccess(res, issue, 'Equipment issued successfully', 201);
  } catch (err) {
    next(err);
  }
};

/** Marks a previously issued item as returned — once; a second tap leaves the original return time alone. */
const returnEquipment = async (req, res, next) => {
  try {
    const { issueId } = req.params;
    const issue = await prisma.equipmentIssue.findFirst({ where: { id: issueId, staffId: req.user.staffId }, select: { id: true, returnedAt: true } });
    if (!issue) throw new ValidationError('Issue record not found or access denied');
    if (issue.returnedAt) return sendSuccess(res, { id: issue.id, returnedAt: issue.returnedAt }, 'Equipment was already returned');

    await prisma.equipmentIssue.updateMany({ where: { id: issueId, staffId: req.user.staffId, returnedAt: null }, data: { returnedAt: new Date() } });
    const updated = await prisma.equipmentIssue.findFirst({ where: { id: issueId }, select: { id: true, returnedAt: true } });
    return sendSuccess(res, updated, 'Equipment marked as returned');
  } catch (err) {
    next(err);
  }
};

module.exports = { getLabAssets, createLabAsset, getIssuedEquipment, issueEquipment, returnEquipment, CONDITIONS };
