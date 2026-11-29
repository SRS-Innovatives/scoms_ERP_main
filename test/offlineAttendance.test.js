/**
 * Offline attendance from the staff app (Staff_backend attendanceController.markAttendance with clientRef /
 * takenAt) against the real seeded database: sending the same saved attendance twice (also at the same
 * moment) never makes two, someone else's attendance for the class is never overwritten (and the message
 * says who), a student who left the class meanwhile is skipped instead of failing the rest, "taken offline
 * at" is kept, and parents' absence alerts go only on the same day. Live (online) marking is unchanged.
 * Everything it creates is removed.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { admitStudentWithinTx } = require('../IntituteAdmin_Backend/src/controllers/studentController');
const { markAttendance } = require('../Staff_backend/src/controllers/attendanceController');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const tag = `oa${Date.now()}`;
const started = new Date();
const made = { students: [], users: [] };
const indiaDate = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** Calls the controller like Express would; resolves to { status, body } or { error }. */
const call = (user, institutionId, body) => new Promise((resolve) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
  markAttendance({ body, user, institutionId }, res, (error) => resolve({ error, status: error?.statusCode }));
});

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const I = inst.id;
  const adminUser = await prisma.user.findFirst({ where: { institutionId: I, role: 'INSTITUTE_ADMIN' }, select: { id: true } });
  const teacher = await prisma.staff.findFirst({ where: { institutionId: I, user: { email: 'teacher@dpis-delhi.edu.in' } }, select: { id: true, userId: true, firstName: true, lastName: true, user: { select: { role: true, email: true } } } });
  const other = await prisma.staff.findFirst({ where: { institutionId: I, NOT: { id: teacher.id } }, select: { id: true, userId: true, user: { select: { role: true } } } });
  const secs = await prisma.section.findMany({ where: { semester: { course: { institutionId: I } } }, take: 2, select: { id: true, classTeacherId: true, semester: { select: { courseId: true } } } });
  const [sec, sec2] = secs;
  const me = { id: teacher.userId, staffId: teacher.id, role: teacher.user.role, institutionId: I };
  const ref = (n) => `${tag}-${n}`.slice(0, 64);

  try {
    await prisma.section.update({ where: { id: sec.id }, data: { classTeacherId: teacher.id } });
    if (other) await prisma.section.update({ where: { id: sec2?.id || sec.id }, data: { classTeacherId: sec2 ? other.id : teacher.id } }).catch(() => {});
    const admit = async (first) => {
      const r = await prisma.$transaction((tx) => admitStudentWithinTx(tx, I, adminUser.id, { firstName: first, lastName: tag, email: `${first}.${tag}@oa.test`, dob: '2012-01-01', gender: 'FEMALE', sectionId: sec.id, courseId: sec.semester.courseId, fatherName: `Dad ${first}`, parentPhone: `9${String(Date.now()).slice(-8)}${made.students.length}` }));
      made.students.push(r.student.id); made.users.push(r.user.id); return r.student;
    };
    const a = await admit('Anu'); const b = await admit('Bina'); const c = await admit('Chitra');
    const recs = (abs = []) => [a, b, c].map((s) => ({ studentId: s.id, status: abs.includes(s.id) ? 'ABSENT' : 'PRESENT' }));
    const today = indiaDate();
    const base = { sectionId: sec.id, date: today };

    let first;
    await test('saved offline, sent later: recorded once with "taken offline at"', async () => {
      const takenAt = new Date(Date.now() - 40 * 60000).toISOString();
      first = await call(me, I, { ...base, periodNumber: 81, records: recs([b.id]), clientRef: ref('p81'), takenAt });
      assert.strictEqual(first.status, 201, first.error?.message);
      assert.strictEqual(first.body.data.clientRef, ref('p81'));
      assert.strictEqual(new Date(first.body.data.offlineTakenAt).toISOString(), takenAt);
      assert.deepStrictEqual(first.body.data.skipped, []);
    });

    await test('the phone sends it again (no reply the first time): the same one comes back, no second copy', async () => {
      const again = await call(me, I, { ...base, periodNumber: 81, records: recs(), clientRef: ref('p81'), takenAt: new Date().toISOString() });
      assert.strictEqual(again.status, 200);
      assert.strictEqual(again.body.data.duplicate, true);
      assert.strictEqual(again.body.data.id, first.body.data.id);
      assert.strictEqual(await prisma.attendanceSession.count({ where: { clientRef: ref('p81') } }), 1);
      // and the first marks are kept (Bina absent), not the resent ones
      const binaRec = await prisma.attendanceRecord.findFirst({ where: { sessionId: first.body.data.id, studentId: b.id } });
      assert.strictEqual(binaRec.status, 'ABSENT');
    });

    await test('two copies arriving at the same moment still make one', async () => {
      const [x, y] = await Promise.all([
        call(me, I, { ...base, periodNumber: 82, records: recs(), clientRef: ref('p82') }),
        call(me, I, { ...base, periodNumber: 82, records: recs(), clientRef: ref('p82') }),
      ]);
      assert.ok([x.status, y.status].every((s) => s === 200 || s === 201), `${x.status}/${y.status} ${x.error?.message || ''} ${y.error?.message || ''}`);
      assert.strictEqual(await prisma.attendanceSession.count({ where: { sectionId: sec.id, date: new Date(today), periodNumber: 82 } }), 1);
    });

    await test('already taken for that class and period (another submission): not overwritten, says who', async () => {
      const r = await call(me, I, { ...base, periodNumber: 81, records: recs([a.id, c.id]), clientRef: ref('p81-b') });
      assert.strictEqual(r.status, 409);
      assert.match(r.error.message, new RegExp(`already been recorded.*by ${teacher.firstName}`));
      const anuRec = await prisma.attendanceRecord.findFirst({ where: { sessionId: first.body.data.id, studentId: a.id } });
      assert.strictEqual(anuRec.status, 'PRESENT');
    });

    await test('a student who left the class meanwhile is skipped by name; the rest is saved', async () => {
      if (!sec2) return;
      await prisma.student.update({ where: { id: c.id }, data: { sectionId: sec2.id } });
      const r = await call(me, I, { ...base, periodNumber: 83, records: recs(), clientRef: ref('p83') });
      assert.strictEqual(r.status, 201, r.error?.message);
      assert.deepStrictEqual(r.body.data.skipped.map((s) => s.name), [`Chitra ${tag}`]);
      assert.strictEqual(r.body.data.records.length, 2);
      // live (online) marking keeps its strict check: the whole submission is refused
      const live = await call(me, I, { ...base, periodNumber: 84, records: recs() });
      assert.strictEqual(live.status, 400);
      await prisma.student.update({ where: { id: c.id }, data: { sectionId: sec.id } });
    });

    await test('absence alerts: sent when it arrives the same day, skipped when it arrives a day later', async () => {
      const same = await call(me, I, { ...base, periodNumber: 85, records: recs([a.id]), clientRef: ref('p85'), takenAt: new Date(Date.now() - 5 * 60000).toISOString() });
      // (5 minutes ago is the same India day except just after midnight)
      if (indiaDate() === new Date(Date.now() - 5 * 60000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })) assert.strictEqual(same.body.data.absenceAlerts, 'SENT');
      const beforeLate = new Date();
      const yesterday = indiaDate(-1);
      const late = await call(me, I, { sectionId: sec.id, date: yesterday, periodNumber: 86, records: recs([b.id]), clientRef: ref('p86'), takenAt: new Date(Date.now() - 26 * 3600000).toISOString() });
      assert.strictEqual(late.status, 201, late.error?.message);
      assert.strictEqual(late.body.data.absenceAlerts, 'SKIPPED_LATE');
      await new Promise((r) => setTimeout(r, 300));
      const told = await prisma.notification.count({ where: { userId: made.users[1], type: 'ATTENDANCE', createdAt: { gte: beforeLate } } });
      assert.strictEqual(told, 0, 'Bina (absent yesterday, sent today) is not told');
    });

    await test('bad input: an invalid id, a phone clock in the future', async () => {
      const bad = await call(me, I, { ...base, periodNumber: 87, records: recs(), clientRef: 'x y' });
      assert.strictEqual(bad.status, 400);
      const future = await call(me, I, { ...base, periodNumber: 87, records: recs(), clientRef: ref('p87'), takenAt: new Date(Date.now() + 3600000).toISOString() });
      assert.strictEqual(future.status, 400);
      assert.match(future.error.message, /clock/);
    });

    await test('someone else cannot claim another teacher\'s saved attendance id', async () => {
      if (!other) return;
      const o = { id: other.userId, staffId: other.id, role: other.user.role, institutionId: I };
      const r = await call(o, I, { ...base, periodNumber: 81, records: recs(), clientRef: ref('p81') });
      assert.strictEqual(r.status, 409);
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    await prisma.attendanceSession.deleteMany({ where: { clientRef: { startsWith: tag } } }).catch(() => {});
    await prisma.attendanceSession.deleteMany({ where: { sectionId: sec.id, periodNumber: { gte: 81, lte: 87 }, createdAt: { gte: started } } }).catch(() => {});
    await prisma.notification.deleteMany({ where: { userId: { in: made.users }, createdAt: { gte: started } } }).catch(() => {});
    for (const s of secs) await prisma.section.update({ where: { id: s.id }, data: { classTeacherId: s.classTeacherId } }).catch(() => {});
    const links = await prisma.parentStudent.findMany({ where: { studentId: { in: made.students } }, select: { parentId: true, parent: { select: { userId: true } } } }).catch(() => []);
    await prisma.student.deleteMany({ where: { id: { in: made.students } } }).catch(() => {});
    await prisma.parent.deleteMany({ where: { id: { in: links.map((l) => l.parentId) } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [...made.users, ...links.map((l) => l.parent.userId)] } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { entityId: { in: made.students } } }).catch(() => {});
    await prisma.smsLog?.deleteMany({ where: { createdAt: { gte: started } } }).catch(() => {});
  }
  console.log('Offline attendance (staff app)');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
