/**
 * Super Admin Auth Controller
 */

const {
  prisma,
  comparePassword,
  generateAccessToken,
  generateRefreshToken,
  sendSuccess,
  AuthenticationError,
  ROLES,
  handleUnifiedLogin,
} = require('../../../shared');
const { handleVerifyLoginOtp, handleResendLoginOtp } = require('../../../shared/auth/unifiedAuth');
const {
  handleRefreshToken,
  handleLogout,
  handleGetMe,
  handleChangePassword,
  handleUpdateProfile,
} = require('../../../shared/auth/authControllerBase');

// the roles this portal logs in — the same list for the password step and the OTP step
const PORTAL_ROLES = [ROLES.SUPER_ADMIN, ROLES.PLATFORM_ADMIN];

const login = async (req, res, next) => handleUnifiedLogin(req, res, next, PORTAL_ROLES);
// two-step login (SMS OTP): shared/auth/loginOtp.js
const verifyLoginOtp = async (req, res, next) => handleVerifyLoginOtp(req, res, next, PORTAL_ROLES);
const resendLoginOtp = async (req, res, next) => handleResendLoginOtp(req, res, next, PORTAL_ROLES);

module.exports = {
  login,
  verifyLoginOtp,
  resendLoginOtp,
  refreshToken: handleRefreshToken,
  logout: handleLogout,
  getMe: handleGetMe,
  changePassword: handleChangePassword,
  updateProfile: handleUpdateProfile,
};
