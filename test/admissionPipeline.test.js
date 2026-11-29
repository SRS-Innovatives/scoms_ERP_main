/**
 * Admission pipeline (IntituteAdmin_Backend/src/services/admissionPipeline.js) against the real seeded
 * database, on a throw-away class + academic year: enquiry → application, every stage move, seats,
 * lost / reopened, follow-ups and the daily reminder, tests / interviews, stage messages, the funnel,
 * history and tenant isolation. Everything it creates is removed at the end.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const p = require('../IntituteAdmin_Backend/src/services/admissionPipeline');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const tag = `ap${Date.now()}`;
const CLASS = `Class T-${tag}`;
const YEAR = `Y-${tag}`;
const DAY = 86400000;
const started = new Date();
const made = { enquiries: [], apps: [] };

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true, code: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN' }, select: { id: true } });
  const counsellor = await prisma.staff.findFirst({ where: { institutionId: inst.id, status: 'ACTIVE' }, select: { id: true, userId: true } });
  const ctx = { userId: admin.id, code: inst.code };
  const enquiry = async (name, extra = {}) => {
    const e = await prisma.enquiry.create({ data: { institutionId: inst.id, studentName: name, parentName: `Parent of ${name}`, phone: `9${String(Date.now()).slice(-8)}${made.enquiries.length}`, email: `${made.enquiries.length}.${tag}@adm.test`, classAppliedFor: CLASS, source: 'REFERRAL', counsellorId: counsellor.id, ...extra } });
    made.enquiries.push(e.id);
    return e;
  };
  const toApp = async (e) => {
    const r = await p.moveCard(prisma, inst.id, { kind: 'ENQUIRY', id: e.id, toStage: 'APPLIED', ...ctx });
    made.apps.push(r.id);
    await prisma.preAdmissionApplication.update({ where: { id: r.id }, data: { academicYear: YEAR } });
    return r.id;
  };
  const app = (id) => prisma.preAdmissionApplication.findUnique({ where: { id } });
  const board = () => p.getBoard(prisma, inst.id, { className: CLASS });
  const col = (b, stage) => b.columns.find((c) => c.stage === stage);

  try {
    let a1; let a2;
    await test('an enquiry becomes an application in one move — nothing retyped, the enquiry closes', async () => {
      const e = await enquiry('Meera Iyer');
      let b = await board();
      assert.ok(col(b, 'ENQUIRY').cards.some((c) => c.id === e.id), 'on the board as an enquiry');
      a1 = await toApp(e);
      const a = await app(a1);
      assert.strictEqual(a.studentFirstName, 'Meera'); assert.strictEqual(a.studentLastName, 'Iyer');
      assert.strictEqual(a.parentPhone, e.phone); assert.strictEqual(a.classAppliedFor, CLASS);
      assert.strictEqual(a.counsellorId, counsellor.id); assert.strictEqual(a.enquiryId, e.id);
      const after = await prisma.enquiry.findUnique({ where: { id: e.id } });
      assert.strictEqual(after.status, 'CONVERTED'); assert.strictEqual(after.convertedApplicationId, a1);
      b = await board();
      assert.ok(!col(b, 'ENQUIRY').cards.some((c) => c.id === e.id), 'the enquiry left the board');
      assert.ok(col(b, 'APPLIED').cards.some((c) => c.id === a1 && c.counsellor), 'the application is in "Applied" with its counsellor');
      const again = await p.convertEnquiry(prisma, inst.id, e.id, ctx);
      assert.strictEqual(again.already, true); assert.strictEqual(again.application.id, a1);
    });

    await test('moving through the stages sets the real application status; Admit stays the Admit action', async () => {
      for (const [stage, status] of [['DOCUMENTS', 'DOCUMENTS_VERIFIED'], ['TEST', 'TEST_SCHEDULED'], ['OFFER', 'OFFERED'], ['ENROLLED', 'ENROLLED']]) {
        await p.moveCard(prisma, inst.id, { kind: 'APPLICATION', id: a1, toStage: stage, ...ctx });
        assert.strictEqual((await app(a1)).status, status);
      }
      const a = await app(a1);
      assert.ok(a.offeredAt && a.enrolledAt);
      await assert.rejects(p.moveCard(prisma, inst.id, { kind: 'APPLICATION', id: a1, toStage: 'ADMITTED', ...ctx }), /Admit/);
      await assert.rejects(p.moveCard(prisma, inst.id, { kind: 'APPLICATION', id: a1, toStage: 'ENQUIRY', ...ctx }), /cannot go back/);
    });

    await test('seats: an offer over the class limit is refused unless confirmed (and the override is logged)', async () => {
      await p.setSeats(prisma, inst.id, [{ className: CLASS, academicYear: YEAR, seats: 1 }]);
      a2 = await toApp(await enquiry('Kabir Rao'));
      const s = (await p.seatStatus(prisma, inst.id, YEAR)).find((x) => x.className === CLASS);
      assert.deepStrictEqual([s.seats, s.filled, s.remaining], [1, 1, 0], 'Meera (enrolled) holds the one seat');
      await assert.rejects(p.moveCard(prisma, inst.id, { kind: 'APPLICATION', id: a2, toStage: 'OFFER', ...ctx }), /is full/);
      assert.strictEqual((await app(a2)).status, 'UNDER_REVIEW');
      await p.moveCard(prisma, inst.id, { kind: 'APPLICATION', id: a2, toStage: 'OFFER', overrideSeats: true, ...ctx });
      assert.strictEqual((await app(a2)).status, 'OFFERED');
      const last = await prisma.admissionStageLog.findFirst({ where: { applicationId: a2 }, orderBy: { createdAt: 'desc' } });
      assert.ok(/over the 1-seat limit/.test(last.note), last.note);
    });

    await test('lost needs a reason, remembers where it was lost, and can be reopened', async () => {
      await assert.rejects(p.moveCard(prisma, inst.id, { kind: 'APPLICATION', id: a2, toStage: 'LOST', ...ctx }), /why/);
      await p.moveCard(prisma, inst.id, { kind: 'APPLICATION', id: a2, toStage: 'LOST', lostReason: 'Chose another school', lostType: 'WITHDRAWN', ...ctx });
      let a = await app(a2);
      assert.deepStrictEqual([a.status, a.lostAtStage, a.lostReason], ['WITHDRAWN', 'OFFER', 'Chose another school']);
      await p.moveCard(prisma, inst.id, { kind: 'APPLICATION', id: a2, toStage: 'APPLIED', ...ctx });
      a = await app(a2);
      assert.deepStrictEqual([a.status, a.lostAtStage], ['UNDER_REVIEW', null]);
      const e = await enquiry('Lost Lead');
      await p.moveCard(prisma, inst.id, { kind: 'ENQUIRY', id: e.id, toStage: 'LOST', lostReason: 'Fees too high', ...ctx });
      assert.strictEqual((await prisma.enquiry.findUnique({ where: { id: e.id } })).status, 'LOST');
    });

    await test('follow-ups: overdue and due today are listed (future ones are not); the daily reminder goes once', async () => {
      const e = await enquiry('Overdue Family', { followUpDate: new Date(Date.now() - 2 * DAY) });
      await p.updateCard(prisma, inst.id, { kind: 'APPLICATION', id: a1, followUpDate: new Date(), note: 'Call about uniform', ...ctx });
      await p.updateCard(prisma, inst.id, { kind: 'APPLICATION', id: a2, followUpDate: new Date(Date.now() + 3 * DAY), ...ctx });
      const f = await p.followUps(prisma, inst.id, { counsellorId: counsellor.id });
      const mine = f.rows.filter((r) => [e.id, a1, a2].includes(r.id));
      assert.deepStrictEqual(mine.map((r) => [r.id, r.due]).sort(), [[a1, 'TODAY'], [e.id, 'OVERDUE']].sort());
      assert.ok((await app(a1)).reviewNotes.includes('Call about uniform'), 'the note is kept on the application');
      // a follow-up for today (stored as midnight) is due, not overdue — on the board too
      await p.updateCard(prisma, inst.id, { kind: 'APPLICATION', id: a1, followUpDate: new Date().toISOString().slice(0, 10), ...ctx });
      const card = (await board()).columns.flatMap((c) => c.cards).find((c) => c.id === a1);
      assert.strictEqual(card.overdue, false, 'today is not overdue');
      assert.strictEqual(col(await board(), 'ENQUIRY').cards.find((c) => c.id === e.id).overdue, true, 'two days ago is overdue');
      const sent = await p.sendFollowUpReminders(prisma);
      assert.ok(sent >= 1, 'the counsellor was reminded');
      const n = await prisma.notification.findFirst({ where: { userId: counsellor.userId, type: 'ADMISSION_FOLLOWUP', createdAt: { gte: started } } });
      assert.ok(n && /follow-up/.test(n.title), n?.title);
      const before = await prisma.notification.count({ where: { userId: counsellor.userId, type: 'ADMISSION_FOLLOWUP', createdAt: { gte: started } } });
      await p.sendFollowUpReminders(prisma);
      assert.strictEqual(await prisma.notification.count({ where: { userId: counsellor.userId, type: 'ADMISSION_FOLLOWUP', createdAt: { gte: started } } }), before, 'not twice in a day');
    });

    await test('a test / interview for several applicants: stage, date, venue, an SMS each; then the result', async () => {
      const a3 = await toApp(await enquiry('Test Taker'));
      const at = new Date(Date.now() + 5 * DAY);
      const r = await p.scheduleTest(prisma, inst.id, { applicationIds: [a2, a3, a1], testAt: at, venue: 'Hall B', sms: true, email: false, ...ctx });
      assert.strictEqual(r.scheduled, 2, 'Meera is already enrolled — not moved back to a test');
      assert.strictEqual(r.skipped, 1);
      assert.strictEqual((await app(a1)).status, 'ENROLLED');
      const t = await app(a3);
      assert.deepStrictEqual([t.status, t.testVenue], ['TEST_SCHEDULED', 'Hall B']);
      assert.strictEqual(t.testAt.getTime(), at.getTime());
      const sms = await prisma.smsLog.count({ where: { institutionId: inst.id, purpose: 'ADMISSION', createdAt: { gte: started }, message: { contains: 'Hall B' } } });
      assert.strictEqual(sms, 2, 'an SMS (or its record) per family tested');
      await p.setTestResult(prisma, inst.id, { id: a3, result: 'PASS', score: 78, ...ctx });
      assert.deepStrictEqual([(await app(a3)).testResult, (await app(a3)).testScore], ['PASS', 78]);
      await assert.rejects(p.setTestResult(prisma, inst.id, { id: a3, result: 'MAYBE', ...ctx }), /PASS, FAIL or ABSENT/);
    });

    await test('message one stage: everyone in "Test / interview" of this class gets it once', async () => {
      const r = await p.messageStage(prisma, inst.id, { stage: 'TEST', channel: 'SMS', message: 'Dear {name}, carry your ID to the test. — {institution}', className: CLASS, ...ctx });
      assert.strictEqual(r.recipients, 2, 'the two families in the test stage');
      const one = await prisma.smsLog.findFirst({ where: { institutionId: inst.id, purpose: 'ADMISSION', createdAt: { gte: started }, message: { contains: 'carry your ID' } } });
      assert.ok(one && !/\{name\}/.test(one.message) && /Delhi Public/.test(one.message), one?.message);
      await assert.rejects(p.messageStage(prisma, inst.id, { stage: 'TEST', channel: 'SMS', message: 'x'.repeat(301), className: CLASS, ...ctx }), /300/);
    });

    await test('the funnel: every lead counted once, reached stages, by source and counsellor', async () => {
      await p.moveCard(prisma, inst.id, { kind: 'APPLICATION', id: a1, toStage: 'ENROLLED', ...ctx });
      await prisma.preAdmissionApplication.update({ where: { id: a1 }, data: { status: 'CONVERTED' } }); // as the Admit action does
      const r = await p.report(prisma, inst.id, { academicYear: YEAR });
      assert.strictEqual(r.total, 3, 'three applications this season');
      assert.strictEqual(r.admitted, 1);
      const f = Object.fromEntries(r.funnel.map((x) => [x.stage, x.count]));
      assert.deepStrictEqual([f.ENQUIRY, f.APPLIED, f.TEST, f.ADMITTED], [3, 3, 3, 1]);
      assert.strictEqual(r.funnel[0].label, 'All leads');
      const referral = r.bySource.find((s) => s.key === 'REFERRAL');
      assert.ok(referral && referral.leads === 3 && referral.admitted === 1, 'the source is the enquiry\'s (REFERRAL), not "MANUAL"');
      const c = r.byCounsellor.find((x) => x.key === counsellor.id);
      assert.ok(c && c.leads === 3 && c.conversion === 33.3, JSON.stringify(c));
    });

    await test('history shows every move with who did it', async () => {
      const h = await p.history(prisma, inst.id, { kind: 'APPLICATION', id: a2 });
      assert.ok(h.length >= 5);
      assert.ok(h.some((x) => x.toStage === 'LOST' && /Withdrawn/.test(x.note)));
      assert.ok(h.every((x) => x.by), 'each entry names who did it');
    });

    await test('another institution cannot see or move these families', async () => {
      const other = await prisma.institution.findFirst({ where: { NOT: { id: inst.id } }, select: { id: true } });
      if (!other) return;
      await assert.rejects(p.moveCard(prisma, other.id, { kind: 'APPLICATION', id: a2, toStage: 'DOCUMENTS', ...ctx }), /not found/i);
      const b = await p.getBoard(prisma, other.id, { className: CLASS });
      assert.strictEqual(b.columns.reduce((t, c) => t + c.count, 0), 0);
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    await prisma.admissionStageLog.deleteMany({ where: { OR: [{ applicationId: { in: made.apps } }, { enquiryId: { in: made.enquiries } }] } }).catch(() => {});
    await prisma.preAdmissionApplication.deleteMany({ where: { id: { in: made.apps } } }).catch(() => {});
    await prisma.enquiry.deleteMany({ where: { id: { in: made.enquiries } } }).catch(() => {});
    await prisma.admissionSeat.deleteMany({ where: { className: CLASS } }).catch(() => {});
    await prisma.notification.deleteMany({ where: { type: 'ADMISSION_FOLLOWUP', createdAt: { gte: started } } }).catch(() => {});
    await prisma.smsLog.deleteMany({ where: { purpose: 'ADMISSION', createdAt: { gte: started } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { action: 'ADMISSION_STAGE_MESSAGE', createdAt: { gte: started } } }).catch(() => {});
  }
  console.log('Admission pipeline');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
