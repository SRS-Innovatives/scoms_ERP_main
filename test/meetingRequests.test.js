/**
 * Parents asking for a meeting (shared/meetings/meetingRequestService.js, module online_meetings):
 *   - the form lists the class teacher + the class's teachers and the off days ahead;
 *   - a parent asks; a Sunday / holiday time is refused; the same teacher twice is refused; at most 3 waiting;
 *   - the teacher sees it (badge count), another teacher can't answer it, another school can't see it;
 *   - accept → a PARENT meeting hosted by the teacher, the parent sees it; a second accept is refused;
 *   - decline needs a reason, the parent sees it; a parent can cancel a waiting request;
 *   - a request whose times passed expires (job) and the parent is told;
 *   - the school switch off → asking is refused; module off → 422.
 * Uses the demo school (modules, Arun's class teacher and the school setting are put back); everything made is removed.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { generateAccessToken } = require('../shared');
const svc = require('../shared/meetings/meetingRequestService');
const { offDaysBetween } = require('../shared/academic/offDays');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};
const RUN = Date.now().toString(36);
const ymd = (d) => d.toISOString().slice(0, 10);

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
  const settings = await prisma.institutionSettings.findUnique({ where: { institutionId: inst.id }, select: { parentMeetingRequests: true } });
  const arun = await prisma.student.findFirst({ where: { institutionId: inst.id, firstName: 'Arun' }, select: { id: true, sectionId: true } });
  const section = await prisma.section.findUnique({ where: { id: arun.sectionId }, select: { id: true, classTeacherId: true } });
  const teacher = await prisma.user.findFirst({ where: { email: 'teacher@dpis-delhi.edu.in' }, include: { staff: true } });
  const otherTeacher = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'TEACHER', status: 'ACTIVE', id: { not: teacher.id }, staff: { isNot: null } }, include: { staff: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN', status: 'ACTIVE' } });
  const otherAdmin = await prisma.user.findFirst({ where: { institutionId: { not: inst.id }, role: 'INSTITUTE_ADMIN', status: 'ACTIVE' } });
  const parentUser = await prisma.user.create({ data: { institutionId: inst.id, email: `req.parent.${RUN}@example.com`, password: 'x', role: 'PARENT', status: 'ACTIVE' } });
  const parent = await prisma.parent.create({ data: { userId: parentUser.id, fatherName: `Req ${RUN}`, fatherPhone: '9000022222' } });
  await prisma.parentStudent.create({ data: { parentId: parent.id, studentId: arun.id, relation: 'FATHER' } });

  const TEACH = tok(teacher, { staffId: teacher.staff.id });
  const OTHER = otherTeacher ? tok(otherTeacher, { staffId: otherTeacher.staff.id }) : null;
  const PAR = tok(parentUser, { parentId: parent.id, studentId: arun.id });
  const ADM = tok(admin);
  const since = new Date();

  // school days ahead (not Sunday / holiday), 10:00 / 11:00 India time
  const off = await offDaysBetween(prisma, inst.id, ymd(new Date(Date.now() + 2 * 86_400_000)), ymd(new Date(Date.now() + 40 * 86_400_000)));
  const days = [];
  for (let i = 2; days.length < 4 && i < 40; i += 1) { const d = ymd(new Date(Date.now() + i * 86_400_000)); if (!off.has(d)) days.push(d); }
  const at = (d, h = 10) => `${d}T${String(h - 5).padStart(2, '0')}:30:00.000Z`; // h:00 IST
  const sunday = [...off.entries()].find(([, label]) => label === 'Sunday')?.[0];

  try {
    const { OPTIONAL_MODULE_KEYS } = require('../shared/constants/institutionModules');
    await prisma.institution.update({ where: { id: inst.id }, data: { modules: [...OPTIONAL_MODULE_KEYS] } });
    await prisma.section.update({ where: { id: section.id }, data: { classTeacherId: teacher.staff.id } });
    await svc.setRequestsEnabled(prisma, inst.id, true);

    await test('the form: class teacher first, off days ahead', async () => {
      const r = await call('GET', '/api/v1/student/meetings/request-form', PAR);
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(r.body.data.enabled, true);
      assert.strictEqual(r.body.data.teachers[0].id, teacher.staff.id);
      assert.strictEqual(r.body.data.teachers[0].classTeacher, true);
      assert.ok(r.body.data.offDays.some((o) => o.label === 'Sunday'));
    });

    let req1;
    await test('a parent asks; a Sunday is refused; the same teacher twice is refused', async () => {
      if (sunday) {
        const bad = await call('POST', '/api/v1/student/meetings/requests', PAR, { staffId: teacher.staff.id, topic: 'STUDIES', preferredTimes: [at(sunday)] });
        assert.strictEqual(bad.status, 400, JSON.stringify(bad.body));
        assert.match(bad.body.message, /holiday/);
      }
      const r = await call('POST', '/api/v1/student/meetings/requests', PAR, { staffId: teacher.staff.id, topic: 'STUDIES', message: `Maths marks ${RUN}`, preferredTimes: [at(days[1]), at(days[0])] });
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      req1 = r.body.data;
      assert.strictEqual(req1.status, 'WAITING');
      assert.strictEqual(new Date(req1.preferredTimes[0]).toISOString(), at(days[0]), 'times sorted');
      assert.strictEqual(req1.parent, undefined, 'the parent view has no parent block');
      const again = await call('POST', '/api/v1/student/meetings/requests', PAR, { staffId: teacher.staff.id, topic: 'FEES', preferredTimes: [at(days[2])] });
      assert.strictEqual(again.status, 400);
      assert.match(again.body.message, /already have a request waiting/);
      const notTheirs = await call('POST', '/api/v1/student/meetings/requests', PAR, { staffId: '00000000-0000-0000-0000-000000000000', topic: 'FEES', preferredTimes: [at(days[2])] });
      assert.strictEqual(notTheirs.status, 400);
    });

    await test('the teacher sees it with a badge; another teacher cannot answer; another school cannot see it', async () => {
      const c = await call('GET', '/api/v1/staff/meetings/requests/count', TEACH);
      assert.strictEqual(c.status, 200, JSON.stringify(c.body));
      assert.ok(c.body.data.waiting >= 1);
      const l = await call('GET', '/api/v1/staff/meetings/requests', TEACH);
      const mine = l.body.data.waiting.find((x) => x.id === req1.id);
      assert.ok(mine);
      assert.match(mine.parent.name, new RegExp(RUN));
      const note = await prisma.notification.findFirst({ where: { userId: teacher.id, createdAt: { gte: since }, title: 'A parent asked for a meeting' } });
      assert.ok(note, 'teacher notified');
      if (OTHER) {
        const o = await call('POST', `/api/v1/staff/meetings/requests/${req1.id}/accept`, OTHER, { slot: 1 });
        assert.strictEqual(o.status, 403, JSON.stringify(o.body));
      }
      if (otherAdmin) {
        const x = await call('POST', `/api/v1/admin/meetings/requests/${req1.id}/accept`, tok(otherAdmin), { slot: 1 });
        assert.ok([404, 422].includes(x.status), `${x.status}`);
      }
    });

    let meetingId;
    await test('accept → a one-parent meeting hosted by the teacher; the parent sees it; twice is refused', async () => {
      const r = await call('POST', `/api/v1/staff/meetings/requests/${req1.id}/accept`, TEACH, { slot: 2, durationMins: 20 });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(r.body.data.status, 'ACCEPTED');
      meetingId = r.body.data.meeting.id;
      const m = await prisma.onlineMeeting.findUnique({ where: { id: meetingId } });
      assert.strictEqual(m.kind, 'PARENT');
      assert.strictEqual(m.studentId, arun.id);
      assert.strictEqual(m.hostStaffId, teacher.staff.id);
      assert.strictEqual(m.scheduledAt.toISOString(), at(days[1]));
      const twice = await call('POST', `/api/v1/staff/meetings/requests/${req1.id}/accept`, TEACH, { slot: 1 });
      assert.strictEqual(twice.status, 400);
      const p = await call('GET', '/api/v1/student/meetings', PAR);
      assert.ok(p.body.data.upcoming.some((x) => x.id === meetingId));
      const pr = await call('GET', '/api/v1/student/meetings/requests', PAR);
      assert.strictEqual(pr.body.data.requests.find((x) => x.id === req1.id).meeting.id, meetingId);
    });

    await test('decline needs a reason; the parent sees it; a parent cancels a waiting one', async () => {
      const staffId = otherTeacher ? otherTeacher.staff.id : null;
      // a second teacher of the class (for this test) so the parent can ask someone else
      let mapping = null;
      if (staffId) {
        const subject = await prisma.subject.findFirst({ where: { institutionId: inst.id }, select: { id: true } });
        mapping = await prisma.subjectTeacherMapping.create({ data: { subjectId: subject.id, staffId, sectionId: section.id } });
      }
      try {
        const a = await call('POST', '/api/v1/student/meetings/requests', PAR, { staffId: teacher.staff.id, topic: 'BEHAVIOUR', preferredTimes: [at(days[2])] });
        assert.strictEqual(a.status, 201, JSON.stringify(a.body));
        const noReason = await call('POST', `/api/v1/staff/meetings/requests/${a.body.data.id}/decline`, TEACH, { reason: '' });
        assert.strictEqual(noReason.status, 400);
        const d = await call('POST', `/api/v1/admin/meetings/requests/${a.body.data.id}/decline`, ADM, { reason: 'Please meet me at school on Monday' });
        assert.strictEqual(d.status, 200, JSON.stringify(d.body));
        const pr = await call('GET', '/api/v1/student/meetings/requests', PAR);
        const row = pr.body.data.requests.find((x) => x.id === a.body.data.id);
        assert.strictEqual(row.status, 'DECLINED');
        assert.match(row.reason, /Monday/);
        if (staffId) {
          const b = await call('POST', '/api/v1/student/meetings/requests', PAR, { staffId, topic: 'HEALTH', preferredTimes: [at(days[3])] });
          assert.strictEqual(b.status, 201, JSON.stringify(b.body));
          const c = await call('POST', `/api/v1/student/meetings/requests/${b.body.data.id}/cancel`, PAR);
          assert.strictEqual(c.status, 200, JSON.stringify(c.body));
          assert.strictEqual(c.body.data.status, 'CANCELLED');
          const late = await call('POST', `/api/v1/staff/meetings/requests/${b.body.data.id}/accept`, OTHER, { slot: 1 });
          assert.strictEqual(late.status, 400);
        }
      } finally {
        if (mapping) await prisma.subjectTeacherMapping.delete({ where: { id: mapping.id } });
      }
    });

    await test('a request nobody answered in time expires and the parent is told', async () => {
      const a = await call('POST', '/api/v1/student/meetings/requests', PAR, { staffId: teacher.staff.id, topic: 'OTHER', preferredTimes: [at(days[0], 15)] });
      assert.strictEqual(a.status, 201, JSON.stringify(a.body));
      const past = new Date(Date.now() - 3600_000);
      await prisma.onlineMeetingRequest.update({ where: { id: a.body.data.id }, data: { preferred1At: past, lastPreferredAt: past } });
      const before = await call('GET', '/api/v1/staff/meetings/requests', TEACH);
      assert.ok(!before.body.data.waiting.some((x) => x.id === a.body.data.id), 'not in waiting once the time passed');
      const r = await svc.expireDue(prisma);
      assert.ok(r.expired >= 1);
      const row = await prisma.onlineMeetingRequest.findUnique({ where: { id: a.body.data.id } });
      assert.strictEqual(row.status, 'EXPIRED');
      assert.ok(await prisma.notification.findFirst({ where: { userId: parentUser.id, title: 'Meeting request expired' } }));
      assert.strictEqual((await svc.expireDue(prisma)).expired, 0, 'told once');
    });

    await test('the school switch off → asking is refused; module off → 422', async () => {
      const s = await call('PUT', '/api/v1/admin/meetings/request-settings', ADM, { parentMeetingRequests: false });
      assert.strictEqual(s.status, 200, JSON.stringify(s.body));
      const f = await call('GET', '/api/v1/student/meetings/request-form', PAR);
      assert.strictEqual(f.body.data.enabled, false);
      const r = await call('POST', '/api/v1/student/meetings/requests', PAR, { staffId: teacher.staff.id, topic: 'STUDIES', preferredTimes: [at(days[3])] });
      assert.strictEqual(r.status, 400);
      assert.match(r.body.message, /turned off/);
      await svc.setRequestsEnabled(prisma, inst.id, true);
      await prisma.institution.update({ where: { id: inst.id }, data: { modules: null } });
      const m = await call('GET', '/api/v1/student/meetings/requests', PAR);
      assert.strictEqual(m.status, 422);
    });
  } finally {
    const reqs = await prisma.onlineMeetingRequest.findMany({ where: { parentId: parent.id }, select: { meetingId: true } });
    await prisma.onlineMeetingRequest.deleteMany({ where: { parentId: parent.id } });
    await prisma.onlineMeeting.deleteMany({ where: { id: { in: reqs.map((r) => r.meetingId).filter(Boolean) } } });
    await prisma.notification.deleteMany({ where: { type: 'MEETING', createdAt: { gte: since } } });
    await prisma.parentStudent.deleteMany({ where: { parentId: parent.id } });
    await prisma.parent.delete({ where: { id: parent.id } });
    await prisma.user.delete({ where: { id: parentUser.id } });
    if (settings) await prisma.institutionSettings.update({ where: { institutionId: inst.id }, data: { parentMeetingRequests: settings.parentMeetingRequests } });
    else await prisma.institutionSettings.deleteMany({ where: { institutionId: inst.id } });
    await prisma.institution.update({ where: { id: inst.id }, data: { modules: inst.modules ?? null } });
    await prisma.section.update({ where: { id: section.id }, data: { classTeacherId: section.classTeacherId } });
    server.close();
    await prisma.$disconnect();
    console.log(`meetingRequests\n${results.join('\n')}`);
    process.exit(failures ? 1 : 0);
  }
})();
