/** Admissions → Pipeline: board, moves, follow-ups, tests / interviews, seats, stage messages, reports. */
const { prisma, sendSuccess } = require('../../../shared');
const pipeline = require('../services/admissionPipeline');

const wrap = (fn) => async (req, res, next) => { try { return await fn(req, res); } catch (err) { return next(err); } };
const filters = (q) => ({
  academicYear: q.academicYear ? String(q.academicYear) : undefined,
  className: q.className ? String(q.className) : undefined,
  search: q.search ? String(q.search).trim().slice(0, 80) : undefined,
  counsellorId: q.counsellorId ? String(q.counsellorId) : undefined,
});
// enquiries are a Front Office feature — without that module the board starts at "Applied"
const enquiriesOn = async (institutionId) => {
  const { getInstitutionEnabledModules } = require('../../../shared/appModules/resolveAppModules');
  return (await getInstitutionEnabledModules(institutionId)).includes('front_office');
};
const code = async (institutionId) => (await prisma.institution.findUnique({ where: { id: institutionId }, select: { code: true } }))?.code;

const getBoard = wrap(async (req, res) => sendSuccess(res, await pipeline.getBoard(prisma, req.institutionId, filters(req.query), { includeEnquiries: await enquiriesOn(req.institutionId) }), 'Admission pipeline'));

const move = wrap(async (req, res) => {
  const r = await pipeline.moveCard(prisma, req.institutionId, { ...req.body, userId: req.user.id, code: await code(req.institutionId) });
  return sendSuccess(res, r, r.converted ? `Converted to application ${r.applicationNumber}` : 'Moved');
});

const update = wrap(async (req, res) => sendSuccess(res, await pipeline.updateCard(prisma, req.institutionId, { ...req.body, userId: req.user.id }), 'Saved'));

const convert = wrap(async (req, res) => {
  const r = await pipeline.convertEnquiry(prisma, req.institutionId, req.params.id, { userId: req.user.id, code: await code(req.institutionId) });
  return sendSuccess(res, r.application, r.already ? `Already converted — ${r.application.applicationNumber}` : `Application ${r.application.applicationNumber} created from the enquiry`, r.already ? 200 : 201);
});

/** GET /admissions/enquiries/:id/duplicates — applications with the same parent phone and student first name. */
const duplicates = wrap(async (req, res) => sendSuccess(res, await pipeline.enquiryDuplicates(prisma, req.institutionId, req.params.id), 'Possible duplicates'));

const followUps = wrap(async (req, res) => sendSuccess(res, await pipeline.followUps(prisma, req.institutionId, { counsellorId: req.query.counsellorId || undefined }), 'Follow-ups'));

const scheduleTest = wrap(async (req, res) => {
  const r = await pipeline.scheduleTest(prisma, req.institutionId, { ...req.body, userId: req.user.id });
  return sendSuccess(res, r, `${r.scheduled} scheduled${r.sms ? ` · ${r.sms} SMS` : ''}${r.email ? ` · ${r.email} email` : ''}${r.skipped ? ` · ${r.skipped} skipped (closed)` : ''}`);
});

const testResult = wrap(async (req, res) => sendSuccess(res, await pipeline.setTestResult(prisma, req.institutionId, { ...req.body, id: req.params.id, userId: req.user.id }), 'Result saved'));

const getSeats = wrap(async (req, res) => sendSuccess(res, await pipeline.seatStatus(prisma, req.institutionId, req.query.academicYear || undefined), 'Seats'));
const saveSeats = wrap(async (req, res) => {
  await pipeline.setSeats(prisma, req.institutionId, req.body?.seats);
  return sendSuccess(res, await pipeline.seatStatus(prisma, req.institutionId), 'Seats saved');
});

const message = wrap(async (req, res) => {
  const r = await pipeline.messageStage(prisma, req.institutionId, { ...req.body, userId: req.user.id });
  return sendSuccess(res, r, `${r.sent} of ${r.recipients} sent${r.skipped ? ` · ${r.skipped} without a number / duplicate` : ''}`);
});

const report = wrap(async (req, res) => sendSuccess(res, await pipeline.report(prisma, req.institutionId, { academicYear: req.query.academicYear, from: req.query.from, to: req.query.to }), 'Admission report'));

const history = wrap(async (req, res) => sendSuccess(res, await pipeline.history(prisma, req.institutionId, { kind: req.params.kind === 'enquiry' ? 'ENQUIRY' : 'APPLICATION', id: req.params.id }), 'History'));

// counsellors to choose from: active staff of this institution
const counsellors = wrap(async (req, res) => {
  const rows = await prisma.staff.findMany({ where: { institutionId: req.institutionId, status: 'ACTIVE' }, select: { id: true, firstName: true, lastName: true, designation: true }, orderBy: { firstName: 'asc' }, take: 500 });
  return sendSuccess(res, rows.map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`.trim(), designation: s.designation })), 'Counsellors');
});

module.exports = { getBoard, move, update, convert, duplicates, followUps, scheduleTest, testResult, getSeats, saveSeats, message, report, history, counsellors };
