/**
 * DPDP endpoints (shared/privacy/privacy.js, retention.js).
 *   family  Student & Parent portal / student app: the privacy notice and consent, "download my data", requests
 *   school  Institute Admin: correction / deletion requests, consent overview
 *   platform  Super Admin: data retention limits, preview / apply
 */
const prisma = require('../database/client');
const { sendSuccess } = require('../utils/responseFormatter');
const P = require('./privacy');
const R = require('./retention');

const wrap = (fn) => async (req, res, next) => { try { return await fn(req, res); } catch (err) { return next(err); } };
const who = (req) => ({ ...req.user, institutionId: req.institutionId || req.user.institutionId });

const family = {
  notice: wrap(async (req, res) => sendSuccess(res, await P.consentStatus(prisma, who(req)), 'Privacy notice')),
  accept: wrap(async (req, res) => {
    const c = await P.acceptConsent(prisma, who(req), req);
    return sendSuccess(res, { acceptedAt: c.acceptedAt, version: c.noticeVersion }, 'Thank you — your consent is recorded', 201);
  }),
  myData: wrap(async (req, res) => {
    const data = await P.myData(prisma, who(req), req.query.studentId || req.user.studentId);
    res.locals.revealSensitive = true; // the family's own data, in full
    res.setHeader('Content-Disposition', `attachment; filename="my-school-data-${new Date().toISOString().slice(0, 10)}.json"`);
    return sendSuccess(res, data, 'Your data');
  }),
  requests: wrap(async (req, res) => sendSuccess(res, await P.myRequests(prisma, who(req)), 'Your requests')),
  createRequest: wrap(async (req, res) => sendSuccess(res, await P.createRequest(prisma, who(req), { ...req.body, studentId: req.body?.studentId || req.user.studentId }), `Sent to the school — they will answer within ${P.RESPONSE_DAYS} days`, 201)),
};

const school = {
  requests: wrap(async (req, res) => sendSuccess(res, await P.listRequests(prisma, req.institutionId, { status: req.query.status }), 'Privacy requests')),
  answer: wrap(async (req, res) => sendSuccess(res, await P.answerRequest(prisma, req.institutionId, req.params.id, req.user.id, req.body || {}), 'Saved')),
  consentSummary: wrap(async (req, res) => {
    const { NOTICE_VERSION } = require('./notice');
    const [students, consented] = await Promise.all([
      prisma.student.count({ where: { institutionId: req.institutionId, deletedAt: null, status: 'ACTIVE' } }),
      prisma.privacyConsent.findMany({ where: { institutionId: req.institutionId, noticeVersion: NOTICE_VERSION }, select: { userId: true, forStudentIds: true } }),
    ]);
    const covered = new Set(consented.flatMap((c) => (Array.isArray(c.forStudentIds) ? c.forStudentIds : [])));
    return sendSuccess(res, { noticeVersion: NOTICE_VERSION, students, studentsWithParentConsent: covered.size, consents: consented.length }, 'Consent summary');
  }),
};

const platform = {
  retention: wrap(async (req, res) => {
    const settings = await R.settingsOf(prisma);
    const preview = await R.plan(prisma, settings);
    delete preview.cutoffs;
    return sendSuccess(res, { settings, preview }, 'Data retention');
  }),
  saveRetention: wrap(async (req, res) => sendSuccess(res, await R.saveSettings(prisma, req.body || {}, req.user.id), 'Saved')),
  runRetention: wrap(async (req, res) => {
    const r = await R.run(prisma, { apply: req.body?.apply === true, userId: req.user.id });
    return sendSuccess(res, r, r.applied ? 'Old data removed (recorded in the audit log)' : 'Preview only — nothing was deleted');
  }),
};

module.exports = { family, school, platform };
