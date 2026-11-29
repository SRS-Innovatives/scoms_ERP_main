/**
 * Staff Portal Auth Controller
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
const PORTAL_ROLES = [
    ROLES.PRINCIPAL,
    ROLES.VICE_PRINCIPAL,
    ROLES.HOD,
    ROLES.TEACHER,
    ROLES.STAFF,
    ROLES.ACCOUNTANT,
    ROLES.LIBRARIAN,
    ROLES.TRANSPORT_MANAGER,
    ROLES.HOSTEL_WARDEN,
    ROLES.EXAM_ADMIN,
    ROLES.PLACEMENT_OFFICER,
  ];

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
