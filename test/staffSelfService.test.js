/**
 * Staff app, Batch A — My Attendance, Events & Clubs, Research & Publications.
 *   1. my attendance: a bad month/year is a clear 400 (it used to build an Invalid Date and fail as a
 *      server error), and the month carries the counts the screen shows,
 *   2. events: the app's `?window=recent` is bounded, the list selects display fields only,
 *   3. event attendance: validated, two bulk updates (not one per student), only changed rows are touched,
 *      a registration of another event is refused instead of rolling everything back,
 *   4. research: cleaned and bounded, impossible dates refused, links that run code refused,
 *      and a staff member can only change their own publications,
 *   5. the paths map to the right app modules.
 *
 * No database: Prisma calls are stubbed.
 */
const assert = require('assert');

delete process.env.MODULE_REGISTRY_ENABLED;

const prisma = require('../shared/database/client');
const profile = require('../Staff_backend/src/controllers/profileController');
const events = require('../Staff_backend/src/controllers/eventController');
const clubs = require('../Staff_backend/src/controllers/clubController');
const research = require('../Staff_backend/src/controllers/researchController');
const { findModuleForPath } = require('../shared/appModules/catalog');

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
const base = { query: {}, params: {}, body: {}, institutionId: 'inst-1', user: { id: 'user-1', staffId: 'staff-1' } };
const call = (fn, req) => new Promise((resolve, reject) => {
  fn({ ...base, ...req }, { status() { return this; }, json: (b) => resolve(b) }, reject);
});
const callErr = (fn, req) => new Promise((resolve) => {
  fn({ ...base, ...req }, { status() { return this; }, json: () => resolve(null) }, (err) => resolve(err));
});

(async () => {
  await test('my attendance: a month outside 0-11 or a silly year is refused', async () => {
    let read = false;
    prisma.staffAttendance.findMany = async () => { read = true; return []; };
    for (const query of [{ month: '12' }, { month: '-1' }, { month: 'abc' }, { month: '2.5' }, { year: '1999' }, { year: '3000' }, { year: 'x' }]) {
      assert.ok(await callErr(profile.getMyAttendance, { query }), `must refuse ${JSON.stringify(query)}`);
    }
    assert.strictEqual(read, false, 'nothing was read for a bad request');
  });

  await test('my attendance: counts for present, late, absent, half day and leave; scoped to me', async () => {
    let asked;
    prisma.staffAttendance.findMany = async (a) => {
      asked = a;
      return [
        { id: '1', date: new Date('2026-10-01'), status: 'PRESENT' },
        { id: '2', date: new Date('2026-10-02'), status: 'LATE' },
        { id: '3', date: new Date('2026-10-03'), status: 'ABSENT' },
        { id: '4', date: new Date('2026-10-04'), status: 'HALF_DAY' },
        { id: '5', date: new Date('2026-10-05'), status: 'LEAVE' },
      ];
    };
    const r = await call(profile.getMyAttendance, { query: { year: '2026', month: '9' } });
    assert.strictEqual(asked.where.staffId, 'staff-1');
    assert.ok(asked.select && !('staffId' in asked.select), 'display fields only');
    assert.strictEqual(asked.where.date.gte.toISOString().slice(0, 10), '2026-10-01', 'month 9 is October (0-based)');
    assert.strictEqual(asked.where.date.lte.toISOString().slice(0, 10), '2026-10-31');
    const d = r.data;
    assert.deepStrictEqual([d.presentCount, d.lateCount, d.absentCount, d.halfDayCount, d.leaveCount, d.totalMarked], [2, 1, 1, 1, 1, 5]);
    assert.strictEqual(d.punctualityRate, 80, '4 of 5 marked days were not late');
  });

  await test('my attendance: an empty month is 100% punctual with nothing marked, not a crash', async () => {
    prisma.staffAttendance.findMany = async () => [];
    const r = await call(profile.getMyAttendance, {});
    assert.strictEqual(r.data.totalMarked, 0);
    assert.strictEqual(r.data.punctualityRate, 100);
  });

  await test('events: ?window=recent is bounded; without it the whole list as before', async () => {
    let asked;
    prisma.event.findMany = async (a) => { asked = a; return []; };
    await call(events.getEvents, { query: { window: 'recent' } });
    const from = asked.where.eventDate.gte;
    const days = Math.round((Date.now() - from.getTime()) / 86_400_000);
    assert.ok(days >= 119 && days <= 121, `about 120 days back, got ${days}`);
    assert.ok(asked.select && !asked.include && asked.take <= 1000);
    await call(events.getEvents, {});
    assert.ok(!('eventDate' in asked.where), 'the web portal still gets every event');
    assert.strictEqual(asked.where.institutionId, 'inst-1');
  });

  await test('clubs: display fields only', async () => {
    let asked;
    prisma.club.findMany = async (a) => { asked = a; return []; };
    await call(clubs.getClubs, {});
    assert.ok(asked.select && !asked.include && asked.take);
  });

  const markSetup = (owned) => {
    const calls = [];
    prisma.event.findFirst = async () => ({ id: 'e1' });
    prisma.eventRegistration.count = async () => owned;
    prisma.eventRegistration.updateMany = async (a) => { calls.push(a); return { count: a.where.id.in.length }; };
    prisma.$transaction = async (ops) => Promise.all(ops);
    return calls;
  };

  await test('event attendance: two bulk updates, only rows that change, original time kept', async () => {
    const calls = markSetup(3);
    const r = await call(events.markEventAttendance, {
      params: { eventId: 'e1' },
      body: { records: [{ registrationId: 'r1', attended: true }, { registrationId: 'r2', attended: true }, { registrationId: 'r3', attended: false }] },
    });
    assert.strictEqual(calls.length, 2, 'one update for present, one for absent — not one per student');
    const present = calls.find((c) => c.data.attended === true);
    const absent = calls.find((c) => c.data.attended === false);
    assert.deepStrictEqual(present.where.id.in, ['r1', 'r2']);
    assert.strictEqual(present.where.attended, false, 'only students not already present are touched');
    assert.ok(present.data.attendedAt instanceof Date);
    assert.strictEqual(absent.where.attended, true);
    assert.strictEqual(absent.data.attendedAt, null);
    assert.strictEqual(present.where.eventId, 'e1');
    assert.deepStrictEqual([r.data.markedPresent, r.data.markedAbsent], [2, 1]);
  });

  await test('event attendance: bad input, a stranger registration or a contradiction is refused', async () => {
    const calls = markSetup(1);
    const run = (records, owned) => { markSetup(owned); return callErr(events.markEventAttendance, { params: { eventId: 'e1' }, body: { records } }); };
    assert.ok(await run(undefined, 1), 'no list');
    assert.ok(await run([], 1), 'empty list');
    assert.ok(await run([{ registrationId: 'r1', attended: 'yes' }], 1), 'attended must be true/false');
    assert.ok(await run([{ attended: true }], 1), 'registrationId required');
    assert.ok(await run(Array.from({ length: 2001 }, (_, i) => ({ registrationId: `r${i}`, attended: true })), 2001), 'too many');
    assert.ok(await run([{ registrationId: 'r1', attended: true }, { registrationId: 'r1', attended: false }], 1), 'present and absent at once');
    const stranger = await run([{ registrationId: 'r1', attended: true }, { registrationId: 'of-another-event', attended: true }], 1);
    assert.ok(stranger && /not registered/i.test(stranger.message), 'one id is not from this event');
    assert.strictEqual(calls.length, 0, 'nothing was written for any of these');
  });

  await test('event attendance: an unknown event is not found', async () => {
    markSetup(1);
    prisma.event.findFirst = async () => null;
    assert.ok(await callErr(events.markEventAttendance, { params: { eventId: 'nope' }, body: { records: [{ registrationId: 'r1', attended: true }] } }));
  });

  await test('research: saved cleanly (trimmed, empty optional fields become null)', async () => {
    let saved;
    prisma.researchPublication.create = async (a) => { saved = a.data; return { id: 'p1', ...a.data }; };
    await call(research.createPublication, { body: { title: '  Deep learning for crop yield  ', publicationType: 'CONFERENCE', journalName: ' ICML ', publicationDate: '2026-03-14', doiOrLink: '10.1000/xyz123', coAuthors: '   ', description: '' } });
    assert.strictEqual(saved.title, 'Deep learning for crop yield');
    assert.strictEqual(saved.journalName, 'ICML');
    assert.strictEqual(saved.coAuthors, null);
    assert.strictEqual(saved.description, null);
    assert.strictEqual(saved.staffId, 'staff-1');
    assert.strictEqual(saved.institutionId, 'inst-1');
    assert.strictEqual(saved.publicationDate.toISOString().slice(0, 10), '2026-03-14');
    await call(research.createPublication, { body: { title: 'A paper', publicationDate: '2025-01-01' } });
    assert.strictEqual(saved.publicationType, 'JOURNAL', 'type defaults');
  });

  await test('research: impossible dates, bad types, oversize text and code-running links are refused', async () => {
    let wrote = false;
    prisma.researchPublication.create = async () => { wrote = true; return {}; };
    const ok = { title: 'T', publicationDate: '2025-01-01' };
    const bad = [
      { ...ok, publicationDate: '2026-02-30' },
      { ...ok, publicationDate: 'last week' },
      { ...ok, title: '' },
      { publicationDate: '2025-01-01' },
      { title: 'T' },
      { ...ok, publicationType: 'BLOG' },
      { ...ok, title: 'x'.repeat(301) },
      { ...ok, journalName: 'x'.repeat(201) },
      { ...ok, description: 'x'.repeat(1001) },
      { ...ok, doiOrLink: 'javascript:alert(1)' },
      { ...ok, doiOrLink: 'DATA:text/html;base64,AAAA' },
      { ...ok, doiOrLink: 'file:///etc/passwd' },
      { ...ok, coAuthors: { name: 'x' } },
    ];
    for (const body of bad) assert.ok(await callErr(research.createPublication, { body }), `must refuse ${JSON.stringify(body).slice(0, 60)}`);
    assert.strictEqual(wrote, false);
    // a patent number and an https link are fine
    prisma.researchPublication.create = async (a) => ({ id: 'p', ...a.data });
    await call(research.createPublication, { body: { ...ok, doiOrLink: 'US 10,123,456 B2' } });
    await call(research.createPublication, { body: { ...ok, doiOrLink: 'https://doi.org/10.1000/xyz' } });
  });

  await test('research: edit and delete only my own publication; a partial edit changes only what was sent', async () => {
    let where;
    prisma.researchPublication.findFirst = async (a) => { where = a.where; return null; };
    assert.ok(await callErr(research.updatePublication, { params: { id: 'someone-elses' }, body: { title: 'Hijack' } }));
    assert.strictEqual(where.staffId, 'staff-1');
    assert.ok(await callErr(research.deletePublication, { params: { id: 'someone-elses' } }));

    prisma.researchPublication.findFirst = async () => ({ id: 'p1' });
    let data;
    prisma.researchPublication.update = async (a) => { data = a.data; return { id: 'p1', ...a.data }; };
    await call(research.updatePublication, { params: { id: 'p1' }, body: { journalName: 'Nature' } });
    assert.deepStrictEqual(data, { journalName: 'Nature' }, 'nothing else is touched');
    await call(research.updatePublication, { params: { id: 'p1' }, body: { doiOrLink: '' } });
    assert.deepStrictEqual(data, { doiOrLink: null }, 'an emptied field is cleared');
    assert.ok(await callErr(research.updatePublication, { params: { id: 'p1' }, body: { title: '   ' } }), 'a title cannot be emptied');
  });

  await test('research list: own publications, display fields, bounded', async () => {
    let asked;
    prisma.researchPublication.findMany = async (a) => { asked = a; return []; };
    await call(research.getMyPublications, {});
    assert.strictEqual(asked.where.staffId, 'staff-1');
    assert.ok(asked.select && asked.take);
    assert.ok(!('institutionId' in asked.select) && !('staffId' in asked.select));
  });

  await test('paths map to the right staff app module', () => {
    const key = (p) => findModuleForPath('STAFF_APP', p)?.key;
    assert.strictEqual(key('/attendance/self'), 'my_attendance', 'own attendance is not the teacher attendance module');
    assert.strictEqual(key('/attendance/mark'), 'attendance');
    assert.strictEqual(key('/events/e1/registrations'), 'events_clubs');
    assert.strictEqual(key('/events/e1/attendance'), 'events_clubs');
    assert.strictEqual(key('/clubs'), 'events_clubs');
    assert.strictEqual(key('/research/p1'), 'research');
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
