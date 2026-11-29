/**
 * "Show" endpoints for masked personal details (shared/security/sensitiveFields.js) — every call is written to
 * the audit log as SENSITIVE_VIEW. These are the only responses that carry the full values.
 */
const prisma = require('../database/client');
const { sendSuccess } = require('../utils/responseFormatter');
const { AuthorizationError } = require('../errors/customErrors');
const { revealStudent, revealOwnStaff } = require('./sensitiveFields');

const wrap = (fn) => async (req, res, next) => { try { return await fn(req, res); } catch (err) { return next(err); } };

/** Institute Admin: one student's Aadhaar, bank, religion / caste, health and parents' income. */
const studentProtected = wrap(async (req, res) => {
  const data = await revealStudent(prisma, { institutionId: req.institutionId, userId: req.user.id, studentId: req.params.studentId });
  res.locals.revealSensitive = true;
  return sendSuccess(res, data, 'Protected details (this view is recorded)');
});

/** Staff portal / app: your own bank account and PAN. */
const ownBank = wrap(async (req, res) => {
  if (!req.user.staffId) throw new AuthorizationError('Only staff accounts have bank details here');
  const data = await revealOwnStaff(prisma, { institutionId: req.institutionId, userId: req.user.id, staffId: req.user.staffId });
  res.locals.revealSensitive = true;
  return sendSuccess(res, data, 'Your bank details');
});

module.exports = { studentProtected, ownBank };
