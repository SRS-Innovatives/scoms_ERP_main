/**
 * Real forgot-password OTP flow, shared by all 4 portals' login pages — the same
 * find-user-by-identifier lookup used by handleUnifiedLogin, then a 6-digit OTP emailed
 * via the existing (simulated-in-dev) notification pipeline.
 */
const { randomInt, createHash } = require('crypto');
const prisma = require('../database/client');
const { hashPassword } = require('./password');
const { sendSuccess } = require('../utils/responseFormatter');
const { AuthenticationError, ValidationError } = require('../errors/customErrors');
// looked up when sending (not captured at load) so the sender can be swapped in tests
const notifications = require('../utils/notifications');

const OTP_EXPIRY_MINUTES = 10;
const GENERIC_MESSAGE = 'If an account matches, a verification code has been sent to its registered mobile number and / or email.';
const MAX_ATTEMPTS = 5;
// codes are stored hashed (older rows: the plain code — still accepted until they expire)
const hashOtp = (userId, code) => createHash('sha256').update(`reset:${userId}:${code}:${process.env.JWT_SECRET || 'scoms'}`).digest('hex');

// SCOMS ID, email, mobile, or a school number only one account has (shared/auth/findLoginUser.js). When a school
// number is shared by several schools nobody gets a code — the reply stays the same generic message either way.
const findUserByIdentifier = async (identifier) => (await require('./findLoginUser').findLoginUser(prisma, identifier)).user;

// crypto.randomInt, not Math.random — Math.random is not cryptographically secure and
// its output is theoretically predictable, which matters for a security code like this.
const generateOtp = () => String(randomInt(100000, 1000000));

/** Step 1 — request a code. Always responds with the same generic message, whether or
 * not the account exists, so this endpoint can't be used to enumerate real accounts. */
const handleForgotPassword = async (req, res, next) => {
  try {
    const { identifier } = req.body;
    if (!identifier) throw new ValidationError('identifier is required');

    const user = await findUserByIdentifier(identifier);
    if (user) {
      const otpCode = generateOtp();
      await prisma.passwordResetOtp.create({
        data: { userId: user.id, otpCode: hashOtp(user.id, otpCode), expiresAt: new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000) },
      });

      // SMS to the registered mobile (the code is masked in the SMS log), and email as before
      if (user.mobile) {
        const { languageForUser, smsText } = require('../sms/smsLanguage');
        const text = smsText('PASSWORD_RESET', await languageForUser(prisma, user).catch(() => 'EN'), { code: otpCode, minutes: OTP_EXPIRY_MINUTES });
        await notifications.sendSMSNotification({ to: user.mobile, message: text, logText: text.replace(otpCode, '******'), institutionId: user.institutionId, purpose: 'PASSWORD_RESET', critical: true }).catch(() => {});
      }

      if (user.email) {
        await notifications.sendEmailNotification({
          to: user.email,
          subject: 'SCOMS Password Reset Code',
          text: `Your SCOMS password reset code is ${otpCode}. It expires in ${OTP_EXPIRY_MINUTES} minutes. If you didn't request this, you can ignore this email.`,
          institutionId: user.institutionId,
          purpose: 'PASSWORD_RESET',
        }).catch(() => {});
      }
    }

    return sendSuccess(res, null, GENERIC_MESSAGE);
  } catch (err) {
    next(err);
  }
};

/** Finds the user's latest usable OTP row matching the submitted code, or throws. */
const requireValidOtp = async (identifier, otp) => {
  const user = await findUserByIdentifier(identifier);
  if (!user) throw new AuthenticationError('Invalid identifier or code.');

  // the latest live code for this account; a wrong guess counts against it and 5 wrong guesses end it
  const record = await prisma.passwordResetOtp.findFirst({
    where: { userId: user.id, used: false, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  });
  if (!record || record.attempts >= MAX_ATTEMPTS) throw new AuthenticationError('Invalid or expired code. Please request a new one.');
  const code = String(otp).trim();
  if (record.otpCode !== hashOtp(user.id, code) && record.otpCode !== code) {
    await prisma.passwordResetOtp.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
    throw new AuthenticationError('Invalid or expired code.');
  }

  return { user, record };
};

/** Step 2 — verify the code without consuming it, so the UI can advance to the "new
 * password" step before the user has actually chosen one. */
const handleVerifyOtp = async (req, res, next) => {
  try {
    const { identifier, otp } = req.body;
    if (!identifier || !otp) throw new ValidationError('identifier and otp are required');

    await requireValidOtp(identifier, otp);
    return sendSuccess(res, null, 'Code verified.');
  } catch (err) {
    next(err);
  }
};

/** Step 3 — re-validates the same code and actually changes the password, consuming it. */
const handleResetPassword = async (req, res, next) => {
  try {
    const { identifier, otp, newPassword } = req.body;
    if (!identifier || !otp || !newPassword) throw new ValidationError('identifier, otp and newPassword are required');
    if (newPassword.length < 8) throw new ValidationError('newPassword must be at least 8 characters');

    const { user, record } = await requireValidOtp(identifier, otp);
    require('./passwordPolicy').assertStrongPassword(newPassword, { email: user.email, mobile: user.mobile });

    const hashedPassword = await hashPassword(newPassword);
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { password: hashedPassword, mustChangePassword: false, ...require('./accountLock').unlockData } }),
      prisma.passwordResetOtp.update({ where: { id: record.id }, data: { used: true } }),
      prisma.refreshToken.deleteMany({ where: { userId: user.id } }), // force re-login everywhere
    ]);

    return sendSuccess(res, null, 'Password reset successfully. Please log in with your new password.');
  } catch (err) {
    next(err);
  }
};

module.exports = { handleForgotPassword, handleVerifyOtp, handleResetPassword };
