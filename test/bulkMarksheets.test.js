/**
 * Whole-class marksheets PDF (shared/exams/bulkMarksheets.js + GET /exams/:examId/marksheets.pdf)
 * against the real seeded database: a throw-away class of three — a topper, one who fails a subject and
 * is absent in another, and one with no marks — then the real PDF is rendered and checked.
 * Everything it creates is removed at the end.
 */
const assert = require('assert');
const { PassThrough } = require('stream');
const prisma = require('../shared/database/client');
const { admitStudentWithinTx } = require('../IntituteAdmin_Backend/src/controllers/studentController');
const { getClassMarksheetsPdf } = require('../IntituteAdmin_Backend/src/controllers/examController');
const { buildMarksheet } = require('../shared/exams/marksheet');
const bulk = require('../shared/exams/bulkMarksheets');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const tag = `bm${Date.now()}`;
const made = { students: [], users: [], subjects: [], section: null, exam: null };

/** Calls the controller with a response that collects the streamed bytes. */
const download = (req) => new Promise((resolve) => {
  const res = new PassThrough();
  const chunks = [];
  res.headers = {};
  res.headersSent = false;
  res.statusCode = 200;
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { resolve({ status: res.statusCode, body: b }); return res; };
  res.on('data', (c) => { res.headersSent = true; chunks.push(c); });
  res.on('end', () => resolve({ status: 200, headers: res.headers, pdf: Buffer.concat(chunks) }));
  getClassMarksheetsPdf({ params: { examId: req.examId }, query: req.query, institutionId: req.institutionId, user: { id: req.userId } }, res,
    (err) => resolve({ status: err.statusCode || 500, body: { message: err.message } }));
});
const pages = (buf) => (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN' }, select: { id: true } });
  const base = await prisma.section.findFirst({ where: { semester: { course: { institutionId: inst.id } } }, select: { semesterId: true, semester: { select: { courseId: true, academicYearId: true } } } });
  try {
    made.section = await prisma.section.create({ data: { semesterId: base.semesterId, name: `BM ${tag}` } });
    const admit = async (first, roll) => {
      const r = await prisma.$transaction((tx) => admitStudentWithinTx(tx, inst.id, admin.id, {
        firstName: first, lastName: tag, email: `${tag}.${first}@bm.test`, dob: '2011-01-01', gender: 'MALE', sectionId: made.section.id, courseId: base.semester.courseId, rollNumber: roll,
      }));
      made.students.push(r.student.id); made.users.push(r.user.id);
      return r.student;
    };
    const top = await admit('Top', '1'); const weak = await admit('Weak', '2'); const none = await admit('None', '3');
    for (const n of ['Maths', 'Science']) made.subjects.push(await prisma.subject.create({ data: { institutionId: inst.id, code: `${n[0]}${Date.now()}`, name: `${n} ${tag}`, credits: 4 } }));
    const year = base.semester.academicYearId || (await prisma.academicYear.findFirst({ where: { institutionId: inst.id }, select: { id: true } })).id;
    made.exam = await prisma.exam.create({ data: { institutionId: inst.id, academicYearId: year, name: `Term 1 ${tag}`, examType: 'UNIT_TEST', startDate: new Date(), endDate: new Date() } });
    const [maths, science] = await Promise.all(made.subjects.map((s) => prisma.examSchedule.create({ data: { examId: made.exam.id, subjectId: s.id, courseId: base.semester.courseId, examDate: new Date(), startTime: '10:00', endTime: '12:00', maxMarks: 100, passMarks: 35 } })));
    await prisma.studentMark.createMany({ data: [
      { examScheduleId: maths.id, studentId: top.id, marksObtained: 92 }, { examScheduleId: science.id, studentId: top.id, marksObtained: 88 },
      { examScheduleId: maths.id, studentId: weak.id, marksObtained: 20 }, { examScheduleId: science.id, studentId: weak.id, marksObtained: 0, isAbsent: true },
    ] });

    await test('the class: ranks, pass / fail, class average, and who has no marks', async () => {
      const d = await bulk.collect({ institutionId: inst.id, examId: made.exam.id, sectionId: made.section.id });
      assert.strictEqual(d.sheets.length, 2);
      assert.deepStrictEqual(d.noMarks.map((s) => s.firstName), ['None']);
      const t = d.sheets.find((s) => s.student.id === top.id);
      const w = d.sheets.find((s) => s.student.id === weak.id);
      assert.strictEqual(t.rank, 1); assert.strictEqual(w.rank, 2);
      assert.strictEqual(t.percent, 90, 'average of 92 and 88');
      assert.strictEqual(w.percent, 20, 'the absent subject is left out of the percentage');
      assert.strictEqual(t.passed, true); assert.strictEqual(w.passed, false);
      assert.deepStrictEqual([d.summary.students, d.summary.withMarks, d.summary.passed, d.summary.failed, d.summary.passPercent], [3, 2, 1, 1, 50]);
      assert.strictEqual(d.summary.toppers[0].name, `Top ${tag}`);
    });

    await test('every page shows exactly the single marksheet\'s numbers (one calculation)', async () => {
      const d = await bulk.collect({ institutionId: inst.id, examId: made.exam.id, sectionId: made.section.id });
      for (const sh of d.sheets) {
        const single = await buildMarksheet({ institutionId: inst.id, studentId: sh.student.id, examId: made.exam.id });
        assert.deepStrictEqual(sh.subjects, single.subjects);
        assert.strictEqual(sh.sgpa, single.sgpa);
        assert.strictEqual(sh.cgpa, single.cgpa);
      }
    });

    await test('the download is a real PDF: summary page + one page per student with marks', async () => {
      const r = await download({ examId: made.exam.id, query: { sectionId: made.section.id }, institutionId: inst.id, userId: admin.id });
      assert.ok(r.pdf, JSON.stringify(r.body));
      assert.strictEqual(r.pdf.slice(0, 5).toString(), '%PDF-');
      assert.strictEqual(r.headers['content-type'], 'application/pdf');
      assert.ok(/attachment; filename="Marksheets_Term_1_/.test(r.headers['content-disposition']), r.headers['content-disposition']);
      assert.strictEqual(pages(r.pdf), 3, 'summary + Top + Weak (None has no page)');
      assert.strictEqual(r.headers['x-no-marks'], '1');
    });

    await test('a big class stays one page per student (60 students → 61+ pages, summary may continue)', async () => {
      const d = await bulk.collect({ institutionId: inst.id, examId: made.exam.id, sectionId: made.section.id });
      const many = { ...d, sheets: Array.from({ length: 60 }, (_, i) => ({ ...d.sheets[i % 2], rank: i + 1 })) };
      const out = new PassThrough(); const chunks = [];
      out.on('data', (c) => chunks.push(c));
      const r = await bulk.writeClassMarksheetsPdf(many, out);
      assert.strictEqual(r.students, 60);
      assert.ok(r.pages >= 61 && r.pages <= 63, `pages: ${r.pages}`);
      assert.strictEqual(pages(Buffer.concat(chunks)), r.pages);
    });

    await test('another institution cannot print this class; a class without marks is refused', async () => {
      const other = await prisma.institution.findFirst({ where: { NOT: { id: inst.id } }, select: { id: true } });
      if (other) {
        const r = await download({ examId: made.exam.id, query: { sectionId: made.section.id }, institutionId: other.id, userId: admin.id });
        assert.strictEqual(r.status, 404);
      }
      await prisma.studentMark.deleteMany({ where: { studentId: { in: made.students } } });
      const empty = await download({ examId: made.exam.id, query: { sectionId: made.section.id }, institutionId: inst.id, userId: admin.id });
      assert.strictEqual(empty.status, 400);
      assert.ok(/No marks/.test(empty.body.message));
      const noSection = await download({ examId: made.exam.id, query: {}, institutionId: inst.id, userId: admin.id });
      assert.strictEqual(noSection.status, 400);
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    await prisma.studentMark.deleteMany({ where: { studentId: { in: made.students } } }).catch(() => {});
    if (made.exam) { await prisma.examSchedule.deleteMany({ where: { examId: made.exam.id } }).catch(() => {}); await prisma.exam.delete({ where: { id: made.exam.id } }).catch(() => {}); }
    const links = await prisma.parentStudent.findMany({ where: { studentId: { in: made.students } }, select: { parentId: true, parent: { select: { userId: true } } } }).catch(() => []);
    await prisma.student.deleteMany({ where: { id: { in: made.students } } }).catch(() => {});
    await prisma.parent.deleteMany({ where: { id: { in: links.map((l) => l.parentId) } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [...made.users, ...links.map((l) => l.parent.userId)] } } }).catch(() => {});
    await prisma.subject.deleteMany({ where: { id: { in: made.subjects.map((s) => s.id) } } }).catch(() => {});
    if (made.section) await prisma.section.delete({ where: { id: made.section.id } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { OR: [{ entityId: { in: made.students } }, { action: 'MARKSHEETS_PDF', entityId: made.exam?.id }] } }).catch(() => {});
  }
  console.log('Whole-class marksheets PDF');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
