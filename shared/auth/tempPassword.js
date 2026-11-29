/**
 * One-time temporary passwords, shared by SMS (and email when there is one).
 *
 * Every new account (student, parent, staff, institute admin) and every "send a new password" by an
 * admin gets a random password of its own — never a well-known default like Student@123 — and the
 * account is marked mustChangePassword, so the person chooses their own password at the next login
 * (shared/components/UnifiedLoginPage.jsx asks for it). The SMS log keeps the message with the password
 * masked, so it can't be read back from Communication → SMS logs.
 */
const { randomInt } = require('crypto');

// no look-alike characters (0/O, 1/l/I) — it is typed from a phone screen
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const DIGIT = '23456789';
const pick = (set) => set[randomInt(0, set.length)];

/** e.g. "Kt7vR4mq2X" — 10 characters with an upper, a lower and a digit (crypto-random). */
const generateTempPassword = () => {
  const all = UPPER + LOWER + DIGIT;
  const chars = [pick(UPPER), pick(LOWER), pick(DIGIT), ...Array.from({ length: 7 }, () => pick(all))];
  for (let i = chars.length - 1; i > 0; i -= 1) { const j = randomInt(0, i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
};

const PORTAL_OF_ROLE = (role) => (['SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(role) ? 'Super Admin' : role === 'INSTITUTE_ADMIN' ? 'Institute Admin'
  : ['STUDENT', 'PARENT'].includes(role) ? 'Student & Parent' : 'Staff');

/** What the person types as their login ID (the login accepts email, mobile, admission no or employee code). */
const loginIdOf = (user) => user.admissionNumber || user.employeeCode || user.email || user.mobile;

const mask = (value) => {
  const v = String(value || '');
  if (v.includes('@')) { const [a, d] = v.split('@'); return `${a.slice(0, 2)}${'*'.repeat(Math.max(1, a.length - 2))}@${d}`; }
  return v.length > 4 ? `${'*'.repeat(v.length - 4)}${v.slice(-4)}` : v;
};

/**
 * Sends login details by SMS (to `phone`) and email (to `email`). Never throws.
 * → { sms: bool, email: bool, sentTo: [masked …] }
 */
const sendLoginDetails = async ({ phone, email, institutionId, institutionName, name, loginId, password, role, reason = 'new', lang, studentId }) => {
  const { sendSMSNotification, sendEmailNotification } = require('../utils/notifications');
  const smsLang = require('../sms/smsLanguage');
  const who = institutionName || 'SCOMS';
  const portal = PORTAL_OF_ROLE(role);
  const what = reason === 'reset' ? 'Your new' : 'Your';
  // students / parents: their family's SMS language (staff and admins: English)
  let language = lang || 'EN';
  if (!lang && ['STUDENT', 'PARENT'].includes(role) && institutionId) {
    const prisma = require('../database/client');
    language = studentId ? await smsLang.languageForStudent(prisma, institutionId, studentId).catch(() => 'EN') : await smsLang.schoolLanguage(prisma, institutionId);
  }
  const sms = smsLang.smsText(reason === 'reset' ? 'LOGIN_DETAILS_RESET' : 'LOGIN_DETAILS', language, { institution: who, portal, loginId, password });
  const out = { sms: false, email: false, sentTo: [] };
  if (phone) {
    out.sms = await sendSMSNotification({
      to: phone, message: sms, logText: sms.replace(password, '********'), institutionId: institutionId || null, purpose: 'LOGIN_DETAILS', critical: true,
    }).catch(() => false);
    if (out.sms) out.sentTo.push(mask(phone));
  }
  if (email && !/@scoms\.edu\.in$/i.test(email)) { // placeholder parent emails can't receive mail
    out.email = await sendEmailNotification({
      to: email,
      subject: `${who} — ${reason === 'reset' ? 'your new SCOMS password' : 'your SCOMS login'}`,
      text: `Dear ${name || 'user'},\n\n${what} SCOMS ${portal} login:\n\nLogin ID: ${loginId}\nTemporary password: ${password}\n\nYou will be asked to choose your own password when you log in. Please do not share this password.\n\n${who}`,
      institutionId: institutionId || null,
      purpose: 'LOGIN_DETAILS',
    }).catch(() => false);
    if (out.email) out.sentTo.push(mask(email));
  }
  return out;
};

/**
 * Admin action "Send a new password": a fresh temporary password, sessions signed out everywhere,
 * mustChangePassword on, delivered by SMS / email. The password itself comes back ONLY when it
 * could not be delivered (so the admin can hand it over) — otherwise nobody but the user sees it.
 */
const issueTempPassword = async (db, { userId, byUserId = null, institutionId = null }) => {
  const { hashPassword } = require('./password');
  const { NotFoundError, ValidationError } = require('../errors/customErrors');
  // an empty id would make the search below match ANY account — never reset someone else's password
  if (typeof userId !== 'string' || !userId.trim()) throw new ValidationError('Which account? (userId is missing)');
  const user = await db.user.findFirst({
    where: { id: userId, deletedAt: null, ...(institutionId ? { institutionId } : {}) },
    select: {
      id: true, role: true, email: true, mobile: true, admissionNumber: true, employeeCode: true, institutionId: true,
      institution: { select: { name: true } },
      student: { select: { firstName: true, lastName: true, phone: true } },
      staff: { select: { firstName: true, lastName: true } },
      parent: { select: { fatherName: true, motherName: true, guardianName: true, fatherPhone: true, guardianPhone: true } },
    },
  });
  if (!user) throw new NotFoundError('User not found');
  const password = generateTempPassword();
  // a new password from the school also unlocks an account locked by wrong passwords
  await db.user.update({ where: { id: user.id }, data: { password: await hashPassword(password), mustChangePassword: true, ...require('./accountLock').unlockData } });
  await db.refreshToken.deleteMany({ where: { userId: user.id } }).catch(() => {});
  const name = user.student ? `${user.student.firstName} ${user.student.lastName}`
    : user.staff ? `${user.staff.firstName} ${user.staff.lastName}`
      : user.parent ? (user.parent.fatherName || user.parent.motherName || user.parent.guardianName) : null;
  const phone = user.mobile || user.student?.phone || user.parent?.fatherPhone || user.parent?.guardianPhone;
  const sent = await sendLoginDetails({
    phone, email: user.email, institutionId: user.institutionId, institutionName: user.institution?.name, name, loginId: loginIdOf(user), password, role: user.role, reason: 'reset',
    lang: await require('../sms/smsLanguage').languageForUser(require('../database/client'), user).catch(() => 'EN'),
  });
  await db.auditLog.create({
    data: { institutionId: user.institutionId, userId: byUserId, action: 'TEMP_PASSWORD_ISSUED', module: 'AUTH', entity: 'User', entityId: user.id, newValues: { sms: sent.sms, email: sent.email, sentTo: sent.sentTo } },
  }).catch(() => {});
  return { delivered: sent.sms || sent.email, sentTo: sent.sentTo, loginId: loginIdOf(user), ...(sent.sms || sent.email ? {} : { password }) };
};

module.exports = { generateTempPassword, sendLoginDetails, issueTempPassword, loginIdOf, mask };
