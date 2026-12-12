/**
 * Online Meetings (shared/meetings, optional module `online_meetings`):
 *   - off unless the Super Admin switches it on — also for a school with the "every module" default;
 *   - a teacher schedules a whole-class or a one-parent meeting only for their own classes; parents are told;
 *   - a parent sees the meetings of their children (class + their own), joins only those, only near the time;
 *     a student login sees none; another school's meeting is not found;
 *   - join is recorded once per person (count goes up), attendance lists the families;
 *   - reschedule / cancel; the 15-minutes-before reminder goes out once;
 *   - the parent list costs the same few queries for 1 or many meetings.
 * Uses the demo school (its module list, Arun's class teacher are put back); everything made is removed.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { generateAccessToken } = require('../shared');
const svc = require('../shared/meetings/meetingService');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};
const RUN = Date.now().toString(36);
const inMin = (m) => new Date(Date.now() + m * 60_000).toISOString();

(async () => {
  const app = require('../server/app');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    const r = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const tok = (u, extra = {}) => generateAccessToken({ id: u.id, email: u.email, role: u.role, institutionId: u.institutionId, ...extra });

  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true, modules: true } });
  const arun = await prisma.student.findFirst({ where: { institutionId: inst.id, firstName: 'Arun' }, select: { id: true, sectionId: true, userId: true, user: { select: { email: true, role: true } } } });
  const section = await prisma.section.findUnique({ where: { id: arun.sectionId }, select: { id: true, classTeacherId: true } });
  const teacher = await prisma.user.findFirst({ where: { email: 'teacher@dpis-delhi.edu.in' }, include: { staff: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN', status: 'ACTIVE' } });
  // a parent login for Arun, made for this test
  const parentUser = await prisma.user.create({ data: { institutionId: inst.id, email: `meet.parent.${RUN}@example.com`, password: 'x', role: 'PARENT', status: 'ACTIVE' } });
  const parent = await prisma.parent.create({ data: { userId: parentUser.id, fatherName: `Meet ${RUN}`, fatherPhone: '9000011111' } });
  await prisma.parentStudent.create({ data: { parentId: parent.id, studentId: arun.id, relation: 'FATHER' } });

  const TEACH = tok(teacher, { staffId: teacher.staff.id });
  const PAR = tok(parentUser, { parentId: parent.id });
  const STU = tok({ id: arun.userId, email: arun.user.email, role: 'STUDENT', institutionId: inst.id }, { studentId: arun.id });
  const ADM = tok(admin);
  const since = new Date();
  const meetingIds = [];

  try {
    await test('off by default — even for a school with the "every module" default', async () => {
      await prisma.institution.update({ where: { id: inst.id }, data: { modules: null } });
      const r = await call('GET', '/api/v1/staff/meetings', TEACH);
      assert.strictEqual(r.status, 422, JSON.stringify(r.body));
      assert.match(r.body.message, /not enabled for your institution/);
    });

    // switch it on (the school's list + this module) and make the teacher Arun's class teacher
    const { OPTIONAL_MODULE_KEYS } = require('../shared/constants/institutionModules');
    await prisma.institution.update({ where: { id: inst.id }, data: { modules: [...OPTIONAL_MODULE_KEYS] } });
    await prisma.section.update({ where: { id: section.id }, data: { classTeacherId: teacher.staff.id } });

    let classMeeting;
    let parentMeeting;
    await test('a teacher schedules a whole-class and a one-parent meeting for their class; parents are told', async () => {
      const opts = await call('GET', '/api/v1/staff/meetings/options', TEACH);
      assert.strictEqual(opts.status, 200, JSON.stringify(opts.body));
      assert.ok(opts.body.data.classes.some((c) => c.id === section.id));
      let r = await call('POST', '/api/v1/staff/meetings', TEACH, { kind: 'CLASS', sectionId: section.id, title: `Term review ${RUN}`, scheduledAt: inMin(5), durationMins: 30 });
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      classMeeting = r.body.data.meeting;
      meetingIds.push(classMeeting.id);
      assert.ok(r.body.data.parentsTold >= 1);
      assert.strictEqual(classMeeting.state, 'UPCOMING');
      r = await call('POST', '/api/v1/staff/meetings', TEACH, { kind: 'PARENT', studentId: arun.id, title: `About Arun ${RUN}`, scheduledAt: inMin(2 * 24 * 60), provider: 'LINK', externalUrl: 'https://meet.google.com/abc-defg-hij' });
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      parentMeeting = r.body.data.meeting;
      meetingIds.push(parentMeeting.id);
      assert.strictEqual(parentMeeting.invitedFamilies, 1);
      const told = await prisma.notification.count({ where: { userId: parentUser.id, type: 'MEETING', createdAt: { gte: since } } });
      assert.ok(told >= 2, `parent told ${told}`);
    });

    await test('rules: own classes only, a time in the future, a real meeting link', async () => {
      const other = await prisma.section.findFirst({ where: { id: { not: section.id }, semester: { course: { institutionId: inst.id } }, classTeacherId: { not: teacher.staff.id } }, select: { id: true } });
      if (other) {
        const r = await call('POST', '/api/v1/staff/meetings', TEACH, { kind: 'CLASS', sectionId: other.id, title: 'x', scheduledAt: inMin(60) });
        assert.strictEqual(r.status, 403, JSON.stringify(r.body));
      }
      let r = await call('POST', '/api/v1/staff/meetings', TEACH, { kind: 'CLASS', sectionId: section.id, title: 'x', scheduledAt: inMin(-60) });
      assert.strictEqual(r.status, 400);
      r = await call('POST', '/api/v1/staff/meetings', TEACH, { kind: 'CLASS', sectionId: section.id, title: 'x', scheduledAt: inMin(60), provider: 'LINK', externalUrl: 'https://evil.example.com/x' });
      assert.strictEqual(r.status, 400);
      assert.match(r.body.message, /Google Meet, Zoom/);
    });

    await test('the parent sees both meetings for Arun; a student login sees none', async () => {
      const r = await call('GET', '/api/v1/student/meetings', PAR);
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      const ids = r.body.data.upcoming.map((m) => m.id);
      assert.ok(ids.includes(classMeeting.id) && ids.includes(parentMeeting.id));
      assert.deepStrictEqual(r.body.data.upcoming.find((m) => m.id === classMeeting.id).forChildren, ['Arun']);
      const s = await call('GET', '/api/v1/student/meetings', STU);
      assert.strictEqual(s.status, 200);
      assert.deepStrictEqual(s.body.data.upcoming, []);
      const j = await call('POST', `/api/v1/student/meetings/${classMeeting.id}/join`, STU);
      assert.strictEqual(j.status, 403);
    });

    await test('join: open from 10 minutes before; recorded once per person; a far meeting says when it opens', async () => {
      let r = await call('POST', `/api/v1/student/meetings/${classMeeting.id}/join`, PAR);
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.match(r.body.data.url, /^https:\/\/meet\.jit\.si\/scoms-[0-9a-f]{32}#userInfo\.displayName=%22Parent%20of%20Arun%22$/);
      await call('POST', `/api/v1/student/meetings/${classMeeting.id}/join`, PAR);
      const row = await prisma.onlineMeetingJoin.findUnique({ where: { meetingId_userId: { meetingId: classMeeting.id, userId: parentUser.id } } });
      assert.deepStrictEqual([row.joinCount, row.studentId], [2, arun.id]);
      r = await call('POST', `/api/v1/student/meetings/${parentMeeting.id}/join`, PAR);
      assert.strictEqual(r.status, 400);
      assert.match(r.body.message, /You can join from/);
      const t = await call('POST', `/api/v1/staff/meetings/${classMeeting.id}/join`, TEACH);
      assert.strictEqual(t.status, 200);
    });

    await test('attendance: Arun\'s family joined; the list counts 1 parent', async () => {
      const r = await call('GET', `/api/v1/staff/meetings/${classMeeting.id}/attendance`, TEACH);
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.ok(r.body.data.families.find((f) => f.studentId === arun.id).joined);
      assert.strictEqual(r.body.data.staffJoined, 1);
      const list = await call('GET', '/api/v1/staff/meetings', TEACH);
      assert.strictEqual(list.body.data.upcoming.find((m) => m.id === classMeeting.id).joinedParents, 1);
      const adm = await call('GET', `/api/v1/admin/meetings?sectionId=${section.id}`, ADM);
      assert.strictEqual(adm.status, 200, JSON.stringify(adm.body));
      assert.ok(adm.body.data.upcoming.some((m) => m.id === classMeeting.id));
    });

    await test('another school\'s meeting is not found', async () => {
      const other = await prisma.institution.findFirst({ where: { id: { not: inst.id } }, select: { id: true } });
      await assert.rejects(svc.joinMeeting(prisma, { institutionId: other.id, user: { ...parentUser, parentId: parent.id }, id: classMeeting.id }), /not found/);
    });

    await test('the 15-minutes-before reminder goes out once', async () => {
      const first = await svc.sendDueReminders(prisma);
      assert.ok(first.sent >= 1);
      const again = await svc.sendDueReminders(prisma);
      assert.strictEqual((await prisma.onlineMeeting.findUnique({ where: { id: classMeeting.id } })).reminderSentAt !== null, true);
      assert.ok(again.due === 0 || again.sent === 0);
    });

    await test('reschedule tells the parents and re-arms the reminder; cancel closes Join', async () => {
      const r = await call('PATCH', `/api/v1/staff/meetings/${classMeeting.id}`, TEACH, { scheduledAt: inMin(90) });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual((await prisma.onlineMeeting.findUnique({ where: { id: classMeeting.id } })).reminderSentAt, null);
      const c = await call('POST', `/api/v1/staff/meetings/${classMeeting.id}/cancel`, TEACH, { reason: 'Teacher on leave' });
      assert.strictEqual(c.body.data.state, 'CANCELLED');
      const j = await call('POST', `/api/v1/student/meetings/${classMeeting.id}/join`, PAR);
      assert.strictEqual(j.status, 400);
      assert.match(j.body.message, /cancelled/);
      const told = await prisma.notification.findMany({ where: { userId: parentUser.id, type: 'MEETING', createdAt: { gte: since } }, select: { title: true } });
      assert.ok(told.some((n) => n.title === 'Meeting time changed') && told.some((n) => n.title === 'Meeting cancelled'));
    });

    await test('the parent list costs the same number of queries for 2 or 12 meetings', async () => {
      const count = async () => {
        let n = 0;
        const counted = new Proxy(prisma, {
          get(target, model) {
            const m = target[model];
            if (!m || typeof m !== 'object') return m;
            return new Proxy(m, { get(mt, fn) { const f = mt[fn]; return typeof f === 'function' ? (...a) => { n += 1; return f.apply(mt, a); } : f; } });
          },
        });
        await svc.listForParent(counted, inst.id, { ...parentUser, parentId: parent.id });
        return n;
      };
      const before = await count();
      for (let i = 0; i < 10; i += 1) {
        const m = await prisma.onlineMeeting.create({ data: { institutionId: inst.id, kind: 'CLASS', title: `Bulk ${RUN} ${i}`, sectionId: section.id, createdById: teacher.id, hostStaffId: teacher.staff.id, scheduledAt: new Date(Date.now() + (i + 1) * 86_400_000), roomName: `scoms-test-${RUN}-${i}` } });
        meetingIds.push(m.id);
      }
      assert.strictEqual(await count(), before, 'no extra query per meeting');
      assert.ok(before <= 6, `${before} queries`);
    });
  } finally {
    await prisma.onlineMeeting.deleteMany({ where: { id: { in: meetingIds } } });
    await prisma.notification.deleteMany({ where: { type: 'MEETING', createdAt: { gte: since } } });
    await prisma.smsLog.deleteMany({ where: { purpose: 'MEETING', createdAt: { gte: since } } });
    await prisma.parentStudent.deleteMany({ where: { parentId: parent.id } });
    await prisma.parent.delete({ where: { id: parent.id } });
    await prisma.user.delete({ where: { id: parentUser.id } });
    await prisma.institution.update({ where: { id: inst.id }, data: { modules: inst.modules ?? null } });
    await prisma.section.update({ where: { id: section.id }, data: { classTeacherId: section.classTeacherId } });
    server.close();
    await prisma.$disconnect();
    console.log(`onlineMeetings\n${results.join('\n')}`);
    process.exit(failures ? 1 : 0);
  }
})();
