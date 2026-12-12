/**
 * Video meeting server (shared/meetings/videoProvider.js + Super Admin video-meetings settings):
 *   - nothing saved → free meet.jit.si: Join opens in its own tab, as before;
 *   - own Jitsi server: the address, App ID and App secret are needed; the secret comes back masked only, is
 *     encrypted (when encryption is on) and never in the audit log;
 *   - Join then gives a one-time pass (JWT) for that room only: signed with the App secret, aud "jitsi",
 *     iss = App ID, sub = the server, expiring 30 minutes after the meeting; the teacher is host, a parent not;
 *   - a meeting with its own Google Meet link is unaffected; the lists say the call runs inside SCOMS;
 *   - Test connection checks the server serves Jitsi.
 * The server is never really called (fetch is faked). The school's module list, Arun's class teacher and the
 * video settings are put back; everything made is removed.
 */
const assert = require('assert');
const jwt = require('jsonwebtoken');
const prisma = require('../shared/database/client');
const { generateAccessToken } = require('../shared');
const video = require('../shared/meetings/videoProvider');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};
const RUN = Date.now().toString(36);
const SECRET = `test-secret-${RUN}-0123456789abcdef`;
const inMin = (m) => new Date(Date.now() + m * 60_000).toISOString();

(async () => {
  const realFetch = global.fetch;
  const app = require('../server/app');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  let serverAnswer = { ok: true, status: 200, text: 'var JitsiMeetExternalAPI = function(){}' };
  global.fetch = async (url, opts) => (String(url).startsWith(base) ? realFetch(url, opts)
    : { ok: serverAnswer.ok, status: serverAnswer.status, text: async () => serverAnswer.text, json: async () => ({}) });
  const call = async (method, path, token, body) => {
    const r = await realFetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const tok = (u, extra = {}) => generateAccessToken({ id: u.id, email: u.email, role: u.role, institutionId: u.institutionId, ...extra });

  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true, modules: true } });
  const arun = await prisma.student.findFirst({ where: { institutionId: inst.id, firstName: 'Arun' }, select: { id: true, sectionId: true } });
  const section = await prisma.section.findUnique({ where: { id: arun.sectionId }, select: { id: true, classTeacherId: true } });
  const teacher = await prisma.user.findFirst({ where: { email: 'teacher@dpis-delhi.edu.in' }, include: { staff: true } });
  const sa = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' } });
  const parentUser = await prisma.user.create({ data: { institutionId: inst.id, email: `vid.parent.${RUN}@example.com`, password: 'x', role: 'PARENT', status: 'ACTIVE' } });
  const parent = await prisma.parent.create({ data: { userId: parentUser.id, fatherName: 'Vid' } });
  await prisma.parentStudent.create({ data: { parentId: parent.id, studentId: arun.id, relation: 'FATHER' } });
  const savedVideo = await prisma.platformVideoSettings.findUnique({ where: { id: 'singleton' } });
  const savedSecretRaw = savedVideo ? (await prisma.$queryRawUnsafe('SELECT "appSecret" FROM "PlatformVideoSettings" WHERE id = $1', 'singleton'))[0]?.appSecret : null;
  const { OPTIONAL_MODULE_KEYS } = require('../shared/constants/institutionModules');
  await prisma.institution.update({ where: { id: inst.id }, data: { modules: [...OPTIONAL_MODULE_KEYS] } });
  await prisma.section.update({ where: { id: section.id }, data: { classTeacherId: teacher.staff.id } });
  await prisma.platformVideoSettings.deleteMany({});
  video.forgetVideoSettings();

  const TEACH = tok(teacher, { staffId: teacher.staff.id });
  const PAR = tok(parentUser, { parentId: parent.id, studentId: arun.id });
  const SA = tok(sa, { institutionId: null });
  const meetingIds = [];
  const since = new Date();

  try {
    let m;
    await test('nothing saved → free meet.jit.si, opened in its own tab', async () => {
      const r = await call('POST', '/api/v1/staff/meetings', TEACH, { kind: 'CLASS', sectionId: section.id, title: `Video ${RUN}`, scheduledAt: inMin(5), durationMins: 30 });
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      m = r.body.data.meeting;
      meetingIds.push(m.id);
      const j = await call('POST', `/api/v1/student/meetings/${m.id}/join`, PAR);
      assert.strictEqual(j.status, 200, JSON.stringify(j.body));
      assert.strictEqual(j.body.data.mode, 'EXTERNAL');
      assert.match(j.body.data.url, /^https:\/\/meet\.jit\.si\/scoms-/);
      assert.strictEqual((await call('GET', '/api/v1/student/meetings', PAR)).body.data.videoInside, false);
    });

    await test('own server: address, App ID and secret are needed; the secret is masked, encrypted, kept out of the audit log', async () => {
      let r = await call('PUT', '/api/v1/super-admin/video-meetings/settings', SA, { provider: 'JITSI_OWN', serverUrl: 'https://meet.example-school.in' });
      assert.strictEqual(r.status, 400);
      assert.match(r.body.message, /App ID, App secret/);
      r = await call('PUT', '/api/v1/super-admin/video-meetings/settings', SA, { provider: 'JITSI_OWN', serverUrl: 'http://meet.example-school.in', appId: 'scoms', appSecret: SECRET });
      assert.strictEqual(r.status, 400);
      assert.match(r.body.message, /https/);
      r = await call('PUT', '/api/v1/super-admin/video-meetings/settings', SA, { provider: 'JITSI_OWN', serverUrl: 'https://meet.example-school.in/some/path', appId: 'scoms', appSecret: SECRET });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.deepStrictEqual([r.body.data.serverUrl, r.body.data.appId, r.body.data.appSecretShown, r.body.data.active.domain], ['https://meet.example-school.in', 'scoms', `••••${SECRET.slice(-4)}`, 'meet.example-school.in']);
      assert.ok(!JSON.stringify(r.body).includes(SECRET));
      const raw = (await prisma.$queryRawUnsafe('SELECT "appSecret" FROM "PlatformVideoSettings" WHERE id = $1', 'singleton'))[0].appSecret;
      if (require('../shared/security/fieldEncryption').isEnabled()) assert.match(raw, /^enc:v1:/);
      const audit = await prisma.auditLog.findMany({ where: { action: 'VIDEO_SERVER_SETTINGS', createdAt: { gte: since } } });
      assert.ok(audit.length >= 1 && audit.every((a) => !`${a.newValues}${a.oldValues}`.includes(SECRET)));
      // saving again without the secret keeps it
      r = await call('PUT', '/api/v1/super-admin/video-meetings/settings', SA, { provider: 'JITSI_OWN', serverUrl: 'https://meet.example-school.in', appId: 'scoms' });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.body.data.appSecretSaved, true);
    });

    await test('Join gives a one-time pass for that room: parent = guest, teacher = host; expires 30 min after the meeting', async () => {
      video.forgetVideoSettings();
      const j = await call('POST', `/api/v1/student/meetings/${m.id}/join`, PAR);
      assert.strictEqual(j.status, 200, JSON.stringify(j.body));
      assert.strictEqual(j.body.data.mode, 'EMBED');
      const { embed } = j.body.data;
      assert.deepStrictEqual([embed.domain, embed.displayName, embed.host], ['meet.example-school.in', 'Parent of Arun', false]);
      assert.ok(j.body.data.url.startsWith(`https://meet.example-school.in/${embed.roomName}?jwt=`));
      const p = jwt.verify(embed.jwt, SECRET, { algorithms: ['HS256'], audience: 'jitsi', issuer: 'scoms' });
      assert.deepStrictEqual([p.sub, p.room, p.moderator, p.context.user.moderator, p.context.user.name], ['meet.example-school.in', embed.roomName, false, 'false', 'Parent of Arun']);
      const meeting = await prisma.onlineMeeting.findUnique({ where: { id: m.id } });
      assert.strictEqual(embed.roomName, meeting.roomName);
      assert.strictEqual(p.exp, Math.floor(meeting.scheduledAt.getTime() / 1000) + 60 * 60);
      assert.throws(() => jwt.verify(embed.jwt, 'some-other-secret'), /invalid signature/);
      const t = await call('POST', `/api/v1/staff/meetings/${m.id}/join`, TEACH);
      const tp = jwt.verify(t.body.data.embed.jwt, SECRET);
      assert.deepStrictEqual([tp.moderator, tp.context.user.moderator, tp.context.user.affiliation], [true, 'true', 'owner']);
      assert.strictEqual((await call('GET', '/api/v1/student/meetings', PAR)).body.data.videoInside, true);
    });

    await test('a meeting with its own Google Meet link is unaffected', async () => {
      const r = await call('POST', '/api/v1/staff/meetings', TEACH, { kind: 'CLASS', sectionId: section.id, title: `Link ${RUN}`, scheduledAt: inMin(5), provider: 'LINK', externalUrl: 'https://meet.google.com/abc-defg-hij' });
      meetingIds.push(r.body.data.meeting.id);
      const j = await call('POST', `/api/v1/student/meetings/${r.body.data.meeting.id}/join`, PAR);
      assert.deepStrictEqual([j.body.data.mode, j.body.data.url], ['EXTERNAL', 'https://meet.google.com/abc-defg-hij']);
    });

    await test('Test connection: a Jitsi server passes; one that is not serving Jitsi / unreachable fails', async () => {
      let r = await call('POST', '/api/v1/super-admin/video-meetings/test', SA);
      assert.deepStrictEqual([r.body.data.ok, r.body.message], [true, 'meet.example-school.in is a working Jitsi server']);
      serverAnswer = { ok: true, status: 200, text: '<html>parked domain</html>' };
      r = await call('POST', '/api/v1/super-admin/video-meetings/test', SA);
      assert.strictEqual(r.body.data.ok, false);
      assert.match(r.body.message, /not serving Jitsi/);
    });

    await test('switching back to the free Jitsi: Join opens meet.jit.si again', async () => {
      await call('PUT', '/api/v1/super-admin/video-meetings/settings', SA, { provider: 'JITSI_PUBLIC' });
      video.forgetVideoSettings();
      const j = await call('POST', `/api/v1/student/meetings/${m.id}/join`, PAR);
      assert.strictEqual(j.body.data.mode, 'EXTERNAL');
    });
  } finally {
    global.fetch = realFetch;
    await prisma.onlineMeeting.deleteMany({ where: { id: { in: meetingIds } } });
    await prisma.notification.deleteMany({ where: { type: 'MEETING', createdAt: { gte: since } } });
    await prisma.auditLog.deleteMany({ where: { action: 'VIDEO_SERVER_SETTINGS', createdAt: { gte: since } } });
    await prisma.parentStudent.deleteMany({ where: { parentId: parent.id } });
    await prisma.parent.delete({ where: { id: parent.id } });
    await prisma.user.delete({ where: { id: parentUser.id } });
    await prisma.platformVideoSettings.deleteMany({});
    if (savedVideo) {
      await prisma.$executeRawUnsafe('INSERT INTO "PlatformVideoSettings" (id, provider, "serverUrl", "appId", "appSecret", "updatedBy", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7)',
        'singleton', savedVideo.provider, savedVideo.serverUrl, savedVideo.appId, savedSecretRaw, savedVideo.updatedBy, savedVideo.updatedAt);
    }
    video.forgetVideoSettings();
    await prisma.institution.update({ where: { id: inst.id }, data: { modules: inst.modules ?? null } });
    await prisma.section.update({ where: { id: section.id }, data: { classTeacherId: section.classTeacherId } });
    server.close();
    await prisma.$disconnect();
    console.log(`videoServer\n${results.join('\n')}`);
    process.exit(failures ? 1 : 0);
  }
})();
