/**
 * Student / Parent app, Batch 3 — Messages, Grievance & Feedback, Counselling Appointments.
 *   1. messages: trimmed, length-capped, the teacher is notified, my chat list carries the last message,
 *      and a parent cannot send (nobody could read it: the teacher's inbox lists students),
 *   2. grievances: validated and capped; the list never exposes more than the app shows,
 *   3. anonymous feedback only for a subject the student actually studies, a whole-number rating,
 *      comments capped, never twice,
 *   4. appointments: no past dates, a real HH:MM time, no duplicate request, the teacher is notified,
 *   5. Messages is a student-only module in the app catalog.
 *
 * No database: Prisma calls are stubbed.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

delete process.env.MODULE_REGISTRY_ENABLED;

const prisma = require('../shared/database/client');
const messages = require('../Student_Backend/src/controllers/messageController');
const grievances = require('../Student_Backend/src/controllers/grievanceController');
const feedback = require('../Student_Backend/src/controllers/feedbackController');
const appointments = require('../Student_Backend/src/controllers/appointmentController');
const { getApp } = require('../shared/appModules/catalog');
const { ROLES } = require('../shared/constants/roles');
// no real push call from a test
require('../shared/utils/notificationCenter').setLocalPushDispatcher(() => {});

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push(`  ok   ${name}`);
  } catch (err) {
    failures += 1;
    results.push(`  FAIL ${name}\n       ${err.message}`);
  }
};
const base = { query: {}, params: {}, body: {}, institutionId: 'inst-1', user: { id: 'user-stu', studentId: 'stu-1' } };
const call = (fn, req) => new Promise((resolve, reject) => {
  fn({ ...base, ...req }, { status() { return this; }, json: (b) => resolve(b) }, reject);
});
const callErr = (fn, req) => new Promise((resolve) => {
  fn({ ...base, ...req }, { status() { return this; }, json: () => resolve(null) }, (err) => resolve(err));
});
const tick = () => new Promise((r) => setImmediate(r));
const ymd = (offsetDays) => new Date(Date.now() + 5.5 * 3600 * 1000 + offsetDays * 86_400_000).toISOString().slice(0, 10);

// the student's profile, used by every flow
prisma.student.findUnique = async () => ({ sectionId: 'sec-1', courseId: 'course-1', firstName: 'Asha', lastName: 'K' });

(async () => {
  let sent;
  prisma.notification.create = async (a) => { sent = a.data; return { id: 'n1', ...a.data }; };

  await test('a message is trimmed, saved and the teacher is notified', async () => {
    sent = null;
    prisma.subjectTeacherMapping.findFirst = async () => ({ id: 'm1' });
    let saved;
    prisma.message.create = async (a) => { saved = a.data; return { id: 'msg1', ...a.data }; };
    await call(messages.sendMessage, { body: { receiverId: 'user-t1', content: '  Sir, I have a doubt in chapter 3  ' } });
    assert.strictEqual(saved.content, 'Sir, I have a doubt in chapter 3', 'leading/trailing spaces are removed');
    assert.strictEqual(saved.senderId, 'user-stu');
    await tick();
    assert.ok(sent, 'a notification was created for the teacher');
    assert.strictEqual(sent.userId, 'user-t1');
    assert.match(sent.title, /Asha/);
  });

  await test('an empty or over-long message is refused', async () => {
    prisma.subjectTeacherMapping.findFirst = async () => ({ id: 'm1' });
    let wrote = false;
    prisma.message.create = async () => { wrote = true; return {}; };
    const empty = await callErr(messages.sendMessage, { body: { receiverId: 'user-t1', content: '   ' } });
    const long = await callErr(messages.sendMessage, { body: { receiverId: 'user-t1', content: 'x'.repeat(2001) } });
    assert.ok(empty && long);
    assert.strictEqual(wrote, false);
  });

  await test('a message to someone who is not my teacher is refused', async () => {
    prisma.subjectTeacherMapping.findFirst = async () => null;
    let wrote = false;
    prisma.message.create = async () => { wrote = true; return {}; };
    const err = await callErr(messages.sendMessage, { body: { receiverId: 'user-other', content: 'hi' } });
    assert.ok(err);
    assert.strictEqual(wrote, false);
  });

  await test('my teacher list carries the last message with each teacher', async () => {
    prisma.subjectTeacherMapping.findMany = async () => [
      { staff: { userId: 'user-t1', firstName: 'Meena', lastName: 'R', designation: 'Teacher' }, subject: { name: 'Maths' } },
      { staff: { userId: 'user-t2', firstName: 'Ravi', lastName: 'S', designation: 'Teacher' }, subject: { name: 'Science' } },
    ];
    let queries = 0;
    prisma.message.findMany = async () => {
      queries += 1;
      return [
        { senderId: 'user-t1', receiverId: 'user-stu', content: 'Bring your notebook', createdAt: new Date() },
        { senderId: 'user-stu', receiverId: 'user-t1', content: 'Older reply', createdAt: new Date(Date.now() - 1000) },
      ];
    };
    const r = await call(messages.getMyTeachers, {});
    assert.strictEqual(queries, 1, 'one message query for all teachers, not one each');
    const maths = r.data.find((t) => t.userId === 'user-t1');
    assert.strictEqual(maths.lastMessage.content, 'Bring your notebook');
    assert.strictEqual(maths.lastMessage.fromMe, false);
    assert.strictEqual(r.data.find((t) => t.userId === 'user-t2').lastMessage, null);
  });

  await test('a parent cannot send a message or raise a grievance (routes are blocked)', () => {
    const src = fs.readFileSync(path.join(__dirname, '../Student_Backend/src/routes/apiRoutes.js'), 'utf8');
    assert.ok(/router\.post\('\/messages',\s*blockParentWrite/.test(src));
    assert.ok(/router\.post\('\/grievances',\s*blockParentWrite/.test(src));
  });

  await test('Messages is student-only in the app catalog (parents cannot be answered)', () => {
    const m = getApp('STUDENT_APP').modules.find((x) => x.key === 'messages');
    assert.deepStrictEqual(m.roles, [ROLES.STUDENT], 'the student role only');
    const grievance = getApp('STUDENT_APP').modules.find((x) => x.key === 'grievance_feedback');
    assert.ok(grievance.roles.includes(ROLES.PARENT), 'grievances stay visible to parents (read-only)');
  });

  await test('grievance: trimmed, validated, capped', async () => {
    let saved;
    prisma.grievance.create = async (a) => { saved = a.data; return { id: 'g1', ...a.data }; };
    await call(grievances.submitGrievance, { body: { subject: '  Bullying  ', description: '  Details here  ' } });
    assert.strictEqual(saved.subject, 'Bullying');
    assert.strictEqual(saved.description, 'Details here');
    assert.strictEqual(saved.studentId, 'stu-1');
    assert.ok(await callErr(grievances.submitGrievance, { body: { subject: '', description: 'x' } }));
    assert.ok(await callErr(grievances.submitGrievance, { body: { subject: 'x'.repeat(151), description: 'x' } }));
    assert.ok(await callErr(grievances.submitGrievance, { body: { subject: 'x', description: 'x'.repeat(2001) } }));
  });

  await test('grievance list selects display fields and is bounded', async () => {
    let asked;
    prisma.grievance.findMany = async (a) => { asked = a; return []; };
    await call(grievances.getMyGrievances, {});
    assert.ok(asked.select && asked.take);
    assert.ok(!('institutionId' in asked.select) && !('studentId' in asked.select));
    assert.strictEqual(asked.where.studentId, 'stu-1');
  });

  await test('feedback is refused for a subject the student does not study', async () => {
    prisma.subject.findFirst = async () => null; // not in this student's class
    let wrote = false;
    prisma.courseFeedback.findUnique = async () => null;
    prisma.courseFeedback.create = async () => { wrote = true; return {}; };
    const err = await callErr(feedback.submitFeedback, { body: { subjectId: 'someone-elses-subject', rating: 5 } });
    assert.ok(err && /own subjects/i.test(err.message));
    assert.strictEqual(wrote, false, 'nothing is written');
  });

  await test('feedback: whole-number rating 1-5, comments capped, never twice', async () => {
    prisma.subject.findFirst = async (a) => {
      assert.ok(a.where.classMappings, 'ownership is checked through the student\'s class mapping');
      return { id: 's1' };
    };
    let saved;
    prisma.courseFeedback.findUnique = async () => null;
    prisma.courseFeedback.create = async (a) => { saved = a.data; return {}; };
    const r = await call(feedback.submitFeedback, { body: { subjectId: 's1', rating: '4', comments: ` ${'c'.repeat(1500)} ` } });
    assert.strictEqual(saved.rating, 4);
    assert.strictEqual(saved.comments.length, 1000);
    assert.strictEqual(r.data, null, 'nothing identity-linked is returned');
    assert.ok(await callErr(feedback.submitFeedback, { body: { subjectId: 's1', rating: 6 } }));
    assert.ok(await callErr(feedback.submitFeedback, { body: { subjectId: 's1', rating: 3.5 } }));
    prisma.courseFeedback.findUnique = async () => ({ id: 'old' });
    assert.ok(await callErr(feedback.submitFeedback, { body: { subjectId: 's1', rating: 5 } }), 'second submission refused');
  });

  await test('appointment: a past date or a bad time is refused', async () => {
    prisma.subjectTeacherMapping.findFirst = async () => ({ id: 'm1' });
    prisma.appointment.findFirst = async () => null;
    let wrote = false;
    prisma.appointment.create = async () => { wrote = true; return {}; };
    const past = await callErr(appointments.bookAppointment, { body: { staffId: 't1', slotDate: ymd(-1), slotTime: '10:00' } });
    const bad = await callErr(appointments.bookAppointment, { body: { staffId: 't1', slotDate: ymd(1), slotTime: '25:99' } });
    const words = await callErr(appointments.bookAppointment, { body: { staffId: 't1', slotDate: ymd(1), slotTime: 'morning' } });
    // JavaScript turns 2099-02-30 into 2 March instead of failing, so it must be caught explicitly
    const impossible = await callErr(appointments.bookAppointment, { body: { staffId: 't1', slotDate: '2099-02-30', slotTime: '10:00' } });
    assert.ok(past && /later date|today/i.test(past.message));
    assert.ok(bad && words);
    assert.ok(impossible && /valid date/i.test(impossible.message), 'a day that does not exist is refused');
    assert.strictEqual(wrote, false);
  });

  await test('appointment: books with today or later, saves cleanly, notifies the teacher', async () => {
    sent = null;
    prisma.subjectTeacherMapping.findFirst = async () => ({ id: 'm1' });
    prisma.appointment.findFirst = async () => null;
    prisma.staff.findUnique = async () => ({ userId: 'user-t1' });
    let saved;
    prisma.appointment.create = async (a) => { saved = a.data; return { id: 'ap1', ...a.data }; };
    await call(appointments.bookAppointment, { body: { staffId: 't1', slotDate: ymd(0), slotTime: '10:30', purpose: '  Career guidance  ' } });
    assert.strictEqual(saved.purpose, 'Career guidance');
    assert.strictEqual(saved.studentId, 'stu-1');
    assert.strictEqual(saved.slotTime, '10:30');
    await tick();
    await tick();
    assert.ok(sent && sent.userId === 'user-t1', 'the teacher gets a notification');
  });

  await test('appointment: the same request twice is refused; a stranger teacher is not found', async () => {
    prisma.subjectTeacherMapping.findFirst = async () => ({ id: 'm1' });
    prisma.appointment.findFirst = async () => ({ id: 'already' });
    let wrote = false;
    prisma.appointment.create = async () => { wrote = true; return {}; };
    const dup = await callErr(appointments.bookAppointment, { body: { staffId: 't1', slotDate: ymd(2), slotTime: '11:00' } });
    assert.ok(dup && /already/i.test(dup.message));
    prisma.subjectTeacherMapping.findFirst = async () => null;
    const stranger = await callErr(appointments.bookAppointment, { body: { staffId: 'not-my-teacher', slotDate: ymd(2), slotTime: '11:00' } });
    assert.ok(stranger);
    assert.strictEqual(wrote, false);
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
