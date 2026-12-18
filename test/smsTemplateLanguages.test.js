/**
 * Ready-made parent SMS in Tamil and Hindi (shared/messaging/smsTemplateLanguages.js):
 *   - every school / class template has Tamil + Hindi with the same [blanks], {{name}} and {{school}};
 *     the Super Admin's platform notices stay English;
 *   - a blank left empty, a school template from the Staff portal, an unknown language → refused;
 *   - the template lists carry the translations ({{school}} filled);
 *   - "each family's own language": a Tamil family gets Tamil, the rest English; forcing Hindi overrides it;
 *     the estimate counts people + credits per language (Tamil / Hindi = more than 1 credit);
 *   - a class SMS from the Staff portal goes in each family's language, {{name}} + blanks filled, nothing left.
 * SMS sending is faked (no real SMS); the wallet, the family languages and every log made are put back / removed.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { generateAccessToken } = require('../shared');
const langs = require('../shared/messaging/smsTemplateLanguages');
const { TEMPLATES, blanksIn } = require('../shared/messaging/systemSmsTemplates');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};
const RUN = Date.now().toString(36);
const TAMIL = /[஀-௿]/;
const HINDI = /[ऀ-ॿ]/;

(async () => {
  const realFetch = global.fetch;
  const app = require('../server/app');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  // no real SMS: every gateway call answers "sent"
  global.fetch = async (url, opts) => (String(url).startsWith(base) ? realFetch(url, opts) : { ok: true, status: 200, json: async () => ({ return: true }), text: async () => 'success | 1 | 1' });
  const call = async (method, path, token, body) => {
    const r = await realFetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const tok = (u, extra = {}) => generateAccessToken({ id: u.id, email: u.email, role: u.role, institutionId: u.institutionId, ...extra });
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true, name: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN', status: 'ACTIVE' } });
  const teacher = await prisma.user.findFirst({ where: { email: 'teacher@dpis-delhi.edu.in' }, include: { staff: true } });
  const ADM = tok(admin);
  const STAFF = tok(teacher, { staffId: teacher.staff.id });
  const walletBefore = await prisma.institutionSmsWallet.findUnique({ where: { institutionId: inst.id } });
  const since = new Date();

  // the teacher teaches Arun's class (a subject mapping made for the test) and Arun has a parent phone
  const arun = await prisma.student.findFirst({ where: { institutionId: inst.id, firstName: 'Arun' }, select: { id: true, sectionId: true } });
  const subject = await prisma.subject.create({ data: { institutionId: inst.id, code: `LANG-${RUN}`, name: `Lang test ${RUN}` } });
  const mapping = await prisma.subjectTeacherMapping.create({ data: { subjectId: subject.id, staffId: teacher.staff.id, sectionId: arun.sectionId } });
  const pUser = await prisma.user.create({ data: { institutionId: inst.id, email: `lang.parent.${RUN}@example.com`, password: 'x', role: 'PARENT', status: 'ACTIVE' } });
  const parent = await prisma.parent.create({ data: { userId: pUser.id, fatherName: `Lang ${RUN}`, fatherPhone: '9000033333' } });
  const hadParent = await prisma.parentStudent.count({ where: { studentId: arun.id } });
  if (!hadParent) await prisma.parentStudent.create({ data: { parentId: parent.id, studentId: arun.id, relation: 'FATHER' } });

  // a class of the teacher's with a parent phone; one family there set to Tamil for the test
  const { getTaughtSectionIds } = require('../shared/academic/taughtSections');
  const sectionIds = await getTaughtSectionIds(teacher.staff.id);
  const kids = await prisma.student.findMany({
    where: { sectionId: { in: sectionIds }, status: 'ACTIVE', parents: { some: { parent: { OR: [{ fatherPhone: { not: null } }, { motherPhone: { not: null } }] } } } },
    select: { id: true, firstName: true, sectionId: true, courseId: true, smsLanguage: true },
    take: 50,
  });
  const tamilKid = kids.find((k) => k.id === arun.id) || kids[0];
  const langBefore = new Map(kids.map((k) => [k.id, k.smsLanguage]));
  const settingsBefore = await prisma.institutionSettings.findUnique({ where: { institutionId: inst.id }, select: { smsLanguage: true } });

  try {
    await test('every school / class template has Tamil + Hindi with the same blanks, {{name}} and {{school}}', async () => {
      for (const t of TEMPLATES) {
        const tr = langs.TRANSLATIONS[t.category];
        if (t.category.startsWith('PLATFORM_')) { assert.ok(!tr, `${t.category} stays English`); continue; }
        assert.ok(tr?.TA && tr?.HI, `${t.category} translated`);
        const en = [...new Set(blanksIn(t.body))].sort().join();
        for (const k of ['TA', 'HI']) {
          assert.strictEqual([...new Set(blanksIn(tr[k]))].sort().join(), en, `${t.category} ${k} blanks`);
          assert.strictEqual(tr[k].includes('{{name}}'), t.body.includes('{{name}}'), `${t.category} ${k} {{name}}`);
          assert.strictEqual(tr[k].includes('{{school}}'), t.body.includes('{{school}}'), `${t.category} ${k} {{school}}`);
          assert.ok((k === 'TA' ? TAMIL : HINDI).test(tr[k]), `${t.category} ${k} script`);
        }
      }
    });

    await test('a blank left, a school template from Staff, an unknown language → refused', async () => {
      assert.throws(() => langs.readTemplateRequest({ category: 'SCHOOL_HOLIDAY', blanks: { date: '25-12-2026' } }, { portal: 'ADMIN' }), /Fill in \[occasion\], \[reopening date\]/);
      assert.throws(() => langs.readTemplateRequest({ category: 'SCHOOL_HOLIDAY', blanks: {} }, { portal: 'STAFF' }), /ready-made/);
      assert.throws(() => langs.readTemplateRequest({ category: 'CLASS_ABSENT_CALL', blanks: { date: 'x' }, language: 'FR' }, { portal: 'STAFF' }), /Language/);
      assert.throws(() => langs.readTemplateRequest({ category: 'CLASS_ABSENT_CALL', blanks: { date: '[x]' } }, { portal: 'STAFF' }), /brackets/);
      const r = await call('POST', '/api/v1/staff/sms/broadcast', STAFF, { sectionId: sectionIds[0] || 'x', template: { category: 'CLASS_ABSENT_CALL', blanks: {} } });
      assert.strictEqual(r.status, 400, JSON.stringify(r.body));
    });

    await test('the template lists carry Tamil + Hindi with the school name', async () => {
      const a = await call('GET', '/api/v1/admin/templates?channel=SMS', ADM);
      const hol = a.body.data.find((t) => t.isSystem && t.category === 'SCHOOL_HOLIDAY');
      assert.ok(hol.translations.TA.includes(inst.name) && TAMIL.test(hol.translations.TA));
      const s = await call('GET', '/api/v1/staff/sms/templates', STAFF);
      const cls = s.body.data.find((t) => t.isSystem && t.category === 'CLASS_ABSENT_CALL');
      assert.ok(HINDI.test(cls.translations.HI));
    });

    if (!tamilKid) {
      results.push('       (skipped the sending tests — the teacher has no class with a parent phone)');
    } else {
      await prisma.institutionSettings.upsert({ where: { institutionId: inst.id }, update: { smsLanguage: 'EN' }, create: { institutionId: inst.id, smsLanguage: 'EN' } });
      await prisma.student.updateMany({ where: { id: { in: kids.map((k) => k.id) } }, data: { smsLanguage: null } });
      await prisma.student.update({ where: { id: tamilKid.id }, data: { smsLanguage: 'TA' } });
      const blanks = { date: `25-12-${RUN}` };

      await test('admin estimate: each family in their own language, credits per language; forcing Hindi overrides', async () => {
        const body = { recipientGroup: 'course', courseId: tamilKid.courseId, template: { category: 'CLASS_ABSENT_CALL', blanks, language: 'FAMILY' } };
        const e = await call('POST', '/api/v1/admin/broadcast/sms/estimate', ADM, body);
        assert.strictEqual(e.status, 200, JSON.stringify(e.body));
        const est = e.body.data;
        assert.ok(est.byLanguage.TA?.people >= 1, JSON.stringify(est.byLanguage));
        assert.ok(est.byLanguage.TA.credits > est.byLanguage.TA.people, 'Tamil costs more than 1 credit');
        assert.ok(TAMIL.test(est.sample.TA) && est.sample.TA.includes(blanks.date) && !est.sample.TA.includes('['), est.sample.TA);
        assert.ok(!est.sample.TA.includes('{{'), 'name + school filled');
        const hi = await call('POST', '/api/v1/admin/broadcast/sms/estimate', ADM, { ...body, template: { ...body.template, language: 'HI' } });
        assert.deepStrictEqual(Object.keys(hi.body.data.byLanguage), ['HI']);
      });

      await test('staff class SMS goes in each family’s language — Tamil for the Tamil family, English for the rest', async () => {
        const e = await call('POST', '/api/v1/staff/sms/estimate', STAFF, { sectionId: tamilKid.sectionId, template: { category: 'CLASS_ABSENT_CALL', blanks, language: 'FAMILY' } });
        assert.strictEqual(e.status, 200, JSON.stringify(e.body));
        const r = await call('POST', '/api/v1/staff/sms/broadcast', STAFF, { sectionId: tamilKid.sectionId, template: { category: 'CLASS_ABSENT_CALL', blanks, language: 'FAMILY' } });
        assert.strictEqual(r.status, 200, JSON.stringify(r.body));
        const logs = await prisma.smsLog.findMany({ where: { purpose: 'STAFF_BROADCAST', createdAt: { gte: since }, message: { contains: blanks.date } }, select: { message: true } });
        assert.strictEqual(logs.length, e.body.data.recipients, 'one SMS per phone, as estimated');
        const tamil = logs.filter((l) => TAMIL.test(l.message));
        assert.ok(tamil.length >= 1, 'the Tamil family got Tamil');
        assert.ok(tamil.some((l) => l.message.includes(tamilKid.firstName)), '{{name}} filled');
        assert.ok(logs.every((l) => !/\[|\{\{/.test(l.message)), 'no blank or placeholder left');
        assert.strictEqual(logs.length - tamil.length, e.body.data.byLanguage.EN?.people || 0, 'the rest in English');
      });
    }
  } finally {
    global.fetch = realFetch;
    await prisma.subjectTeacherMapping.delete({ where: { id: mapping.id } }).catch(() => {});
    await prisma.subject.delete({ where: { id: subject.id } }).catch(() => {});
    await prisma.parentStudent.deleteMany({ where: { parentId: parent.id } });
    await prisma.parent.delete({ where: { id: parent.id } }).catch(() => {});
    await prisma.user.delete({ where: { id: pUser.id } }).catch(() => {});
    await prisma.smsLog.deleteMany({ where: { createdAt: { gte: since }, message: { contains: RUN } } });
    for (const [id, l] of langBefore) await prisma.student.update({ where: { id }, data: { smsLanguage: l } }).catch(() => {});
    if (settingsBefore) await prisma.institutionSettings.update({ where: { institutionId: inst.id }, data: { smsLanguage: settingsBefore.smsLanguage } });
    else if (tamilKid) await prisma.institutionSettings.deleteMany({ where: { institutionId: inst.id } });
    if (walletBefore) await prisma.institutionSmsWallet.update({ where: { institutionId: inst.id }, data: { balance: walletBefore.balance, totalUsed: walletBefore.totalUsed, totalAllocated: walletBefore.totalAllocated } }).catch(() => {});
    server.close();
    await prisma.$disconnect();
    console.log(`smsTemplateLanguages\n${results.join('\n')}`);
    process.exit(failures ? 1 : 0);
  }
})();
