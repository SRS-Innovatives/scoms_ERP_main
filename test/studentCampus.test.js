/**
 * Student / Parent app, Batch 2 — Library, Hostel, Events & Clubs.
 *   1. library, hostel, events and clubs queries select only display fields (no full-row
 *      `include`, no hostel custom fields) and the loan list is bounded,
 *   2. renewing a loan: an overdue book is refused, a current one gets +14 days, and a loan
 *      belonging to someone else is not found,
 *   3. events and clubs report whether THIS student is registered / a member,
 *   4. registering and joining twice is harmless,
 *   5. a parent cannot register for an event or join a club (the route is blocked).
 *
 * No database: Prisma calls are stubbed.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

delete process.env.MODULE_REGISTRY_ENABLED;

const prisma = require('../shared/database/client');
const campus = require('../Student_Backend/src/controllers/campusController');
const events = require('../Student_Backend/src/controllers/eventController');
const clubs = require('../Student_Backend/src/controllers/clubController');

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
const call = (fn, req) => new Promise((resolve, reject) => {
  fn({ query: {}, params: {}, body: {}, institutionId: 'inst-1', user: { studentId: 'stu-1' }, ...req }, { status() { return this; }, json: (b) => resolve(b) }, reject);
});
const callErr = (fn, req) => new Promise((resolve) => {
  fn({ query: {}, params: {}, body: {}, institutionId: 'inst-1', user: { studentId: 'stu-1' }, ...req }, { status() { return this; }, json: () => resolve(null) }, (err) => resolve(err));
});
const DAY = 86_400_000;

(async () => {
  await test('library list selects display fields only and is bounded', async () => {
    let asked;
    prisma.bookIssue.findMany = async (a) => { asked = a; return []; };
    await call(campus.getMyLibrary, {});
    assert.ok(asked.select && !asked.include);
    assert.strictEqual(asked.where.studentId, 'stu-1');
    assert.ok(asked.take && asked.take <= 500, 'loan history must be bounded');
    assert.ok(asked.select.dueDate && asked.select.fineAmount && asked.select.book);
  });

  await test('hostel selects the room and hostel basics, never custom fields', async () => {
    let asked;
    prisma.hostelBed.findUnique = async (a) => { asked = a; return null; };
    const r = await call(campus.getMyHostel, {});
    assert.ok(asked.select && !asked.include);
    assert.ok(!('customFields' in asked.select), 'room custom fields must not be sent');
    assert.ok(asked.select.hostel.select.warden && asked.select.hostel.select.messType);
    assert.strictEqual(r.data, null, 'no bed → null');
  });

  await test('renewing a current loan adds 14 days', async () => {
    const due = new Date(Date.now() + 2 * DAY);
    let updated;
    prisma.bookIssue.findFirst = async () => ({ id: 'i1', dueDate: due, status: 'ISSUED' });
    prisma.bookIssue.update = async (a) => { updated = a; return { id: 'i1', dueDate: a.data.dueDate }; };
    await call(campus.renewBook, { body: { issueId: 'i1' } });
    const gained = Math.round((updated.data.dueDate - due) / DAY);
    assert.strictEqual(gained, 14);
  });

  await test('an overdue book cannot be renewed', async () => {
    prisma.bookIssue.findFirst = async () => ({ id: 'i1', dueDate: new Date(Date.now() - 3 * DAY), status: 'ISSUED' });
    let wrote = false;
    prisma.bookIssue.update = async () => { wrote = true; return {}; };
    const err = await callErr(campus.renewBook, { body: { issueId: 'i1' } });
    assert.ok(err && /overdue/i.test(err.message), 'must explain it is overdue');
    assert.strictEqual(wrote, false);
  });

  await test('someone else\'s loan is not found (lookup is scoped to this student)', async () => {
    let where;
    prisma.bookIssue.findFirst = async (a) => { where = a.where; return null; };
    const err = await callErr(campus.renewBook, { body: { issueId: 'other-loan' } });
    assert.ok(err, 'must error');
    assert.strictEqual(where.studentId, 'stu-1');
    assert.strictEqual(where.status, 'ISSUED');
  });

  await test('events say whether this student is registered; clubs whether a member', async () => {
    let ev;
    prisma.event.findMany = async (a) => {
      ev = a;
      return [
        { id: 'e1', title: 'Sports Day', eventDate: new Date(), registrations: [{ id: 'r1' }] },
        { id: 'e2', title: 'Science Fair', eventDate: new Date(), registrations: [] },
      ];
    };
    const e = await call(events.getEvents, {});
    assert.strictEqual(e.data.find((x) => x.id === 'e1').isRegistered, true);
    assert.strictEqual(e.data.find((x) => x.id === 'e2').isRegistered, false);
    assert.strictEqual(e.data[0].registrations, undefined, 'raw registration rows are not sent');
    assert.ok(ev.select && !ev.include);
    assert.strictEqual(ev.select.registrations.where.studentId, 'stu-1');

    prisma.club.findMany = async () => [
      { id: 'c1', name: 'Chess', members: [{ id: 'm1' }], _count: { members: 12 } },
      { id: 'c2', name: 'Drama', members: [], _count: { members: 4 } },
    ];
    const c = await call(clubs.getClubs, {});
    assert.strictEqual(c.data.find((x) => x.id === 'c1').isMember, true);
    assert.strictEqual(c.data.find((x) => x.id === 'c2').isMember, false);
    assert.strictEqual(c.data[0]._count.members, 12);
  });

  await test('registering for an event or joining a club twice is harmless', async () => {
    let created = 0;
    prisma.event.findFirst = async () => ({ id: 'e1', title: 'Sports Day' });
    prisma.eventRegistration.findUnique = async () => ({ id: 'r1' });
    prisma.eventRegistration.create = async () => { created += 1; return {}; };
    await call(events.registerForEvent, { body: { eventId: 'e1' } });
    prisma.club.findFirst = async () => ({ id: 'c1', name: 'Chess' });
    prisma.clubMember.findUnique = async () => ({ id: 'm1' });
    prisma.clubMember.create = async () => { created += 1; return {}; };
    await call(clubs.joinClub, { body: { clubId: 'c1' } });
    assert.strictEqual(created, 0, 'no duplicate row is created');
  });

  await test('a parent cannot register for an event or join a club', () => {
    const src = fs.readFileSync(path.join(__dirname, '../Student_Backend/src/routes/apiRoutes.js'), 'utf8');
    assert.ok(/router\.post\('\/events\/register',\s*blockParentWrite/.test(src));
    assert.ok(/router\.post\('\/clubs\/join',\s*blockParentWrite/.test(src));
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
})();
