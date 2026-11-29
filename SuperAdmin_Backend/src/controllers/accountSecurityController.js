/** Super Admin → login OTP per portal, and "Send a new password by SMS" for any user. */
const { prisma, sendSuccess, ValidationError } = require('../../../shared');
const loginOtp = require('../../../shared/auth/loginOtp');
const { issueTempPassword } = require('../../../shared/auth/tempPassword');

const getLoginOtp = async (req, res, next) => {
  try { return sendSuccess(res, await loginOtp.getSettings(prisma), 'Login OTP settings'); } catch (err) { return next(err); }
};

const saveLoginOtp = async (req, res, next) => {
  try {
    const before = await loginOtp.getSettings(prisma);
    const after = await loginOtp.saveSettings(prisma, req.body || {}, req.user.id);
    await prisma.auditLog.create({ data: { userId: req.user.id, action: 'LOGIN_OTP_SETTINGS', module: 'SECURITY', entity: 'PlatformSetting', entityId: 'global', oldValues: before, newValues: after, ipAddress: req.ip || '' } }).catch(() => {});
    return sendSuccess(res, after, 'Login OTP settings saved');
  } catch (err) { return next(err); }
};

const sendTempPassword = async (req, res, next) => {
  try {
    if (req.params.userId === req.user.id) throw new ValidationError('Change your own password from your profile instead');
    const r = await issueTempPassword(prisma, { userId: req.params.userId, byUserId: req.user.id });
    return sendSuccess(res, r, r.delivered ? `A new temporary password was sent to ${r.sentTo.join(' and ')}` : 'No mobile or email on file — give this temporary password to the person yourself');
  } catch (err) { return next(err); }
};

module.exports = { getLoginOtp, saveLoginOtp, sendTempPassword };
