/**
 * Student app, Batch 4 — Placements & Internships, Resume & Achievements (student-only modules).
 *   1. calendar days: a day that does not exist (2026-02-30) is NOT accepted — JavaScript would have
 *      silently turned it into 2 March,
 *   2. postings: only OPEN, only valid types, bounded, carry my application; the deadline day still
 *      accepts an application and the next day does not; applying twice (even a double tap) is harmless,
 *   3. resume: text lists only, cleaned and de-duplicated, and bounded (it used to take any JSON, any size),
 *   4. achievements: required fields, real non-future date, bounded text, one of the known categories,
 *   5. the two modules are student-only in the app catalog and a parent cannot apply.
 *
 * No database: Prisma calls are stubbed.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

delete process.env.MODULE_REGISTRY_ENABLED;

const prisma = require('../shared/database/client');
const { indiaToday, isRealDay } = require('../shared/utils/calendarDay');
const postings = require('../Student_Backend/src/controllers/jobPostingController');
const resume = require('../Student_Backend/src/controllers/resumeController');
const achievements = require('../Student_Backend/src/controllers/achievementController');
const { getApp } = require('../shared/appModules/catalog');
const { ROLES } = require('../shared/constants/roles');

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
const day = (offset) => new Date(Date.now() + 5.5 * 3600 * 1000 + offset * 86_400_000).toISOString().slice(0, 10);

(async () => {
  await test('a day that does not exist is rejected (2026-02-30, 2026-04-31, 2025-02-29)', () => {
    for (const bad of ['2026-02-30', '2026-04-31', '2025-02-29', '2026-13-01', '2026-00-10', '14-08-2026', '', null, undefined]) {
      assert.strictEqual(isRealDay(bad), false, `${bad} must be rejected`);
    }
    for (const good of ['2026-02-28', '2024-02-29', '2026-12-31']) assert.strictEqual(isRealDay(good), true, `${good} must be accepted`);
    assert.ok(isRealDay(indiaToday()), 'today is a real day');
  });

  await test('postings: open only, valid type only, bounded, my application attached, deadline flagged', async () => {
    let asked;
    prisma.jobPosting.findMany = async (a) => {
      asked = a;
      return [
        { id: 'p1', title: 'Intern', company: 'Acme', type: 'INTERNSHIP', applicationDeadline: new Date(`${day(-1)}T00:00:00Z`), applications: [{ id: 'a1', status: 'SHORTLISTED', appliedAt: new Date() }] },
        { id: 'p2', title: 'Engineer', company: 'Beta', type: 'PLACEMENT', applicationDeadline: new Date(`${day(0)}T00:00:00Z`), applications: [] },
        { id: 'p3', title: 'Analyst', company: 'Gamma', type: 'PLACEMENT', applicationDeadline: null, applications: [] },
      ];
    };
    const r = await call(postings.getPostings, { query: { type: 'INTERNSHIP' } });
    assert.strictEqual(asked.where.status, 'OPEN');
    assert.strictEqual(asked.where.institutionId, 'inst-1');
    assert.strictEqual(asked.where.type, 'INTERNSHIP');
    assert.ok(asked.select && !asked.include && asked.take <= 200);
    assert.strictEqual(asked.select.applications.where.studentId, 'stu-1', 'only my own application is read');
    assert.strictEqual(r.data[0].myApplication.status, 'SHORTLISTED');
    assert.strictEqual(r.data[0].deadlinePassed, true, 'yesterday is over');
    assert.strictEqual(r.data[1].deadlinePassed, false, 'the deadline day itself is still open');
    assert.strictEqual(r.data[2].deadlinePassed, false, 'no deadline = open');
    assert.strictEqual(r.data[0].applications, undefined);
    await call(postings.getPostings, { query: { type: 'DROP TABLE' } });
    assert.ok(!('type' in asked.where), 'an unknown type is ignored, not passed to the query');
  });

  await test('applying: the deadline day is accepted, the day after is refused', async () => {
    prisma.jobApplication.findUnique = async () => null;
    let created = 0;
    prisma.jobApplication.create = async (a) => { created += 1; return { id: 'app1', ...a.data }; };
    prisma.jobPosting.findFirst = async () => ({ id: 'p1', title: 'Engineer', company: 'Beta', applicationDeadline: new Date(`${day(0)}T00:00:00Z`) });
    await call(postings.applyToPosting, { body: { jobPostingId: 'p1' } });
    assert.strictEqual(created, 1, 'on the deadline day it is still accepted');
    prisma.jobPosting.findFirst = async () => ({ id: 'p1', title: 'Engineer', company: 'Beta', applicationDeadline: new Date(`${day(-1)}T00:00:00Z`) });
    const err = await callErr(postings.applyToPosting, { body: { jobPostingId: 'p1' } });
    assert.ok(err && /deadline/i.test(err.message));
    assert.strictEqual(created, 1, 'nothing more was saved');
  });

  await test('applying twice, even a double tap, is harmless', async () => {
    prisma.jobPosting.findFirst = async () => ({ id: 'p1', title: 'Engineer', company: 'Beta', applicationDeadline: null });
    prisma.jobApplication.findUnique = async () => ({ id: 'already', status: 'APPLIED' });
    let created = 0;
    prisma.jobApplication.create = async () => { created += 1; return {}; };
    const r = await call(postings.applyToPosting, { body: { jobPostingId: 'p1' } });
    assert.strictEqual(created, 0);
    assert.match(r.message, /already/i);

    // the race: both requests passed the "not applied yet" check; the database rejects the second
    let lookups = 0;
    prisma.jobApplication.findUnique = async () => { lookups += 1; return lookups === 1 ? null : { id: 'winner', status: 'APPLIED' }; };
    prisma.jobApplication.create = async () => { const e = new Error('unique'); e.code = 'P2002'; throw e; };
    const raced = await call(postings.applyToPosting, { body: { jobPostingId: 'p1' } });
    assert.match(raced.message, /already/i, 'answered as already-applied, not as a server error');
  });

  await test('a parent cannot apply to a posting (route blocked)', () => {
    const src = fs.readFileSync(path.join(__dirname, '../Student_Backend/src/routes/apiRoutes.js'), 'utf8');
    assert.ok(/router\.post\('\/postings\/apply',\s*blockParentWrite/.test(src));
  });

  await test('resume: skills and projects are cleaned, de-duplicated and saved as text lists', async () => {
    let saved;
    prisma.studentResume.upsert = async (a) => { saved = a; return { ...a.update, updatedAt: new Date() }; };
    await call(resume.updateMyResume, { body: { summary: '  Keen coder  ', skills: [' Python ', 'python', '', 'Public speaking'], projects: ['Weather app', ' Weather app '] } });
    assert.strictEqual(saved.update.summary, 'Keen coder');
    assert.deepStrictEqual(saved.update.skills, ['Python', 'Public speaking']);
    assert.deepStrictEqual(saved.update.projects, ['Weather app']);
    assert.strictEqual(saved.where.studentId, 'stu-1');
  });

  await test('resume: wrong types and oversize content are refused and nothing is saved', async () => {
    let wrote = false;
    prisma.studentResume.upsert = async () => { wrote = true; return {}; };
    const cases = [
      { skills: 'Python, Java' },
      { skills: [{ name: 'x' }] },
      { skills: Array.from({ length: 31 }, (_, i) => `skill${i}`) },
      { skills: ['x'.repeat(41)] },
      { projects: Array.from({ length: 11 }, (_, i) => `project${i}`) },
      { projects: ['p'.repeat(201)] },
      { summary: 's'.repeat(1001) },
      { summary: { text: 'object' } },
    ];
    for (const body of cases) assert.ok(await callErr(resume.updateMyResume, { body }), `must refuse ${JSON.stringify(body).slice(0, 40)}`);
    assert.strictEqual(wrote, false);
  });

  await test('achievement: saved cleanly with a real, non-future date', async () => {
    let saved;
    prisma.studentAchievement.create = async (a) => { saved = a.data; return { id: 'ac1', ...a.data }; };
    await call(achievements.addAchievement, { body: { title: '  First prize  ', description: '  District fair  ', category: 'ACADEMIC', awardedDate: '2025-03-14' } });
    assert.strictEqual(saved.title, 'First prize');
    assert.strictEqual(saved.description, 'District fair');
    assert.strictEqual(saved.studentId, 'stu-1');
    assert.strictEqual(saved.institutionId, 'inst-1');
    assert.strictEqual(saved.awardedDate.toISOString().slice(0, 10), '2025-03-14');
    await call(achievements.addAchievement, { body: { title: 'Medal', awardedDate: day(0) } });
    assert.strictEqual(saved.category, 'OTHER', 'category defaults');
    assert.strictEqual(saved.description, null);
  });

  await test('achievement: impossible, future, missing or oversize input is refused', async () => {
    let wrote = false;
    prisma.studentAchievement.create = async () => { wrote = true; return {}; };
    const cases = [
      { title: 'x', awardedDate: '2026-02-30' },
      { title: 'x', awardedDate: 'not a date' },
      { title: 'x', awardedDate: day(2) },
      { title: '', awardedDate: '2025-01-01' },
      { title: 'x', awardedDate: '' },
      { title: 'x'.repeat(151), awardedDate: '2025-01-01' },
      { title: 'x', description: 'd'.repeat(501), awardedDate: '2025-01-01' },
      { title: 'x', category: 'HACKING', awardedDate: '2025-01-01' },
    ];
    for (const body of cases) assert.ok(await callErr(achievements.addAchievement, { body }), `must refuse ${JSON.stringify(body).slice(0, 50)}`);
    assert.strictEqual(wrote, false);
  });

  await test('achievement list selects display fields only and is bounded', async () => {
    let asked;
    prisma.studentAchievement.findMany = async (a) => { asked = a; return []; };
    await call(achievements.getMyAchievements, {});
    assert.ok(asked.select && asked.take);
    assert.ok(!('institutionId' in asked.select) && !('studentId' in asked.select));
    assert.strictEqual(asked.where.studentId, 'stu-1');
  });

  await test('Placements and Resume & Achievements are student-only in the app catalog', () => {
    const mods = getApp('STUDENT_APP').modules;
    for (const key of ['placements', 'career_portfolio']) {
      assert.deepStrictEqual(mods.find((m) => m.key === key).roles, [ROLES.STUDENT], `${key} is for the student only`);
    }
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
