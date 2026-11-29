/** Reports → Needs Attention: low attendance, overdue fees and low marks, live. */
const { sendSuccess } = require('../../../shared');
const { buildDigest, sendInstitutionDigest } = require('../../../shared/digest/weeklyDigest');

const getNeedsAttention = async (req, res, next) => {
  try {
    const { _all, ...digest } = await buildDigest(req.institutionId);
    return sendSuccess(res, digest, 'Students needing attention');
  } catch (err) { return next(err); }
};

// "Send the weekly message now" — same once-a-week guard as the automatic one
const sendNow = async (req, res, next) => {
  try {
    const result = await sendInstitutionDigest(req.institutionId);
    return sendSuccess(res, result, result.admins || result.teachers ? 'Digest sent' : 'Nothing to send — either nobody needs attention or this week\'s digest has already gone out');
  } catch (err) { return next(err); }
};

module.exports = { getNeedsAttention, sendNow };
