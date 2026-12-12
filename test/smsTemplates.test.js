/**
 * Ready-made SMS templates (shared/messaging/systemSmsTemplates.js) in the three portals that send SMS:
 *   - the 30 built-in templates are added once; running again adds nothing; each fits one SMS;
 *   - Institute Admin sees school + class templates with its own name in place of {{school}} (not the
 *     platform ones); Staff sees class templates; Super Admin sees the platform notices;
 *   - a message with a [blank] left is refused by all three; a staff class SMS fills {{name}} with each
 *     child's first name.
 * SMS sending is faked (no real SMS); everything made is removed.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { generateAccessToken } = require('../shared');
const { TEMPLATES, syncSystemSmsTemplates, withSchool } = require('../shared/messaging/systemSmsTemplates');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};
const RUN = Date.now().toString(36);

(async () => {
  const realFetch = global.fetch;
  const app = require('../server/app');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  global.fetch = async (url, opts) => (String(url).startsWith(base) ? realFetch(url, opts) : { ok: true, status: 200, json: async () => ({ return: true }), text: async () => 'success | 1 | 1' });
  const call = async (method, path, token, body) => {
    const r = await realFetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const tok = (u, extra = {}) => generateAccessToken({ id: u.id, email: u.email, role: u.role, institutionId: u.institutionId, ...extra });
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true, name: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN', status: 'ACTIVE' } });
  const teacher = await prisma.user.findFirst({ where: { email: 'teacher@dpis-delhi.edu.in' }, include: { staff: true } });
  const sa = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' } });
  const ADM = tok(admin);
  const STAFF = tok(teacher, { staffId: teacher.staff.id });
  const SA = tok(sa, { institutionId: null });
  const since = new Date();

  try {
    await test('30 built-in templates, added once; each fits one SMS', async () => {
      await syncSystemSmsTemplates();
      assert.deepStrictEqual(await syncSystemSmsTemplates(), { created: 0, updated: 0 });
      assert.strictEqual(await prisma.messageTemplate.count({ where: { isSystem: true, channel: 'SMS', category: { in: TEMPLATES.map((t) => t.category) } } }), 30);
      for (const t of TEMPLATES) assert.ok(withSchool(t.body, 'Delhi Public International School').replace('{{name}}', 'Arun Kumar').length <= 160, t.category);
    });

    await test('Institute Admin: school + class templates, with the school name filled in; no platform ones', async () => {
      const r = await call('GET', '/api/v1/admin/templates?channel=SMS', ADM);
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      const cats = r.body.data.map((t) => t.category);
      assert.ok(cats.includes('SCHOOL_HOLIDAY') && cats.includes('CLASS_TEST_TOMORROW'));
      assert.ok(!cats.some((c) => c.startsWith('PLATFORM_')));
      const holiday = r.body.data.find((t) => t.category === 'SCHOOL_HOLIDAY');
      assert.ok(holiday.body.includes(inst.name) && !holiday.body.includes('{{school}}'));
    });

    await test('Staff: class templates only; Super Admin: platform notices only', async () => {
      const s = await call('GET', '/api/v1/staff/sms/templates', STAFF);
      assert.strictEqual(s.status, 200, JSON.stringify(s.body));
      assert.ok(s.body.data.length >= 10 && s.body.data.filter((t) => t.isSystem).every((t) => t.category.startsWith('CLASS_')));
      const p = await call('GET', '/api/v1/super-admin/message-templates', SA);
      assert.strictEqual(p.status, 200, JSON.stringify(p.body));
      assert.strictEqual(p.body.data.length, 8);
      assert.ok(p.body.data.every((t) => t.category.startsWith('PLATFORM_')));
    });

    await test('a [blank] left → refused by all three portals', async () => {
      const msg = 'Dear Parent, school will remain closed on [date]. - DPIS';
      const a = await call('POST', '/api/v1/admin/broadcast/sms', ADM, { recipientGroup: 'staff', message: msg });
      assert.strictEqual(a.status, 400, JSON.stringify(a.body));
      assert.match(a.body.message, /Fill in \[date\]/);
      // the message is checked before the class is (any class id will do)
      const st = await call('POST', '/api/v1/staff/sms/broadcast', STAFF, { sectionId: 'any-class', message: msg });
      assert.strictEqual(st.status, 400);
      assert.match(st.body.message, /Fill in \[date\]/);
      const p = await call('POST', '/api/v1/super-admin/broadcasts', SA, { audiences: ['INSTITUTE_ADMINS'], title: 'Maintenance', message: 'Down on [date]', channels: {} });
      assert.strictEqual(p.status, 400);
      assert.match(p.body.message, /Fill in \[date\]/);
    });

    await test('a staff class SMS fills {{name}} with each child\'s first name', async () => {
      const sections = (await call('GET', '/api/v1/staff/sms/sections', STAFF)).body.data;
      const withKids = sections.find((x) => x.students > 0);
      if (!withKids) { results.push('       (skipped — the teacher has no class with students)'); return; }
      const r = await call('POST', '/api/v1/staff/sms/broadcast', STAFF, { sectionId: withKids.id, message: `Dear Parent, {{name}} did very well today ${RUN}.` });
      if (r.status === 422 || /No parent/.test(r.body.message || '')) { results.push('       (skipped — no parent phone on file in that class)'); return; }
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      const logs = await prisma.smsLog.findMany({ where: { purpose: 'STAFF_BROADCAST', message: { contains: RUN } } });
      assert.ok(logs.length > 0);
      assert.ok(logs.every((l) => !l.message.includes('{{name}}')), 'no {{name}} left');
    });
    await test('{{name}} becomes the child’s first name (brothers / sisters sharing a phone: both)', async () => {
      const { personalize } = require('../Staff_backend/src/controllers/smsController');
      assert.strictEqual(personalize('Dear Parent, {{name}} did well.', ['Arun']), 'Dear Parent, Arun did well.');
      assert.strictEqual(personalize('Dear Parent, {{ name }} did well.', ['Arun', 'Meera']), 'Dear Parent, Arun & Meera did well.');
      assert.strictEqual(personalize('Dear Parent, {{name}} did well.', []), 'Dear Parent, your ward did well.');
    });
  } finally {
    global.fetch = realFetch;
    await prisma.smsLog.deleteMany({ where: { message: { contains: RUN } } });
    await prisma.platformBroadcast?.deleteMany?.({ where: { createdAt: { gte: since }, title: 'Maintenance' } }).catch(() => {});
    server.close();
    await prisma.$disconnect();
    console.log(`smsTemplates\n${results.join('\n')}`);
    process.exit(failures ? 1 : 0);
  }
})();
