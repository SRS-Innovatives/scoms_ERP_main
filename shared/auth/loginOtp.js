/**
 * Login OTP (two-step login) by SMS — switched on per portal by Super Admin
 * (PlatformSetting.loginOtp = { SUPER_ADMIN, INSTITUTE_ADMIN, STAFF, STUDENT }).
 *
 * When on, a correct password does NOT create a session yet: a 6-digit code goes to the account's
 * mobile (email when there is no mobile) and the session is created only by POST /auth/login/verify-otp.
 * The code is stored hashed, lives 5 minutes, dies after 5 wrong tries, can be resent after 30 seconds
 * (3 times). The mobile apps (/api/v1/mobile/…) follow the same switch as their web portal — but only an app
 * version that has the code screen says so (header X-SCOMS-App-Features: login-otp); an older installed app
 * is never asked for a code it cannot show.
 * An account with neither mobile nor email logs in without a code (recorded in the audit log).
 */
const { randomInt, createHash } = require('crypto');
const { mask } = require('./tempPassword');

const PORTALS = ['SUPER_ADMIN', 'INSTITUTE_ADMIN', 'STAFF', 'STUDENT'];
const CODE_MINUTES = 5;
const MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 30;
const MAX_RESENDS = 3;

const portalOf = (role) => (['SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(role) ? 'SUPER_ADMIN' : role === 'INSTITUTE_ADMIN' ? 'INSTITUTE_ADMIN'
  : ['STUDENT', 'PARENT'].includes(role) ? 'STUDENT' : 'STAFF');
const isMobileApp = (req) => /\/api\/v1\/mobile\//.test(req?.originalUrl || '');
/** The app version has the login-code screen (it sends X-SCOMS-App-Features: login-otp, …). */
const appSupportsOtp = (req) => String(req?.headers?.['x-scoms-app-features'] || '').split(',').map((s) => s.trim()).includes('login-otp');
// salted with a real server secret (JWT_SECRET is not set in production — the old fallback was a fixed word)
const hashCode = (challengeId, code) => createHash('sha256').update(`${challengeId}:${code}:${process.env.JWT_SECRET || process.env.JWT_ACCESS_SECRET || 'scoms'}`).digest('hex');

/** Admin portals ask for a login code unless Super Admin switched it off; the others only when switched on. */
const ON_BY_DEFAULT = ['SUPER_ADMIN', 'INSTITUTE_ADMIN'];

/**
 * Can a code really reach the person? On a production server a gateway without real credentials only
 * pretends to send (simulated) — a code "sent" that way would lock everyone out — so it does not count.
 */
const gatewayLive = (channel) => {
  if (process.env.NODE_ENV !== 'production') return true; // development / tests: the simulated gateway is fine
  const set = (...v) => v.every((x) => x && !/^your[-_]/i.test(String(x)));
  return channel === 'SMS' ? set(process.env.SMS_API_KEY) : set(process.env.SMTP_HOST, process.env.SMTP_USER, process.env.SMTP_PASSWORD);
};

const getSettings = async (db) => {
  const row = await db.platformSetting.findUnique({ where: { id: 'global' }, select: { loginOtp: true } }).catch(() => null);
  const s = row?.loginOtp || {};
  // the admin default applies on the live server only (a developer's own machine has no real SMS)
  const live = process.env.NODE_ENV === 'production';
  return Object.fromEntries(PORTALS.map((p) => [p, live && ON_BY_DEFAULT.includes(p) ? s[p] !== false : s[p] === true]));
};

const saveSettings = async (db, input, userId) => {
  const { ValidationError } = require('../errors/customErrors');
  const current = await getSettings(db);
  const next = { ...current };
  for (const [k, v] of Object.entries(input || {})) {
    if (!PORTALS.includes(k)) throw new ValidationError(`Unknown portal ${k}`);
    if (typeof v !== 'boolean') throw new ValidationError(`${k} must be true or false`);
    next[k] = v;
  }
  await db.platformSetting.upsert({ where: { id: 'global' }, update: { loginOtp: next, updatedBy: userId || null }, create: { id: 'global', loginOtp: next, updatedBy: userId || null } });
  return next;
};

const required = async (db, user, req) => (!isMobileApp(req) || appSupportsOtp(req)) && (await getSettings(db))[portalOf(user.role)] === true;

/** Sends the code. → { channel, sentTo } or null when the account has no mobile / email to send to. */
const deliver = async (db, { user, code }) => {
  const { sendSMSNotification, sendEmailNotification } = require('../utils/notifications');
  const text = `${code} is your SCOMS login code. It expires in ${CODE_MINUTES} minutes. Never share it - SCOMS staff will never ask for it.`;
  const { languageForUser, smsText } = require('../sms/smsLanguage');
  // students / parents get the SMS in their family's language; the email stays in English
  const sms = smsText('LOGIN_OTP', await languageForUser(db, user).catch(() => 'EN'), { code, minutes: CODE_MINUTES });
  const phone = user.mobile;
  if (phone && gatewayLive('SMS') && await sendSMSNotification({ to: phone, message: sms, logText: sms.replace(code, '******'), institutionId: user.institutionId || null, purpose: 'LOGIN_OTP', critical: true }).catch(() => false)) {
    return { channel: 'SMS', sentTo: mask(phone) };
  }
  if (user.email && gatewayLive('EMAIL') && await sendEmailNotification({ to: user.email, subject: 'Your SCOMS login code', text, institutionId: user.institutionId || null, purpose: 'LOGIN_OTP' }).catch(() => false)) {
    return { channel: 'EMAIL', sentTo: mask(user.email) };
  }
  return null;
};

/** Starts a login challenge for a user whose password was right. null = no way to send a code. */
const startChallenge = async (db, { user, req }) => {
  const code = String(randomInt(100000, 1000000));
  const challenge = await db.loginChallenge.create({
    data: { userId: user.id, portal: portalOf(user.role), codeHash: 'pending', channel: 'SMS', sentTo: '', expiresAt: new Date(Date.now() + CODE_MINUTES * 60000), ipAddress: req?.ip || null },
  });
  const sent = await deliver(db, { user, code });
  if (!sent) { await db.loginChallenge.delete({ where: { id: challenge.id } }).catch(() => {}); return null; }
  await db.loginChallenge.update({ where: { id: challenge.id }, data: { codeHash: hashCode(challenge.id, code), channel: sent.channel, sentTo: sent.sentTo } });
  return { challengeId: challenge.id, channel: sent.channel, sentTo: sent.sentTo, expiresInSeconds: CODE_MINUTES * 60, resendAfterSeconds: RESEND_SECONDS };
};

/** Checks a code. Resolves with the userId (the challenge is used up), or throws with a message the person can act on. */
const verifyChallenge = async (db, { challengeId, otp, portal }) => {
  const { AuthenticationError, ValidationError } = require('../errors/customErrors');
  if (!challengeId || !otp) throw new ValidationError('Enter the code you received');
  const c = await db.loginChallenge.findUnique({ where: { id: String(challengeId) } });
  if (!c || c.usedAt || (portal && c.portal !== portal)) throw new AuthenticationError('This login has ended — please sign in again.');
  if (c.expiresAt < new Date()) throw new AuthenticationError('The code has expired — please sign in again.');
  if (c.attempts >= MAX_ATTEMPTS) throw new AuthenticationError('Too many wrong codes — please sign in again.');
  if (hashCode(c.id, String(otp).trim()) !== c.codeHash) {
    const left = MAX_ATTEMPTS - (c.attempts + 1);
    await db.loginChallenge.update({ where: { id: c.id }, data: { attempts: { increment: 1 } } });
    throw new AuthenticationError(left > 0 ? `Wrong code — ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong codes — please sign in again.');
  }
  // used once: a second request with the same code finds usedAt set
  const r = await db.loginChallenge.updateMany({ where: { id: c.id, usedAt: null }, data: { usedAt: new Date() } });
  if (r.count === 0) throw new AuthenticationError('This login has ended — please sign in again.');
  return c.userId;
};

const resendChallenge = async (db, { challengeId, portal }) => {
  const { AuthenticationError, BusinessRuleError } = require('../errors/customErrors');
  const c = await db.loginChallenge.findUnique({ where: { id: String(challengeId || '') }, include: { user: { select: { id: true, mobile: true, email: true, institutionId: true, role: true } } } });
  if (!c || c.usedAt || (portal && c.portal !== portal) || c.expiresAt < new Date()) throw new AuthenticationError('This login has ended — please sign in again.');
  const wait = Math.ceil((c.lastSentAt.getTime() + RESEND_SECONDS * 1000 - Date.now()) / 1000);
  if (wait > 0) throw new BusinessRuleError(`You can ask for a new code in ${wait} seconds.`);
  if (c.resendCount >= MAX_RESENDS) throw new BusinessRuleError('No more codes can be sent for this login — please sign in again later.');
  const code = String(randomInt(100000, 1000000));
  const sent = await deliver(db, { user: c.user, code });
  if (!sent) throw new BusinessRuleError('The code could not be sent — please try again.');
  await db.loginChallenge.update({
    where: { id: c.id },
    data: { codeHash: hashCode(c.id, code), channel: sent.channel, sentTo: sent.sentTo, attempts: 0, resendCount: { increment: 1 }, lastSentAt: new Date(), expiresAt: new Date(Date.now() + CODE_MINUTES * 60000) },
  });
  return { challengeId: c.id, channel: sent.channel, sentTo: sent.sentTo, expiresInSeconds: CODE_MINUTES * 60, resendAfterSeconds: RESEND_SECONDS };
};

module.exports = { PORTALS, portalOf, isMobileApp, getSettings, saveSettings, required, startChallenge, verifyChallenge, resendChallenge, hashCode, MAX_ATTEMPTS };
