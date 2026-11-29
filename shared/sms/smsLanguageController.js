/**
 * SMS language (English / Tamil / Hindi) — HTTP handlers.
 *   school  Institute Admin: the school's default (+ samples, how many families chose each) and one family's choice
 *   family  Student & Parent portal: the family's own choice (a parent's choice applies to all their children)
 */
const prisma = require('../database/client');
const { sendSuccess } = require('../utils/responseFormatter');
const { ValidationError, AuthorizationError } = require('../errors/customErrors');
const { smsParts } = require('../utils/notifications');
const L = require('./smsLanguage');

const wrap = (fn) => async (req, res, next) => { try { return await fn(req, res); } catch (err) { return next(err); } };

const options = () => L.LANGUAGES.map((code) => {
  const s = L.samples(code);
  return { code, label: L.LANGUAGE_LABEL[code], samples: s, partsPerSms: Math.max(...Object.values(s).map(smsParts)) };
});

const school = {
  get: wrap(async (req, res) => {
    const [smsLanguage, chosen] = await Promise.all([
      L.schoolLanguage(prisma, req.institutionId),
      prisma.student.groupBy({ by: ['smsLanguage'], where: { institutionId: req.institutionId, deletedAt: null, smsLanguage: { not: null } }, _count: { _all: true } }),
    ]);
    return sendSuccess(res, { smsLanguage, options: options(), familiesChose: Object.fromEntries(chosen.map((c) => [c.smsLanguage, c._count._all])) }, 'SMS language');
  }),
  set: wrap(async (req, res) => {
    const lang = String(req.body?.smsLanguage || '').toUpperCase();
    if (!L.LANGUAGES.includes(lang)) throw new ValidationError('Choose English, Tamil or Hindi');
    await prisma.institutionSettings.upsert({ where: { institutionId: req.institutionId }, update: { smsLanguage: lang }, create: { institutionId: req.institutionId, smsLanguage: lang } });
    return sendSuccess(res, { smsLanguage: lang }, `SMS to families will now go in ${L.LANGUAGE_LABEL[lang]} (unless a family chose another language)`);
  }),
  setStudent: wrap(async (req, res) => sendSuccess(res, await L.setStudentLanguage(prisma, req.institutionId, req.params.studentId, req.body?.smsLanguage ?? null), 'SMS language saved')),
};

/** The students this login decides for: a student → themself; a parent → all their children at this school. */
const familyStudentIds = async (req) => {
  if (req.user.role === 'STUDENT') return req.user.studentId ? [req.user.studentId] : [];
  if (req.user.role === 'PARENT') {
    const kids = await prisma.parentStudent.findMany({ where: { parent: { userId: req.user.id }, student: { institutionId: req.institutionId } }, select: { studentId: true } });
    return kids.map((k) => k.studentId);
  }
  throw new AuthorizationError('Only students and parents have a family SMS language');
};

const family = {
  get: wrap(async (req, res) => {
    const ids = await familyStudentIds(req);
    const own = ids.length ? await prisma.student.findFirst({ where: { id: req.user.studentId || ids[0] }, select: { smsLanguage: true } }) : null;
    const schoolDefault = await L.schoolLanguage(prisma, req.institutionId);
    return sendSuccess(res, { smsLanguage: own?.smsLanguage || null, schoolDefault, effective: own?.smsLanguage || schoolDefault, options: L.LANGUAGES.map((code) => ({ code, label: L.LANGUAGE_LABEL[code], sample: L.samples(code).ABSENT })) }, 'SMS language');
  }),
  set: wrap(async (req, res) => {
    const ids = await familyStudentIds(req);
    if (!ids.length) throw new ValidationError('No student is linked to this account');
    let last;
    for (const id of ids) {
      // eslint-disable-next-line no-await-in-loop
      last = await L.setStudentLanguage(prisma, req.institutionId, id, req.body?.smsLanguage ?? null);
    }
    return sendSuccess(res, { smsLanguage: last.smsLanguage, effective: last.effective, students: ids.length }, `School SMS will come in ${L.LANGUAGE_LABEL[last.effective]}`);
  }),
};

module.exports = { school, family };
