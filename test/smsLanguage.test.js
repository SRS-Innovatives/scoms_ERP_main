/**
 * SMS in the family's language — English / Tamil / Hindi (shared/sms/smsLanguage.js) — against the real
 * seeded database, with the simulated SMS gateway (the SMS log keeps the text that would be sent):
 * the school's default and a family's own choice (a parent's choice covers all their children), the
 * absence SMS, the fee reminder (a text the school wrote itself goes as typed), login details, staff
 * always in English, Unicode SMS counted per part against the SMS credits (English unchanged), and
 * the settings endpoints. Everything it creates or changes is put back.
 */
process.env.SMS_API_KEY = 'your-sms-api-key'; // simulated gateway — nothing leaves the machine
const assert = require('assert');
const prisma = require('../shared/database/client');
const L = require('../shared/sms/smsLanguage');
const notifications = require('../shared/utils/notifications');
const { buildTexts } = require('../shared/fees/feeReminders');
const { sendLoginDetails } = require('../shared/auth/tempPassword');
const ctl = require('../shared/sms/smsLanguageController');
const { admitStudentWithinTx } = require('../IntituteAdmin_Backend/src/controllers/studentController');
const { markAttendance } = require('../Staff_backend/src/controllers/attendanceController');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const tag = `sl${Date.now()}`;
const started = new Date();
const made = { students: [], users: [] };
const TAMIL = /[஀-௿]/; const HINDI = /[ऀ-ॿ]/;
const call = (handler, req) => new Promise((resolve) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
  handler(req, res, (error) => resolve({ error, status: error?.statusCode }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true, name: true } });
  const I = inst.id;
  const adminUser = await prisma.user.findFirst({ where: { institutionId: I, role: 'INSTITUTE_ADMIN' }, select: { id: true, role: true, institutionId: true } });
  const teacher = await prisma.staff.findFirst({ where: { institutionId: I, user: { email: 'teacher@dpis-delhi.edu.in' } }, select: { id: true, userId: true, user: { select: { role: true } } } });
  const sec = await prisma.section.findFirst({ where: { semester: { course: { institutionId: I } } }, select: { id: true, classTeacherId: true, semester: { select: { courseId: true } } } });
  const settingsBefore = await prisma.institutionSettings.findUnique({ where: { institutionId: I }, select: { smsLanguage: true, staffAttendanceSmsEnabled: true } });
  const walletBefore = await prisma.institutionSmsWallet.findUnique({ where: { institutionId: I } });
  const logs = (phone) => prisma.smsLog.findMany({ where: { recipientPhone: { contains: phone }, createdAt: { gte: started } }, orderBy: { createdAt: 'asc' } });

  try {
    await prisma.institutionSettings.upsert({ where: { institutionId: I }, update: { smsLanguage: 'EN', staffAttendanceSmsEnabled: true }, create: { institutionId: I, smsLanguage: 'EN' } });
    await prisma.section.update({ where: { id: sec.id }, data: { classTeacherId: teacher.id } });
    const phones = [];
    const admit = async (first) => {
      const phone = `9${String(Date.now()).slice(-8)}${made.students.length}`;
      phones.push(phone);
      const r = await prisma.$transaction((tx) => admitStudentWithinTx(tx, I, adminUser.id, { firstName: first, lastName: tag, email: `${first}.${tag}@sl.test`, dob: '2012-01-01', gender: 'MALE', sectionId: sec.id, courseId: sec.semester.courseId, fatherName: `Dad ${first}`, parentPhone: phone }));
      made.students.push(r.student.id); made.users.push(r.user.id);
      const link = await prisma.parentStudent.findFirst({ where: { studentId: r.student.id }, select: { parent: { select: { id: true, userId: true } } } });
      return { id: r.student.id, userId: r.user.id, phone, parentId: link.parent.id, parentUserId: link.parent.userId };
    };
    const kavin = await admit('Kavin'); const ravi = await admit('Ravi');

    await test('the texts: every message exists in English, Tamil and Hindi; dates as numbers in Tamil / Hindi', async () => {
      for (const k of ['ABSENT', 'ABSENT_REMINDER', 'FEE_REMINDER', 'LOGIN_OTP', 'PASSWORD_RESET', 'LOGIN_DETAILS', 'LOGIN_DETAILS_RESET', 'ADMISSION_TEST']) {
        assert.ok(!TAMIL.test(L.smsText(k, 'EN', {})), `${k} EN`);
        assert.ok(TAMIL.test(L.smsText(k, 'TA', {})), `${k} TA`);
        assert.ok(HINDI.test(L.smsText(k, 'HI', {})), `${k} HI`);
      }
      assert.match(L.smsText('LOGIN_OTP', 'TA', { code: '482913', minutes: 5 }), /^482913 - .*5 நிமிட/);
      assert.strictEqual(L.smsDate(new Date('2026-11-28T06:00:00Z'), 'TA'), '28-11-2026');
      assert.match(L.smsDate(new Date('2026-11-28T06:00:00Z'), 'EN'), /28 Nov 2026/);
      assert.strictEqual(L.smsText('ABSENT', 'XX', { name: 'A' }), L.smsText('ABSENT', 'EN', { name: 'A' }), 'unknown language → English');
    });

    await test('Unicode SMS are counted per part (70 / 67 characters); English stays 1 credit', async () => {
      assert.strictEqual(notifications.smsParts('DPIS: Fee of ₹5,000 for Arun is due on 28 Nov 2026 — please pay “today”.'), 1);
      assert.strictEqual(notifications.isUnicodeSms('வணக்கம்'), true);
      assert.strictEqual(notifications.smsParts('வ'.repeat(70)), 1);
      assert.strictEqual(notifications.smsParts('வ'.repeat(71)), 2);
      assert.strictEqual(notifications.smsParts('क'.repeat(135)), 3);
      const ta = L.smsText('ABSENT', 'TA', { name: 'Kavin Kumar' });
      assert.ok(notifications.smsParts(ta) <= 2, 'the Tamil absence SMS fits in 2 parts');
    });

    await test('which language: the school\'s default, a family\'s own choice, staff always English', async () => {
      assert.strictEqual(await L.languageForStudent(prisma, I, kavin.id), 'EN');
      await prisma.institutionSettings.update({ where: { institutionId: I }, data: { smsLanguage: 'HI' } });
      assert.strictEqual(await L.languageForStudent(prisma, I, kavin.id), 'HI');
      await L.setStudentLanguage(prisma, I, kavin.id, 'TA');
      assert.strictEqual(await L.languageForStudent(prisma, I, kavin.id), 'TA');
      assert.strictEqual(await L.languageForStudent(prisma, I, ravi.id), 'HI');
      assert.strictEqual(await L.languageForUser(prisma, { id: kavin.parentUserId, role: 'PARENT', institutionId: I }), 'TA');
      assert.strictEqual(await L.languageForUser(prisma, { id: kavin.userId, role: 'STUDENT', institutionId: I }), 'TA');
      assert.strictEqual(await L.languageForUser(prisma, adminUser), 'EN');
      assert.strictEqual(await L.languageForUser(prisma, { id: teacher.userId, role: 'TEACHER', institutionId: I }), 'EN');
      await assert.rejects(L.setStudentLanguage(prisma, I, kavin.id, 'FR'), /English, Tamil or Hindi/);
      await prisma.institutionSettings.update({ where: { institutionId: I }, data: { smsLanguage: 'EN' } });
    });

    await test('absence SMS: Kavin\'s family gets Tamil, Ravi\'s (school default English) gets English; credits per part', async () => {
      await prisma.institutionSmsWallet.upsert({ where: { institutionId: I }, update: { balance: 100 }, create: { institutionId: I, balance: 100, totalAllocated: 100 } });
      const me = { id: teacher.userId, staffId: teacher.id, role: teacher.user.role, institutionId: I };
      const r = await call(markAttendance, { body: { sectionId: sec.id, date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), periodNumber: 95, records: [{ studentId: kavin.id, status: 'ABSENT' }, { studentId: ravi.id, status: 'ABSENT' }] }, user: me, institutionId: I });
      assert.strictEqual(r.status, 201, r.error?.message);
      await sleep(1500); // the SMS go in the background
      const [k] = await logs(kavin.phone); const [rv] = await logs(ravi.phone);
      assert.ok(k && TAMIL.test(k.message) && /Kavin/.test(k.message), `Tamil SMS: ${k?.message}`);
      assert.ok(rv && !TAMIL.test(rv.message) && /marked ABSENT/.test(rv.message), `English SMS: ${rv?.message}`);
      const w = await prisma.institutionSmsWallet.findUnique({ where: { institutionId: I } });
      assert.strictEqual(100 - w.balance, notifications.smsParts(k.message) + 1, 'Tamil = its parts, English = 1');
    });

    await test('fee reminder: the standard text in the family\'s language; a text the school wrote itself goes as typed', async () => {
      const a = { student: { firstName: 'Kavin', lastName: tag }, feeStructure: { name: 'Term 2' } };
      const target = { label: null, amount: 5000, dueDate: new Date('2026-11-10T06:00:00Z') };
      const ta = buildTexts({ policy: {}, a, target, days: 18, institution: inst, lang: 'TA' });
      assert.ok(TAMIL.test(ta.smsText) && /10-11-2026 முதல் நிலுவையில்/.test(ta.smsText) && /5,000/.test(ta.smsText), ta.smsText);
      const hi = buildTexts({ policy: {}, a, target, days: 0, institution: inst, lang: 'HI' });
      assert.match(hi.smsText, /आज देय है/);
      const en = buildTexts({ policy: {}, a, target, days: -3, institution: inst, lang: 'EN' });
      assert.match(en.smsText, /is due on 10 Nov 2026/);
      const custom = buildTexts({ policy: { smsMessage: 'Pay {amount} for {name} now' }, a, target, days: 5, institution: inst, lang: 'TA' });
      assert.match(custom.smsText, /^Pay ₹5,000 for Kavin/);
      assert.ok(!TAMIL.test(ta.message), 'the in-app message is unchanged (English)');
    });

    await test('login details: a parent in the family\'s language (password hidden in the log); staff in English', async () => {
      const p = await sendLoginDetails({ phone: kavin.phone, institutionId: I, institutionName: inst.name, name: 'Dad', loginId: 'P123', password: 'Zq9#kLm2', role: 'PARENT', studentId: kavin.id });
      assert.strictEqual(p.sms, true);
      const log = (await logs(kavin.phone)).pop();
      assert.ok(TAMIL.test(log.message) && /P123/.test(log.message) && !/Zq9#kLm2/.test(log.message), log.message);
      const s = await sendLoginDetails({ phone: '9000000001', institutionId: I, institutionName: inst.name, name: 'T', loginId: 'EMP1', password: 'Aa1#bbbbb', role: 'TEACHER' });
      assert.strictEqual(s.sms, true);
      const slog = (await logs('9000000001')).pop();
      assert.ok(!TAMIL.test(slog.message) && /Staff login/.test(slog.message), slog.message);
    });

    await test('Student portal: a parent\'s choice covers all their children; the student\'s own choice; default again', async () => {
      // make Ravi Kavin's sibling (same parent) for this test
      await prisma.parentStudent.create({ data: { parentId: kavin.parentId, studentId: ravi.id } });
      const parentReq = { user: { id: kavin.parentUserId, role: 'PARENT', studentId: kavin.id }, institutionId: I };
      const set = await call(ctl.family.set, { ...parentReq, body: { smsLanguage: 'HI' } });
      assert.strictEqual(set.status, 200, set.error?.message);
      assert.strictEqual(set.body.data.students, 2);
      assert.deepStrictEqual((await prisma.student.findMany({ where: { id: { in: [kavin.id, ravi.id] } }, select: { smsLanguage: true } })).map((s) => s.smsLanguage), ['HI', 'HI']);
      const got = await call(ctl.family.get, parentReq);
      assert.deepStrictEqual([got.body.data.smsLanguage, got.body.data.effective, got.body.data.options.length], ['HI', 'HI', 3]);
      const back = await call(ctl.family.set, { ...parentReq, body: { smsLanguage: null } });
      assert.strictEqual(back.body.data.effective, 'EN', 'back to the school default');
      const bad = await call(ctl.family.set, { ...parentReq, body: { smsLanguage: 'XX' } });
      assert.strictEqual(bad.status, 400);
      const staff = await call(ctl.family.get, { user: { id: teacher.userId, role: 'TEACHER' }, institutionId: I });
      assert.strictEqual(staff.status, 403);
    });

    await test('Institute Admin: the school default (with samples and cost), one family\'s choice, only this school\'s students', async () => {
      const g = await call(ctl.school.get, { institutionId: I });
      assert.strictEqual(g.body.data.options.length, 3);
      assert.ok(g.body.data.options.find((o) => o.code === 'TA').partsPerSms >= 2);
      assert.strictEqual(g.body.data.options.find((o) => o.code === 'EN').partsPerSms, 1);
      const s = await call(ctl.school.set, { institutionId: I, body: { smsLanguage: 'TA' } });
      assert.strictEqual(s.status, 200);
      assert.strictEqual(await L.schoolLanguage(prisma, I), 'TA');
      assert.strictEqual((await call(ctl.school.set, { institutionId: I, body: { smsLanguage: 'FR' } })).status, 400);
      const one = await call(ctl.school.setStudent, { institutionId: I, params: { studentId: ravi.id }, body: { smsLanguage: 'HI' } });
      assert.strictEqual(one.body.data.effective, 'HI');
      const other = await prisma.institution.findFirst({ where: { NOT: { id: I } }, select: { id: true } });
      if (other) assert.strictEqual((await call(ctl.school.setStudent, { institutionId: other.id, params: { studentId: ravi.id }, body: { smsLanguage: 'TA' } })).status, 404);
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    await prisma.attendanceSession.deleteMany({ where: { sectionId: sec.id, periodNumber: 95, createdAt: { gte: started } } }).catch(() => {});
    await prisma.smsLog.deleteMany({ where: { createdAt: { gte: started } } }).catch(() => {});
    await prisma.notification.deleteMany({ where: { userId: { in: made.users }, createdAt: { gte: started } } }).catch(() => {});
    if (walletBefore) await prisma.institutionSmsWallet.update({ where: { institutionId: I }, data: { balance: walletBefore.balance, totalUsed: walletBefore.totalUsed, totalAllocated: walletBefore.totalAllocated } }).catch(() => {});
    else await prisma.institutionSmsWallet.deleteMany({ where: { institutionId: I } }).catch(() => {});
    await prisma.institutionSettings.update({ where: { institutionId: I }, data: { smsLanguage: settingsBefore?.smsLanguage || 'EN', staffAttendanceSmsEnabled: settingsBefore?.staffAttendanceSmsEnabled ?? true } }).catch(() => {});
    await prisma.section.update({ where: { id: sec.id }, data: { classTeacherId: sec.classTeacherId } }).catch(() => {});
    const links = await prisma.parentStudent.findMany({ where: { studentId: { in: made.students } }, select: { parentId: true, parent: { select: { userId: true } } } }).catch(() => []);
    await prisma.parentStudent.deleteMany({ where: { studentId: { in: made.students } } }).catch(() => {});
    await prisma.student.deleteMany({ where: { id: { in: made.students } } }).catch(() => {});
    await prisma.parent.deleteMany({ where: { id: { in: [...new Set(links.map((l) => l.parentId))] } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [...made.users, ...links.map((l) => l.parent.userId)] } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { entityId: { in: made.students } } }).catch(() => {});
  }
  console.log('SMS language (English / Tamil / Hindi)');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
