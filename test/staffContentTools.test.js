/**
 * Staff app, Batch C — SMS to Parents, Question Bank & Paper Generator, Photo Gallery.
 *   SMS: a teacher can only reach a number that is ON FILE for a student of their class (the phone used to
 *        be taken from the request, so the school's credits could message anyone), one SMS per number,
 *        in small parallel groups, within a daily limit — checked BEFORE anything is sent — and the
 *        recipient count can be previewed first.
 *   Question bank: a question is validated (it used to be saved as sent), and a generated paper is a RANDOM
 *        draw with a clear shortfall (it used to be the first N stored, so every paper was the same).
 *   Gallery: covers are links, photos are paged, only PNG / JPEG / WebP (an SVG can carry script).
 *   Permissions: Teacher and HOD may send SMS; HOD may generate papers.
 *
 * No database: Prisma calls are stubbed.
 */
const assert = require('assert');

delete process.env.MODULE_REGISTRY_ENABLED;

const prisma = require('../shared/database/client');
const shared = require('../shared');

// The SMS sender checks feature flags, opt-outs and the school's credit wallet — here it is replaced by a recorder,
// BEFORE the controller is loaded (the controller takes it from the shared index when it is first required).
const sent = [];
let inFlight = 0;
let maxInFlight = 0;
shared.sendSMSNotification = async (args) => {
  inFlight += 1;
  maxInFlight = Math.max(maxInFlight, inFlight);
  await new Promise((r) => setTimeout(r, 5));
  inFlight -= 1;
  sent.push(args);
  return true;
};

const sms = require('../Staff_backend/src/controllers/smsController');
const exam = require('../Staff_backend/src/controllers/examController');
const gallery = require('../Staff_backend/src/controllers/galleryController');
const { ROLES, PERMISSIONS } = require('../shared/constants/roles');
const { ROLE_PERMISSIONS } = require('../shared/permissions/permissionMatrix');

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
let n = 0;
const staff = () => { n += 1; return { id: `user-${n}`, staffId: `staff-c-${n}`, role: 'TEACHER' }; }; // a fresh person each time (the class lookup is cached per person)
const base = { query: {}, params: {}, body: {}, institutionId: 'inst-1', protocol: 'https', get: () => 'api.example' };
const call = (fn, req) => new Promise((resolve, reject) => {
  fn({ ...base, ...req }, { status() { return this; }, json: (b) => resolve(b) }, reject);
});
const callErr = (fn, req) => new Promise((resolve) => {
  fn({ ...base, ...req }, { status() { return this; }, json: () => resolve(null) }, (err) => resolve(err));
});
const teaches = (...ids) => { prisma.subjectTeacherMapping.findMany = async () => ids.map((sectionId) => ({ sectionId })); };
const parent = (father, mother, guardian) => ({ parents: [{ parent: { fatherPhone: father || null, motherPhone: mother || null, guardianPhone: guardian || null, fatherName: 'F', motherName: 'M', guardianName: null } }] });
const usedToday = (count) => { prisma.smsLog.count = async () => count; };

(async () => {
  // ---------------------------------------------------------------- SMS
  await test('preview: one SMS per distinct number (siblings share), students with no number counted, today\'s allowance shown', async () => {
    teaches('sec-1');
    prisma.student.findMany = async () => [parent('9876543210'), parent('9876543210'), parent(null, '9123456780'), { parents: [] }];
    usedToday(290);
    const r = await call(sms.previewBroadcast, { user: staff(), query: { sectionId: 'sec-1' } });
    assert.deepStrictEqual([r.data.totalStudents, r.data.recipients, r.data.skippedNoPhone], [4, 2, 1]);
    assert.deepStrictEqual([r.data.sentToday, r.data.dailyLimit, r.data.remainingToday], [290, 300, 10]);
    assert.strictEqual(r.data.maxLength, 320);
  });

  await test('preview and broadcast refuse a class the teacher does not teach', async () => {
    teaches('sec-1');
    sent.length = 0;
    const user = staff();
    assert.ok(await callErr(sms.previewBroadcast, { user, query: { sectionId: 'sec-OTHER' } }));
    assert.ok(await callErr(sms.broadcastToSection, { user, body: { sectionId: 'sec-OTHER', message: 'hi' } }));
    assert.strictEqual(sent.length, 0);
  });

  await test('broadcast: sends once per distinct number, in groups of at most 5 at a time', async () => {
    teaches('sec-1');
    sent.length = 0; maxInFlight = 0;
    // 14 students, 12 distinct numbers (two pairs of siblings)
    const students = Array.from({ length: 12 }, (_, i) => parent(`90000000${String(i).padStart(2, '0')}`));
    students.push(parent('9000000000'), parent('9000000001'));
    prisma.student.findMany = async () => students;
    usedToday(0);
    const r = await call(sms.broadcastToSection, { user: staff(), body: { sectionId: 'sec-1', message: '  School is closed tomorrow.  ' } });
    assert.strictEqual(sent.length, 12, 'one per distinct number, not per student');
    assert.strictEqual(new Set(sent.map((s) => s.to)).size, 12);
    assert.ok(maxInFlight <= 5 && maxInFlight > 1, `parallel but bounded, saw ${maxInFlight}`);
    assert.strictEqual(sent[0].message, 'School is closed tomorrow.', 'trimmed');
    assert.strictEqual(sent[0].purpose, 'STAFF_BROADCAST');
    assert.deepStrictEqual([r.data.sentCount, r.data.failedCount], [12, 0]);
  });

  await test('broadcast: over the daily limit is refused up front — nothing is half-sent', async () => {
    teaches('sec-1');
    sent.length = 0;
    prisma.student.findMany = async () => [parent('9000000001'), parent('9000000002'), parent('9000000003')];
    usedToday(298);
    const err = await callErr(sms.broadcastToSection, { user: staff(), body: { sectionId: 'sec-1', message: 'Hello' } });
    assert.ok(err && /3 SMS but you can send 2 more/.test(err.message), err && err.message);
    assert.strictEqual(sent.length, 0);
  });

  await test('broadcast: empty, over-long or no-one-to-send-to is refused', async () => {
    teaches('sec-1');
    sent.length = 0;
    usedToday(0);
    prisma.student.findMany = async () => [parent('9000000001')];
    const user = staff();
    assert.ok(await callErr(sms.broadcastToSection, { user, body: { sectionId: 'sec-1', message: '   ' } }));
    assert.ok(await callErr(sms.broadcastToSection, { user, body: { sectionId: 'sec-1', message: 'x'.repeat(321) } }));
    assert.ok(await callErr(sms.broadcastToSection, { user, body: { message: 'hi' } }));
    prisma.student.findMany = async () => [{ parents: [] }, parent(null, null, null)];
    const none = await callErr(sms.broadcastToSection, { user, body: { sectionId: 'sec-1', message: 'hi' } });
    assert.ok(none && /phone number/i.test(none.message));
    assert.strictEqual(sent.length, 0);
  });

  await test('one parent: only a number that is on file for THAT student — the school\'s credits cannot message anyone', async () => {
    teaches('sec-1');
    sent.length = 0;
    usedToday(0);
    prisma.student.findFirst = async () => ({ parents: [{ parent: { fatherPhone: '98765 43210', motherPhone: null, guardianPhone: '+91 91234 56780' } }] });
    const user = staff();
    const stranger = await callErr(sms.sendToParent, { user, body: { studentId: 's1', phone: '9999999999', message: 'Win a prize!' } });
    assert.ok(stranger && /not on file/i.test(stranger.message));
    assert.strictEqual(sent.length, 0, 'nothing sent to a number that is not the parent\'s');
    assert.ok(await callErr(sms.sendToParent, { user, body: { studentId: 's1', phone: '12345', message: 'hi' } }), 'too short to be a number');
    // the same number written differently is the same number, and the STORED form is what is used
    const ok = await call(sms.sendToParent, { user, body: { studentId: 's1', phone: '+919876543210', message: 'Please meet me' } });
    assert.strictEqual(ok.data.sent, true);
    assert.strictEqual(sent[0].to, '98765 43210');
    await call(sms.sendToParent, { user, body: { studentId: 's1', phone: '9123456780', message: 'Hello' } });
    assert.strictEqual(sent.length, 2);
  });

  await test('one parent: a student of another class, an empty message, or the daily limit is refused', async () => {
    sent.length = 0;
    teaches('sec-1');
    prisma.student.findFirst = async () => null;
    const user = staff();
    assert.ok(await callErr(sms.sendToParent, { user, body: { studentId: 'not-mine', phone: '9876543210', message: 'hi' } }));
    prisma.student.findFirst = async () => ({ parents: [{ parent: { fatherPhone: '9876543210' } }] });
    assert.ok(await callErr(sms.sendToParent, { user, body: { studentId: 's1', phone: '9876543210', message: '  ' } }));
    usedToday(300);
    const limit = await callErr(sms.sendToParent, { user, body: { studentId: 's1', phone: '9876543210', message: 'hi' } });
    assert.ok(limit && /limit/i.test(limit.message));
    assert.strictEqual(sent.length, 0);
  });

  await test('parent contacts: contact fields only, optionally one class, never another class', async () => {
    teaches('sec-1', 'sec-2');
    let asked;
    prisma.student.findMany = async (a) => { asked = a; return []; };
    const user = staff();
    await call(sms.getParentContacts, { user, query: { sectionId: 'sec-2' } });
    assert.strictEqual(asked.where.sectionId, 'sec-2');
    const sel = asked.select.parents.select.parent.select;
    assert.deepStrictEqual(Object.keys(sel).sort(), ['fatherName', 'fatherPhone', 'guardianName', 'guardianPhone', 'motherName', 'motherPhone']);
    assert.ok(asked.take);
    assert.ok(await callErr(sms.getParentContacts, { user, query: { sectionId: 'sec-9' } }));
  });

  await test('SMS history: only mine, display fields', async () => {
    let asked;
    prisma.smsLog.findMany = async (a) => { asked = a; return []; };
    const user = staff();
    await call(sms.getMyHistory, { user });
    assert.strictEqual(asked.where.sentByStaffId, user.staffId);
    assert.ok(asked.select && !('institutionId' in asked.select) && !('provider' in asked.select));
  });

  await test('Teacher and HOD may send SMS; HOD may generate papers; Principal / VP (no classes) do not get SMS', () => {
    assert.ok(ROLE_PERMISSIONS[ROLES.TEACHER].includes(PERMISSIONS.NOTIFICATIONS_SEND));
    assert.ok(ROLE_PERMISSIONS[ROLES.HOD].includes(PERMISSIONS.NOTIFICATIONS_SEND));
    assert.ok(ROLE_PERMISSIONS[ROLES.HOD].includes(PERMISSIONS.QUESTIONS_GENERATE_PAPER));
    assert.ok(!ROLE_PERMISSIONS[ROLES.PRINCIPAL].includes(PERMISSIONS.NOTIFICATIONS_SEND));
    assert.ok(!ROLE_PERMISSIONS[ROLES.VICE_PRINCIPAL].includes(PERMISSIONS.NOTIFICATIONS_SEND));
  });

  // ---------------------------------------------------------------- Question bank
  const mine = (subjectId) => { prisma.subjectTeacherMapping.findFirst = async (a) => (a.where.subjectId === subjectId ? { id: 'm' } : null); };
  const goodMcq = { subjectId: 'sub-1', type: 'MCQ', difficulty: 'EASY', marks: 2, questionText: '  2 + 2 = ?  ', options: [' 3 ', '4', '5', ''], correctAnswer: '4' };

  await test('a good multiple-choice question is saved clean', async () => {
    mine('sub-1');
    let saved;
    prisma.questionBank.create = async (a) => { saved = a.data; return { id: 'q1', ...a.data }; };
    await call(exam.createQuestion, { user: staff(), body: goodMcq });
    assert.strictEqual(saved.questionText, '2 + 2 = ?');
    assert.deepStrictEqual(saved.options, ['3', '4', '5'], 'trimmed, blanks dropped');
    assert.strictEqual(saved.correctAnswer, '4');
    assert.strictEqual(saved.marks, 2);
    assert.strictEqual(saved.institutionId, 'inst-1');
  });

  await test('a true / false answer is normalised; other types need only an answer', async () => {
    mine('sub-1');
    let saved;
    prisma.questionBank.create = async (a) => { saved = a.data; return { id: 'q', ...a.data }; };
    await call(exam.createQuestion, { user: staff(), body: { subjectId: 'sub-1', type: 'TRUE_FALSE', questionText: 'The sun is a star', correctAnswer: 'true' } });
    assert.strictEqual(saved.correctAnswer, 'True');
    assert.strictEqual(saved.options, undefined);
    await call(exam.createQuestion, { user: staff(), body: { subjectId: 'sub-1', type: 'SHORT_ANSWER', questionText: 'Define gravity', correctAnswer: 'A force…' } });
    assert.strictEqual(saved.type, 'SHORT_ANSWER');
    assert.strictEqual(saved.difficulty, 'MEDIUM', 'defaults');
    assert.strictEqual(saved.marks, 1);
  });

  await test('bad questions are refused and nothing is saved', async () => {
    mine('sub-1');
    let wrote = false;
    prisma.questionBank.create = async () => { wrote = true; return {}; };
    const bad = [
      { ...goodMcq, subjectId: '' },
      { ...goodMcq, subjectId: undefined },
      { ...goodMcq, questionText: '  ' },
      { ...goodMcq, questionText: 'q'.repeat(2001) },
      { ...goodMcq, type: 'ESSAY' },
      { ...goodMcq, difficulty: 'IMPOSSIBLE' },
      { ...goodMcq, marks: 0 },
      { ...goodMcq, marks: 101 },
      { ...goodMcq, marks: 'lots' },
      { ...goodMcq, options: ['only one'] },
      { ...goodMcq, options: 'A, B, C' },
      { ...goodMcq, options: ['4', '4 ', '5'] },
      { ...goodMcq, options: Array.from({ length: 9 }, (_, i) => `o${i}`) },
      { ...goodMcq, correctAnswer: '7' }, // not one of the options
      { ...goodMcq, correctAnswer: '' },
      { subjectId: 'sub-1', type: 'TRUE_FALSE', questionText: 'x', correctAnswer: 'maybe' },
    ];
    for (const body of bad) assert.ok(await callErr(exam.createQuestion, { user: staff(), body }), `must refuse ${JSON.stringify(body).slice(0, 70)}`);
    assert.strictEqual(wrote, false);
  });

  await test('a question for a subject I do not teach is refused', async () => {
    mine('sub-other');
    let wrote = false;
    prisma.questionBank.create = async () => { wrote = true; return {}; };
    const err = await callErr(exam.createQuestion, { user: staff(), body: goodMcq });
    assert.ok(err && /not assigned/i.test(err.message));
    assert.strictEqual(wrote, false);
  });

  await test('question list: bad filters refused, search needs 2+ letters, paged, only my subjects', async () => {
    prisma.subjectTeacherMapping.findMany = async () => [{ subjectId: 'sub-1' }];
    let asked;
    prisma.questionBank.findMany = async (a) => { asked = a; return [{ id: 'q', subject: { name: 'Maths', classMappings: [{ course: { name: 'Class 9' } }, { course: { name: 'Class 10' } }] } }]; };
    prisma.questionBank.count = async () => 41;
    const user = staff();
    assert.ok(await callErr(exam.getQuestions, { user, query: { difficulty: 'MEDIUMISH' } }));
    assert.ok(await callErr(exam.getQuestions, { user, query: { type: 'RIDDLE' } }));
    assert.ok(await callErr(exam.getQuestions, { user, query: { subjectId: 'sub-OTHER' } }), 'a subject I do not teach');
    const r = await call(exam.getQuestions, { user, query: { page: '2', limit: '30', q: 'gra', difficulty: 'HARD' } });
    assert.strictEqual(asked.where.questionText.contains, 'gra');
    assert.strictEqual(asked.where.difficulty, 'HARD');
    assert.deepStrictEqual(asked.where.subjectId.in, ['sub-1']);
    assert.strictEqual(asked.skip, 30);
    assert.strictEqual(r.meta.total, 41);
    assert.strictEqual(r.data[0].subject.course.name, 'Class 9, Class 10');
    await call(exam.getQuestions, { user, query: { q: 'g' } });
    assert.ok(!('questionText' in asked.where), 'one letter is not a search');
  });

  // a bank with 20 easy, 10 medium, 1 hard question
  const bank = [
    ...Array.from({ length: 20 }, (_, i) => ({ id: `e${i}`, difficulty: 'EASY', marks: 1 })),
    ...Array.from({ length: 10 }, (_, i) => ({ id: `m${i}`, difficulty: 'MEDIUM', marks: 2 })),
    { id: 'h0', difficulty: 'HARD', marks: 5 },
  ];
  const bankSetup = () => {
    let queries = 0;
    prisma.questionBank.findMany = async (a) => {
      queries += 1;
      if (a.where.id) return bank.filter((q) => a.where.id.in.includes(q.id)).map((q) => ({ ...q, questionText: q.id, correctAnswer: 'x', options: null }));
      return bank.map((q) => ({ id: q.id, difficulty: q.difficulty }));
    };
    return () => queries;
  };

  await test('paper: the asked-for numbers, easy then medium then hard, marks added up, two queries only', async () => {
    mine('sub-1');
    const count = bankSetup();
    const r = await call(exam.generateQuestionPaper, { user: staff(), body: { subjectId: 'sub-1', easyCount: 4, mediumCount: 3, hardCount: 1 } });
    assert.strictEqual(r.data.totalQuestions, 8);
    assert.deepStrictEqual(r.data.questions.map((q) => q.difficulty), ['EASY', 'EASY', 'EASY', 'EASY', 'MEDIUM', 'MEDIUM', 'MEDIUM', 'HARD']);
    assert.strictEqual(r.data.totalMarks, 4 * 1 + 3 * 2 + 5);
    assert.deepStrictEqual(r.data.shortfall, {});
    assert.strictEqual(count(), 2, 'one query for the ids, one for the chosen questions');
  });

  await test('paper: a different random draw each time (it used to be the same first questions)', async () => {
    mine('sub-1');
    bankSetup();
    const draws = new Set();
    for (let i = 0; i < 12; i += 1) {
      const r = await call(exam.generateQuestionPaper, { user: staff(), body: { subjectId: 'sub-1', easyCount: 5, mediumCount: 0, hardCount: 0 } });
      draws.add(r.data.questions.map((q) => q.id).sort().join(','));
      assert.strictEqual(new Set(r.data.questions.map((q) => q.id)).size, 5, 'no question twice');
    }
    assert.ok(draws.size > 1, `12 papers from 20 questions were all identical (${draws.size} distinct)`);
  });

  await test('paper: when the bank is short it says exactly how short', async () => {
    mine('sub-1');
    bankSetup();
    const r = await call(exam.generateQuestionPaper, { user: staff(), body: { subjectId: 'sub-1', easyCount: 2, mediumCount: 2, hardCount: 4 } });
    assert.deepStrictEqual(r.data.shortfall, { HARD: 3 });
    assert.strictEqual(r.data.totalQuestions, 5);
  });

  await test('paper: bad counts, no questions asked, an empty bank or someone else\'s subject are refused', async () => {
    mine('sub-1');
    bankSetup();
    const run = (body) => callErr(exam.generateQuestionPaper, { user: staff(), body: { subjectId: 'sub-1', ...body } });
    assert.ok(await run({ easyCount: 'many' }), 'not a number');
    assert.ok(await run({ easyCount: -1 }));
    assert.ok(await run({ easyCount: 51 }));
    assert.ok(await run({ easyCount: 2.5 }));
    assert.ok(await run({ easyCount: 0, mediumCount: 0, hardCount: 0 }), 'asked for nothing');
    assert.ok(await callErr(exam.generateQuestionPaper, { user: staff(), body: {} }), 'no subject');
    prisma.questionBank.findMany = async () => [];
    assert.ok(await run({}), 'empty bank');
    mine('sub-other');
    const stranger = await run({});
    assert.ok(stranger && /not assigned/i.test(stranger.message));
  });

  // ---------------------------------------------------------------- Gallery
  const JPEG = `data:image/jpeg;base64,${'A'.repeat(2000)}`;

  await test('gallery upload: PNG / JPEG / WebP only — an SVG (it can carry script), a non-image or a fake is refused', async () => {
    prisma.galleryAlbum.findFirst = async () => ({ id: 'al1' });
    let wrote = 0;
    prisma.galleryPhoto.create = async (a) => { wrote += 1; return { id: 'p', caption: a.data.caption, createdAt: new Date() }; };
    const user = staff();
    for (const imageData of [
      'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+',
      'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
      'data:text/html;base64,PGgxPmhpPC9oMT4=',
      'data:image/jpeg;base64,not base64 !!',
      'javascript:alert(1)',
      '', undefined, 12345,
    ]) assert.ok(await callErr(gallery.addPhoto, { user, params: { id: 'al1' }, body: { imageData } }), `must refuse ${String(imageData).slice(0, 40)}`);
    assert.strictEqual(wrote, 0);
    for (const type of ['jpeg', 'png', 'webp']) await call(gallery.addPhoto, { user, params: { id: 'al1' }, body: { imageData: `data:image/${type};base64,${'B'.repeat(400)}` } });
    assert.strictEqual(wrote, 3);
  });

  await test('gallery upload: too big, caption too long, or an album of another school is refused; the caption is trimmed', async () => {
    prisma.galleryAlbum.findFirst = async () => ({ id: 'al1' });
    let saved;
    prisma.galleryPhoto.create = async (a) => { saved = a.data; return { id: 'p', caption: a.data.caption, createdAt: new Date() }; };
    const user = staff();
    assert.ok(await callErr(gallery.addPhoto, { user, params: { id: 'al1' }, body: { imageData: `data:image/jpeg;base64,${'A'.repeat(8 * 1024 * 1024)}` } }), 'over 6 MB');
    assert.ok(await callErr(gallery.addPhoto, { user, params: { id: 'al1' }, body: { imageData: JPEG, caption: 'c'.repeat(201) } }));
    await call(gallery.addPhoto, { user, params: { id: 'al1' }, body: { imageData: JPEG, caption: '  Sports day  ' } });
    assert.strictEqual(saved.caption, 'Sports day');
    assert.strictEqual(saved.albumId, 'al1');
    let where;
    prisma.galleryAlbum.findFirst = async (a) => { where = a.where; return null; };
    assert.ok(await callErr(gallery.addPhoto, { user, params: { id: 'other-school' }, body: { imageData: JPEG } }));
    assert.strictEqual(where.institutionId, 'inst-1');
  });

  await test('gallery albums: the cover is a signed link, never the inline image', async () => {
    prisma.galleryAlbum.findMany = async (a) => {
      assert.ok(a.select.photos.select.id && !a.select.photos.select.imageData, 'the cover photo is fetched without its image');
      return [
        { id: 'al1', title: 'Sports Day', description: null, category: 'SPORTS', createdAt: new Date(), createdBy: null, photos: [{ id: 'ph1' }], _count: { photos: 7 } },
        { id: 'al2', title: 'Empty', description: null, category: 'GENERAL', createdAt: new Date(), createdBy: null, photos: [], _count: { photos: 0 } },
      ];
    };
    prisma.$queryRawUnsafe = async () => [{ id: 'ph1', head: 'data:image/jpeg;base64,/9j/4AAQ', len: 900000, ver: new Date('2026-01-01') }];
    const r = await call(gallery.getAlbums, { user: staff() });
    assert.match(r.data[0].coverImage, /^https:\/\/api\.example\/api\/v1\/media\//);
    assert.ok(!r.data[0].coverImage.startsWith('data:'));
    assert.strictEqual(r.data[0].photoCount, 7);
    assert.strictEqual(r.data[1].coverImage, null);
  });

  await test('gallery photos: paged, display fields, links not images', async () => {
    prisma.galleryAlbum.findFirst = async () => ({ id: 'al1', title: 'Sports Day' });
    let asked;
    prisma.galleryPhoto.findMany = async (a) => { asked = a; return [{ id: 'ph1', caption: null, createdAt: new Date(), uploadedBy: null }]; };
    prisma.galleryPhoto.count = async () => 65;
    prisma.$queryRawUnsafe = async () => [{ id: 'ph1', head: 'data:image/jpeg;base64,/9j/4AAQ', len: 5000, ver: new Date('2026-01-01') }];
    const r = await call(gallery.getAlbumPhotos, { user: staff(), params: { id: 'al1' }, query: { page: '2', limit: '30' } });
    assert.strictEqual(asked.skip, 30);
    assert.ok(!asked.select.imageData, 'the image itself is never selected');
    assert.strictEqual(r.meta.totalPages, 3);
    assert.match(r.data.photos[0].imageData, /^https:\/\//);
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
