/**
 * Centralized Unified Authentication Handler for SCOMS ERP
 * Supports single multi-role login for Super Admin, Institute Admin, Staff, Student & Parent
 */

const prisma = require('../database/client');
const { generateAccessToken } = require('./jwt');
const { createSession } = require('./sessions');
const { comparePassword, hashPassword, needsRehash } = require('./password');
const accountLock = require('./accountLock');

// One message for an unknown login ID and a wrong password: different messages told an attacker which IDs exist.
const BAD_LOGIN = 'Invalid login ID or password.';
const { sendSuccess } = require('../utils/responseFormatter');
const { AuthenticationError } = require('../errors/customErrors');
const { ROLES } = require('../constants/roles');
const loginOtp = require('./loginOtp');

/**
 * Logs every login attempt (success and failure) to the platform-wide AuditLog so the
 * Super Admin Security Center has a real signal to show — never lets a logging failure
 * break the actual login flow.
 */
const logLoginAttempt = async ({ req, success, identifier, userId, institutionId, reason }) => {
  try {
    await prisma.auditLog.create({
      data: {
        userId: userId || null,
        institutionId: institutionId || null,
        action: success ? 'LOGIN_SUCCESS' : 'LOGIN_FAILED',
        module: 'AUTH',
        entity: 'User',
        entityId: identifier,
        newValues: reason ? { reason } : undefined,
        ipAddress: req.ip,
        userAgent: req.get ? req.get('user-agent') : undefined,
      },
    });
  } catch (err) {
    // Audit logging must never break the login flow itself
  }
};

const LOGIN_INCLUDE = {
  institution: {
    select: {
      id: true,
      name: true,
      code: true,
      type: true,
      // (logo deliberately not loaded: the login response never returns it, and
      // reading the base64 image on every login was pure waste)
    },
  },
  student: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      admissionNumber: true,
      rollNumber: true,
      course: { select: { name: true } },
      section: { select: { name: true } },
    },
  },
  staff: {
    select: {
      id: true,
      employeeCode: true,
      designation: true,
      department: { select: { name: true } },
    },
  },
  parent: {
    select: {
      id: true,
      fatherName: true,
      motherName: true,
      guardianName: true,
      students: {
        select: {
          relation: true,
          student: {
            select: {
              id: true, firstName: true, lastName: true, admissionNumber: true, rollNumber: true,
              course: { select: { name: true } }, section: { select: { name: true } },
            },
          },
        },
      },
    },
  },
};

/**
 * Step one of every sign-in: who is it, and is the password right? Throws the same errors a login always has
 * (one message for an unknown ID and a wrong password, the account lock, the wrong-password count).
 * → { user, searchInput }
 */
const checkCredentials = async (req, { include } = {}) => {
  const { identifier, email, admissionNumber, employeeCode, password } = req.body || {};

  const searchInput = identifier || email || admissionNumber || employeeCode;
  if (!searchInput || !password) {
    throw new AuthenticationError('Please provide a valid login identifier and password');
  }

  // SCOMS ID (6 digits, unique everywhere), email, mobile — or the school's own admission number / employee
  // code when only one account in all schools has it (shared/auth/findLoginUser.js)
  const { findLoginUser, AMBIGUOUS_MESSAGE } = require('./findLoginUser');
  const found = await findLoginUser(prisma, searchInput, include ? { include } : {});
  if (found.ambiguous) {
    await logLoginAttempt({ req, success: false, identifier: searchInput, reason: 'AMBIGUOUS_IDENTIFIER' });
    throw new AuthenticationError(AMBIGUOUS_MESSAGE);
  }
  const { user } = found;

  if (!user) {
    await logLoginAttempt({ req, success: false, identifier: searchInput, reason: 'ACCOUNT_NOT_FOUND' });
    throw new AuthenticationError(BAD_LOGIN);
  }

  // Locked after repeated wrong passwords (shared/auth/accountLock.js) — even the right password waits
  const lockedFor = accountLock.lockedMinutes(user);
  if (lockedFor) {
    await logLoginAttempt({ req, success: false, identifier: searchInput, userId: user.id, institutionId: user.institutionId, reason: 'ACCOUNT_LOCKED' });
    throw new AuthenticationError(`Too many wrong passwords — this account is locked for ${lockedFor} more minute${lockedFor === 1 ? '' : 's'}. Try again later or use "Forgot password".`);
  }

  // Verify password hash
  const isMatch = await comparePassword(password, user.password);
  if (!isMatch) {
    await logLoginAttempt({ req, success: false, identifier: searchInput, userId: user.id, institutionId: user.institutionId, reason: 'WRONG_PASSWORD' });
    const r = await accountLock.recordFailure(prisma, user, req);
    if (r.locked) throw new AuthenticationError(`Too many wrong passwords — this account is locked for ${accountLock.LOCK_MINUTES} minutes. Try again later or use "Forgot password".`);
    throw new AuthenticationError(r.left <= 3 ? `${BAD_LOGIN} ${r.left} more wrong attempt${r.left === 1 ? '' : 's'} will lock the account for ${accountLock.LOCK_MINUTES} minutes.` : BAD_LOGIN);
  }
  return { user, searchInput };
};

/** Which web portal an account signs in to (the single login page sends the person there). */
const PORTAL_OF_ROLE = {
  [ROLES.SUPER_ADMIN]: 'SUPER_ADMIN',
  [ROLES.PLATFORM_ADMIN]: 'SUPER_ADMIN',
  [ROLES.INSTITUTE_ADMIN]: 'INSTITUTE_ADMIN',
  [ROLES.STUDENT]: 'STUDENT',
  [ROLES.PARENT]: 'STUDENT',
  ...Object.fromEntries([ROLES.PRINCIPAL, ROLES.VICE_PRINCIPAL, ROLES.HOD, ROLES.TEACHER, ROLES.STAFF, ROLES.ACCOUNTANT, ROLES.LIBRARIAN,
    ROLES.TRANSPORT_MANAGER, ROLES.HOSTEL_WARDEN, ROLES.EXAM_ADMIN, ROLES.PLACEMENT_OFFICER].map((r) => [r, 'STAFF'])),
};

/**
 * POST /api/v1/auth/portal { identifier, password } — the single login page's first step: checks the ID and
 * password exactly like a login (same errors, same lock), and answers only which portal the account belongs
 * to — so the portal is told only to someone who knows the password. No session is created here; the page
 * then signs in to that portal as before (login codes, temporary passwords … unchanged).
 */
const handleWhichPortal = async (req, res, next) => {
  try {
    const { user } = await checkCredentials(req);
    const portal = PORTAL_OF_ROLE[user.role];
    if (!portal) throw new AuthenticationError('This account cannot sign in on the website.');
    return sendSuccess(res, { portal }, 'Continue to your portal');
  } catch (err) {
    next(err);
  }
};

const handleUnifiedLogin = async (req, res, next, allowedRoles = null) => {
  try {
    const { password } = req.body;
    const { user, searchInput } = await checkCredentials(req, { include: LOGIN_INCLUDE });
    await accountLock.recordSuccess(prisma, user);
    // an older, weaker hash is upgraded now that we have the right password (never blocks the login)
    if (needsRehash(user.password)) hashPassword(password).then((h) => prisma.user.update({ where: { id: user.id }, data: { password: h } })).catch(() => {});

    // Validate role restriction if provided
    if (allowedRoles && !allowedRoles.includes(user.role)) {
      await logLoginAttempt({ req, success: false, identifier: searchInput, userId: user.id, institutionId: user.institutionId, reason: 'ROLE_NOT_ALLOWED' });
      throw new AuthenticationError('Access denied. Insufficient permissions for this portal.');
    }

    // Two-step login (Super Admin → Security → Login OTP): the session waits for the SMS / email code
    if (await loginOtp.required(prisma, user, req)) {
      const challenge = await loginOtp.startChallenge(prisma, { user, req });
      if (challenge) {
        await logLoginAttempt({ req, success: false, identifier: searchInput, userId: user.id, institutionId: user.institutionId, reason: 'OTP_SENT' });
        return sendSuccess(res, { otpRequired: true, ...challenge }, challenge.channel === 'SMS' ? `Enter the 6-digit code sent to ${challenge.sentTo}` : `Enter the 6-digit code emailed to ${challenge.sentTo}`);
      }
      await logLoginAttempt({ req, success: false, identifier: searchInput, userId: user.id, institutionId: user.institutionId, reason: 'OTP_NO_MOBILE_OR_EMAIL' });
    }

    return completeLogin(req, res, user, searchInput);
  } catch (err) {
    next(err);
  }
};

/** Creates the session and answers like a login always has (tokens, user, where to go). */
const completeLogin = async (req, res, user, searchInput) => {
    // Map role to standard module redirect URL
    let defaultRedirect = '/student/dashboard';
    if ([ROLES.SUPER_ADMIN, ROLES.PLATFORM_ADMIN].includes(user.role)) {
      defaultRedirect = '/super-admin/dashboard';
    } else if (user.role === ROLES.INSTITUTE_ADMIN) {
      defaultRedirect = '/admin/dashboard';
    } else if ([ROLES.TEACHER, ROLES.STAFF, ROLES.HOD, ROLES.PRINCIPAL, ROLES.VICE_PRINCIPAL, ROLES.ACCOUNTANT, ROLES.LIBRARIAN, ROLES.TRANSPORT_MANAGER, ROLES.HOSTEL_WARDEN, ROLES.EXAM_ADMIN, ROLES.PLACEMENT_OFFICER].includes(user.role)) {
      defaultRedirect = '/staff/dashboard';
    } else if ([ROLES.STUDENT, ROLES.PARENT].includes(user.role)) {
      defaultRedirect = '/student/dashboard';
    }

    const payload = {
      id: user.id,
      email: user.email,
      role: user.role,
      institutionId: user.institutionId,
      studentId: user.student ? user.student.id : undefined,
      staffId: user.staff ? user.staff.id : undefined,
      // A parent can have more than one child, so the token carries parentId only — the
      // active child is resolved per-request (see shared/middleware/resolveActiveChild.js),
      // never baked into the token itself.
      parentId: user.parent ? user.parent.id : undefined,
    };

    // one session row per login (portal, IP, device); its id goes into the access token as
    // `sid` so the session can be seen and revoked (shared/auth/sessions.js)
    const { sid, refreshToken } = await createSession(prisma, { userId: user.id, payload, req });
    const accessToken = generateAccessToken({ ...payload, sid });

    // Update last login timestamp asynchronously
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await logLoginAttempt({ req, success: true, identifier: searchInput, userId: user.id, institutionId: user.institutionId });

    return sendSuccess(
      res,
      {
        user: {
          id: user.id,
          email: user.email,
          mobile: user.mobile,
          admissionNumber: user.admissionNumber,
          employeeCode: user.employeeCode,
          role: user.role,
          status: user.status,
          mustChangePassword: user.mustChangePassword === true,
          institutionId: user.institutionId,
          institutionName: user.institution ? user.institution.name : null,
          student: user.student || null,
          staff: user.staff || null,
          // For a parent's own login response: every real child linked to them, so the
          // frontend can render a child-switcher immediately with no extra round-trip.
          children: user.parent ? user.parent.students.map((ps) => ({ ...ps.student, relation: ps.relation })) : undefined,
        },
        accessToken,
        refreshToken,
        redirectUrl: defaultRedirect,
      },
      `${user.role} login successful`
    );
};

/** POST /auth/login/verify-otp { challengeId, otp } — the second step; answers exactly like a login. */
const handleVerifyLoginOtp = async (req, res, next, allowedRoles = null) => {
  try {
    const portal = allowedRoles ? loginOtp.portalOf(allowedRoles[0]) : undefined;
    let userId;
    try {
      userId = await loginOtp.verifyChallenge(prisma, { challengeId: req.body?.challengeId, otp: req.body?.otp, portal });
    } catch (err) {
      await logLoginAttempt({ req, success: false, identifier: 'otp', reason: 'OTP_WRONG' });
      throw err;
    }
    const user = await prisma.user.findUnique({ where: { id: userId }, include: LOGIN_INCLUDE });
    if (!user || (allowedRoles && !allowedRoles.includes(user.role))) throw new AuthenticationError('Access denied. Insufficient permissions for this portal.');
    return completeLogin(req, res, user, user.email || user.mobile || user.id);
  } catch (err) {
    next(err);
  }
};

/** POST /auth/login/resend-otp { challengeId } — a new code (after 30 s, up to 3 times). */
const handleResendLoginOtp = async (req, res, next, allowedRoles = null) => {
  try {
    const portal = allowedRoles ? loginOtp.portalOf(allowedRoles[0]) : undefined;
    const r = await loginOtp.resendChallenge(prisma, { challengeId: req.body?.challengeId, portal });
    return sendSuccess(res, { otpRequired: true, ...r }, `A new code was sent to ${r.sentTo}`);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  handleUnifiedLogin,
  handleWhichPortal,
  PORTAL_OF_ROLE,
  handleVerifyLoginOtp,
  handleResendLoginOtp,
};
