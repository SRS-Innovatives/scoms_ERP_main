/**
 * Login OTP by SMS, temporary passwords and forgot-password by SMS (shared/auth/loginOtp.js,
 * tempPassword.js, passwordReset.js, unifiedAuth.js) against the real seeded database. SMS sending is
 * captured so the test can read the codes; one case uses the real sender to prove the SMS log never
 * stores a code or password. Settings, users and logs it changes are put back at the end.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const notifications = require('../shared/utils/notifications');
const { handleUnifiedLogin, handleVerifyLoginOtp, handleResendLoginOtp } = require('../shared/auth/unifiedAuth');
const { handleForgotPassword, handleResetPassword } = require('../shared/auth/passwordReset');
const { handleChangePassword } = require('../shared/auth/authControllerBase');
const { issueTempPassword, generateTempPassword } = require('../shared/auth/tempPassword');
const { comparePassword, hashPassword } = require('../shared/auth/password');
const { admitStudentWithinTx } = require('../IntituteAdmin_Backend/src/controllers/studentController');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const started = new Date();
const tag = `otp${Date.now()}`;
const ADMIN = ['INSTITUTE_ADMIN'];

// capture outgoing SMS / email (the real sender is put back for the masking check)
const realSms = notifications.sendSMSNotification;
const realEmail = notifications.sendEmailNotification;
let outbox = [];
let smsWorks = true;
const capture = () => {
  notifications.sendSMSNotification = async (m) => { outbox.push({ via: 'SMS', ...m }); return smsWorks; };
  notifications.sendEmailNotification = async (m) => { outbox.push({ via: 'EMAIL', ...m }); return true; };
};
const lastCode = () => (outbox.filter((m) => /code/.test(m.message || m.text || '')).pop()?.message || outbox.pop()?.text || '').match(/\b(\d{6})\b/)?.[1];

const call = (fn, body, extra = {}) => new Promise((resolve) => {
  const req = { body, ip: '127.0.0.1', originalUrl: extra.url || '/api/v1/admin/auth/login', get: () => 'test', user: extra.user, headers: extra.headers || {} };
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
  fn(req, res, (err) => resolve({ status: err.statusCode || 500, body: { message: err.message } }), ...(extra.roles ? [extra.roles] : []));
});
const login = (identifier, password, roles = ADMIN, url, headers) => call(handleUnifiedLogin, { identifier, password }, { roles, url, headers });

(async () => {
  const before = await prisma.platformSetting.findUnique({ where: { id: 'global' }, select: { loginOtp: true } });
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const admin = await prisma.user.findFirst({ where: { email: 'admin@dpis-delhi.edu.in' }, select: { id: true, mobile: true } });
  const setOtp = (v) => prisma.platformSetting.upsert({ where: { id: 'global' }, update: { loginOtp: v }, create: { id: 'global', loginOtp: v } });
  // a throw-away staff login for the password tests
  const temp = await prisma.user.create({ data: { institutionId: inst.id, email: `${tag}@otp.test`, mobile: `7${String(Date.now()).slice(-9)}`, password: await hashPassword('Original@123'), role: 'TEACHER' } });
  const adminMobileBefore = admin.mobile;
  if (!admin.mobile) await prisma.user.update({ where: { id: admin.id }, data: { mobile: `6${String(Date.now()).slice(-9)}` } });
  capture();

  try {
    await test('with OTP off, login works exactly as before (tokens straight away)', async () => {
      await setOtp({ SUPER_ADMIN: false, INSTITUTE_ADMIN: false });
      const r = await login('admin@dpis-delhi.edu.in', 'Password@123');
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.ok(r.body.data.accessToken && r.body.data.refreshToken);
      assert.strictEqual(r.body.data.otpRequired, undefined);
    });

    await test('live server: admin portals ask for a code unless switched off; the others only when switched on; a developer machine: off', async () => {
      const { getSettings } = require('../shared/auth/loginOtp');
      await setOtp({});
      const keep = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        assert.deepStrictEqual(await getSettings(prisma), { SUPER_ADMIN: true, INSTITUTE_ADMIN: true, STAFF: false, STUDENT: false });
        await setOtp({ INSTITUTE_ADMIN: false });
        assert.strictEqual((await getSettings(prisma)).INSTITUTE_ADMIN, false, 'Super Admin can switch it off');
      } finally { process.env.NODE_ENV = keep; }
      await setOtp({});
      assert.strictEqual((await getSettings(prisma)).INSTITUTE_ADMIN, false, 'a developer machine: off unless switched on');
    });

    await test('live server with only the simulated SMS / email gateway: no code is "sent" (nobody is locked out) — the admin signs in, logged', async () => {
      await setOtp({ INSTITUTE_ADMIN: true });
      const keep = { env: process.env.NODE_ENV, sms: process.env.SMS_API_KEY, smtp: process.env.SMTP_HOST };
      process.env.NODE_ENV = 'production'; process.env.SMS_API_KEY = 'your-sms-api-key'; delete process.env.SMTP_HOST;
      try {
        const r = await login('admin@dpis-delhi.edu.in', 'Password@123');
        assert.ok(r.body.data.accessToken, 'signed in without a code');
        assert.strictEqual(r.body.data.otpRequired, undefined);
      } finally {
        process.env.NODE_ENV = keep.env; if (keep.sms === undefined) delete process.env.SMS_API_KEY; else process.env.SMS_API_KEY = keep.sms; if (keep.smtp) process.env.SMTP_HOST = keep.smtp;
      }
    });

    let challengeId;
    await test('with OTP on: the right password gets a code by SMS — no session yet', async () => {
      await setOtp({ INSTITUTE_ADMIN: true });
      outbox = [];
      const r = await login('admin@dpis-delhi.edu.in', 'Password@123');
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(r.body.data.otpRequired, true);
      assert.ok(!r.body.data.accessToken, 'no token before the code');
      assert.strictEqual(r.body.data.channel, 'SMS');
      assert.ok(/^\*+\d{4}$/.test(r.body.data.sentTo), `masked: ${r.body.data.sentTo}`);
      challengeId = r.body.data.challengeId;
      const sms = outbox.find((m) => m.via === 'SMS');
      assert.ok(sms && sms.critical === true && /\*{6} is your SCOMS login code/.test(sms.logText), 'sent as critical, log text masked');
    });

    await test('a wrong code is refused with tries left; the right code logs in; it works only once', async () => {
      const code = lastCode();
      const wrong = await call(handleVerifyLoginOtp, { challengeId, otp: code === '111111' ? '222222' : '111111' }, { roles: ADMIN });
      assert.strictEqual(wrong.status, 401); assert.ok(/4 tries left/.test(wrong.body.message), wrong.body.message);
      const ok = await call(handleVerifyLoginOtp, { challengeId, otp: code }, { roles: ADMIN });
      assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
      assert.ok(ok.body.data.accessToken && ok.body.data.user.role === 'INSTITUTE_ADMIN');
      const again = await call(handleVerifyLoginOtp, { challengeId, otp: code }, { roles: ADMIN });
      assert.strictEqual(again.status, 401); assert.ok(/ended/.test(again.body.message));
    });

    await test('5 wrong codes end the login — even the right code then fails', async () => {
      outbox = [];
      const r = await login('admin@dpis-delhi.edu.in', 'Password@123');
      const code = lastCode();
      for (let i = 0; i < 5; i += 1) await call(handleVerifyLoginOtp, { challengeId: r.body.data.challengeId, otp: '000000' === code ? '999999' : '000000' }, { roles: ADMIN });
      const late = await call(handleVerifyLoginOtp, { challengeId: r.body.data.challengeId, otp: code }, { roles: ADMIN });
      assert.strictEqual(late.status, 401); assert.ok(/Too many wrong codes/.test(late.body.message), late.body.message);
    });

    await test('resend waits 30 seconds; the new code works and the old one does not', async () => {
      outbox = [];
      const r = await login('admin@dpis-delhi.edu.in', 'Password@123');
      const id = r.body.data.challengeId;
      const oldCode = lastCode();
      const tooSoon = await call(handleResendLoginOtp, { challengeId: id }, { roles: ADMIN });
      assert.ok(/in \d+ seconds/.test(tooSoon.body.message), tooSoon.body.message);
      await prisma.loginChallenge.update({ where: { id }, data: { lastSentAt: new Date(Date.now() - 31000) } });
      const re = await call(handleResendLoginOtp, { challengeId: id }, { roles: ADMIN });
      assert.strictEqual(re.status, 200, JSON.stringify(re.body));
      const newCode = lastCode();
      if (newCode !== oldCode) {
        const stale = await call(handleVerifyLoginOtp, { challengeId: id, otp: oldCode }, { roles: ADMIN });
        assert.strictEqual(stale.status, 401);
      }
      const ok = await call(handleVerifyLoginOtp, { challengeId: id, otp: newCode }, { roles: ADMIN });
      assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
    });

    await test('an expired code, or a code used on another portal, does not log in', async () => {
      outbox = [];
      const r = await login('admin@dpis-delhi.edu.in', 'Password@123');
      const code = lastCode();
      const staffPortal = await call(handleVerifyLoginOtp, { challengeId: r.body.data.challengeId, otp: code }, { roles: ['TEACHER', 'STAFF'] });
      assert.strictEqual(staffPortal.status, 401, 'the staff portal cannot finish an admin login');
      await prisma.loginChallenge.update({ where: { id: r.body.data.challengeId }, data: { expiresAt: new Date(Date.now() - 1000) } });
      const expired = await call(handleVerifyLoginOtp, { challengeId: r.body.data.challengeId, otp: code }, { roles: ADMIN });
      assert.ok(/expired/.test(expired.body.message), expired.body.message);
    });

    await test('the mobile apps: an older app (no code screen) goes straight in; the new app gets the code step; other portals keep their own setting', async () => {
      const app = await login('admin@dpis-delhi.edu.in', 'Password@123', ADMIN, '/api/v1/mobile/staff/auth/login');
      assert.ok(app.body.data.accessToken, 'older app login goes straight in');
      const newApp = await login('admin@dpis-delhi.edu.in', 'Password@123', ADMIN, '/api/v1/mobile/staff/auth/login', { 'x-scoms-app-features': 'login-otp, push-open' });
      assert.strictEqual(newApp.body.data.otpRequired, true, 'the new app is asked for the code');
      assert.ok(!newApp.body.data.accessToken);
      const teacher = await login('teacher@dpis-delhi.edu.in', 'Password@123', ['TEACHER', 'STAFF', 'HOD', 'PRINCIPAL']);
      assert.ok(teacher.body.data.accessToken, 'STAFF portal OTP is off');
    });

    await test('no SMS (gateway down) → the code goes by email instead', async () => {
      outbox = []; smsWorks = false;
      const r = await login('admin@dpis-delhi.edu.in', 'Password@123');
      smsWorks = true;
      assert.strictEqual(r.body.data.channel, 'EMAIL');
      assert.ok(/@/.test(r.body.data.sentTo));
    });

    await test('the real SMS log never stores the login code', async () => {
      notifications.sendSMSNotification = realSms;
      const r = await login('admin@dpis-delhi.edu.in', 'Password@123');
      capture();
      assert.strictEqual(r.body.data.otpRequired, true);
      const log = await prisma.smsLog.findFirst({ where: { purpose: 'LOGIN_OTP', createdAt: { gte: started } }, orderBy: { createdAt: 'desc' } });
      assert.ok(log && /^\*{6} is your SCOMS login code/.test(log.message), log?.message);
      assert.ok(!/\b\d{6}\b/.test(log.message), 'no 6-digit code in the log');
    });

    await test('"send a new password": random, signed out everywhere, must be changed, never readable in the SMS log', async () => {
      await setOtp({ SUPER_ADMIN: false, INSTITUTE_ADMIN: false });
      await prisma.refreshToken.create({ data: { userId: temp.id, token: `t-${tag}`, expiresAt: new Date(Date.now() + 86400000) } }).catch(() => {});
      notifications.sendSMSNotification = realSms;
      const r = await issueTempPassword(prisma, { userId: temp.id, byUserId: admin.id, institutionId: inst.id });
      capture();
      assert.strictEqual(r.delivered, true);
      assert.strictEqual(r.password, undefined, 'the admin never sees a password that was delivered');
      const u = await prisma.user.findUnique({ where: { id: temp.id } });
      assert.strictEqual(u.mustChangePassword, true);
      assert.strictEqual(await comparePassword('Original@123', u.password), false);
      assert.strictEqual(await prisma.refreshToken.count({ where: { userId: temp.id } }), 0, 'signed out everywhere');
      const log = await prisma.smsLog.findFirst({ where: { purpose: 'LOGIN_DETAILS', createdAt: { gte: started } }, orderBy: { createdAt: 'desc' } });
      assert.ok(log && /temporary password: \*{8}/.test(log.message), log?.message);
    });

    await test('logging in on a temporary password says it must be changed; changing it clears that', async () => {
      outbox = [];
      const r = await issueTempPassword(prisma, { userId: temp.id, byUserId: admin.id, institutionId: inst.id });
      const pw = outbox.find((m) => m.via === 'SMS').message.match(/temporary password: (\S+)/)[1];
      assert.ok(r.delivered && pw.length === 10);
      const li = await login(`${tag}@otp.test`, pw, ['TEACHER']);
      assert.strictEqual(li.body.data.user.mustChangePassword, true);
      const same = await call(handleChangePassword, { oldPassword: pw, newPassword: pw }, { user: { id: temp.id } });
      assert.strictEqual(same.status, 422);
      const short = await call(handleChangePassword, { oldPassword: pw, newPassword: 'abc' }, { user: { id: temp.id } });
      assert.strictEqual(short.status, 422);
      const ok = await call(handleChangePassword, { oldPassword: pw, newPassword: 'MyOwn@2026' }, { user: { id: temp.id } });
      assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
      assert.strictEqual((await prisma.user.findUnique({ where: { id: temp.id } })).mustChangePassword, false);
    });

    await test('temporary passwords are random — never Student@123 / Parent@123 — for new students and parents', async () => {
      const set = new Set(Array.from({ length: 50 }, generateTempPassword));
      assert.strictEqual(set.size, 50);
      [...set].forEach((p) => assert.ok(/^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)[A-Za-z2-9]{10}$/.test(p), p));
      const sec = await prisma.section.findFirst({ where: { semester: { course: { institutionId: inst.id } } }, select: { id: true, semester: { select: { courseId: true } } } });
      const r = await prisma.$transaction((tx) => admitStudentWithinTx(tx, inst.id, admin.id, {
        firstName: 'Temp', lastName: tag, email: `s.${tag}@otp.test`, dob: '2012-01-01', gender: 'MALE', sectionId: sec.id, courseId: sec.semester.courseId, fatherName: 'Dad', parentPhone: `8${String(Date.now()).slice(-9)}`,
      }));
      try {
        const su = await prisma.user.findUnique({ where: { id: r.user.id } });
        assert.strictEqual(su.mustChangePassword, true);
        assert.strictEqual(await comparePassword('Student@123', su.password), false);
        assert.strictEqual(await comparePassword(r.credentials.student.password, su.password), true);
        assert.ok(r.credentials.parent && r.credentials.parent.password !== r.credentials.student.password);
        const link = await prisma.parentStudent.findFirst({ where: { studentId: r.student.id }, include: { parent: { include: { user: true } } } });
        assert.strictEqual(link.parent.user.mustChangePassword, true);
        assert.strictEqual(await comparePassword('Parent@123', link.parent.user.password), false);
      } finally {
        const link = await prisma.parentStudent.findFirst({ where: { studentId: r.student.id }, select: { parentId: true, parent: { select: { userId: true } } } });
        await prisma.student.delete({ where: { id: r.student.id } });
        if (link) { await prisma.parent.delete({ where: { id: link.parentId } }); await prisma.user.delete({ where: { id: link.parent.userId } }); }
        await prisma.user.delete({ where: { id: r.user.id } });
        await prisma.auditLog.deleteMany({ where: { entityId: r.student.id } });
      }
    });

    await test('forgot password: the code goes by SMS too, is stored hashed, dies after 5 wrong tries', async () => {
      outbox = [];
      const r = await call(handleForgotPassword, { identifier: `${tag}@otp.test` });
      assert.strictEqual(r.status, 200);
      const sms = outbox.find((m) => m.via === 'SMS' && m.purpose === 'PASSWORD_RESET');
      assert.ok(sms && /\*{6} is your SCOMS password reset code/.test(sms.logText), 'SMS sent, masked in the log');
      const code = sms.message.match(/^(\d{6})/)[1];
      const row = await prisma.passwordResetOtp.findFirst({ where: { userId: temp.id }, orderBy: { createdAt: 'desc' } });
      assert.notStrictEqual(row.otpCode, code, 'stored hashed');
      for (let i = 0; i < 5; i += 1) await call(handleResetPassword, { identifier: `${tag}@otp.test`, otp: code === '123456' ? '654321' : '123456', newPassword: 'Another@2026' });
      const blocked = await call(handleResetPassword, { identifier: `${tag}@otp.test`, otp: code, newPassword: 'Another@2026' });
      assert.strictEqual(blocked.status, 401, 'dead after 5 wrong tries');
      outbox = [];
      await call(handleForgotPassword, { identifier: `${tag}@otp.test` });
      const fresh = outbox.find((m) => m.via === 'SMS').message.match(/^(\d{6})/)[1];
      await prisma.user.update({ where: { id: temp.id }, data: { mustChangePassword: true } });
      const ok = await call(handleResetPassword, { identifier: `${tag}@otp.test`, otp: fresh, newPassword: 'Another@2026' });
      assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
      const u = await prisma.user.findUnique({ where: { id: temp.id } });
      assert.strictEqual(await comparePassword('Another@2026', u.password), true);
      assert.strictEqual(u.mustChangePassword, false, 'a reset also ends a temporary password');
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    notifications.sendSMSNotification = realSms;
    notifications.sendEmailNotification = realEmail;
    await prisma.platformSetting.update({ where: { id: 'global' }, data: { loginOtp: before?.loginOtp ?? require('@prisma/client').Prisma.DbNull } }).catch(() => {});
    if (!adminMobileBefore) await prisma.user.update({ where: { id: admin.id }, data: { mobile: null } }).catch(() => {});
    await prisma.loginChallenge.deleteMany({ where: { createdAt: { gte: started } } }).catch(() => {});
    await prisma.passwordResetOtp.deleteMany({ where: { userId: temp.id } }).catch(() => {});
    await prisma.refreshToken.deleteMany({ where: { createdAt: { gte: started } } }).catch(() => {});
    await prisma.user.delete({ where: { id: temp.id } }).catch(() => {});
    await prisma.smsLog.deleteMany({ where: { createdAt: { gte: started }, purpose: { in: ['LOGIN_OTP', 'LOGIN_DETAILS', 'PASSWORD_RESET'] } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { createdAt: { gte: started }, OR: [{ action: { in: ['LOGIN_SUCCESS', 'LOGIN_FAILED', 'TEMP_PASSWORD_ISSUED'] } }] } }).catch(() => {});
  }
  console.log('Login OTP, temporary passwords, forgot password by SMS');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
