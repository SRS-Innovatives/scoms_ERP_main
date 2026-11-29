/**
 * Examination → Class Marks Upload: one Excel sheet with every subject of an exam for a class.
 * The logic lives in shared/exams/classMarksExcel.js; this only wires it to HTTP.
 *
 *   GET  /exams/:examId/class-marks/options            classes (and their sections) this exam is scheduled for
 *   GET  /exams/:examId/class-marks/template?courseId=&sectionId=
 *   POST /exams/:examId/class-marks/preview  (file, courseId, sectionId)   — nothing saved
 *   POST /exams/:examId/class-marks          { courseId, sectionId, entries } — saves
 */
const { prisma, sendSuccess, ValidationError, NotFoundError } = require('../../../shared');
const { loadClassContext, buildClassTemplate, parseClassSheet, saveClassMarks } = require('../../../shared/exams/classMarksExcel');

const ctxFrom = (req, src) => loadClassContext(prisma, {
  institutionId: req.institutionId,
  examId: req.params.examId,
  courseId: src.courseId,
  sectionId: src.sectionId || null,
});

const getOptions = async (req, res, next) => {
  try {
    const exam = await prisma.exam.findFirst({ where: { id: req.params.examId, institutionId: req.institutionId }, select: { id: true } });
    if (!exam) throw new NotFoundError('Exam not found');
    const schedules = await prisma.examSchedule.findMany({
      where: { examId: exam.id },
      select: {
        courseId: true,
        subject: { select: { name: true } },
        course: { select: { name: true, semesters: { select: { sections: { select: { id: true, name: true }, orderBy: { name: 'asc' } } } } } },
      },
    });
    const byCourse = new Map();
    schedules.forEach((s) => {
      const c = byCourse.get(s.courseId) || { courseId: s.courseId, name: s.course.name, sections: s.course.semesters.flatMap((x) => x.sections), subjects: [] };
      c.subjects.push(s.subject.name);
      byCourse.set(s.courseId, c);
    });
    const classes = [...byCourse.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return sendSuccess(res, classes, 'Classes retrieved');
  } catch (err) {
    next(err);
  }
};

const getTemplate = async (req, res, next) => {
  try {
    const ctx = await ctxFrom(req, req.query);
    const buffer = await buildClassTemplate(ctx);
    const safe = (v) => String(v || '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Class_Marks_${safe(ctx.exam.name)}_${safe(ctx.course.name)}${ctx.section ? `_${safe(ctx.section.name)}` : ''}.xlsx"`);
    return res.send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
};

const preview = async (req, res, next) => {
  try {
    if (!req.file) throw new ValidationError('No file uploaded. Attach the filled .xlsx (or .csv) as "file".');
    const ctx = await ctxFrom(req, req.body);
    const result = await parseClassSheet({ buffer: req.file.buffer, originalName: req.file.originalname, ctx });
    return sendSuccess(res, result, `${result.entries.length} mark(s) to save, ${result.unchanged} unchanged, ${result.errors.length} problem(s) — nothing is saved yet`);
  } catch (err) {
    next(err);
  }
};

const save = async (req, res, next) => {
  try {
    const ctx = await ctxFrom(req, req.body);
    const result = await saveClassMarks(prisma, { institutionId: req.institutionId, userId: req.user.id, ctx, entries: req.body.entries });
    return sendSuccess(res, result, `${result.saved} mark(s) saved`);
  } catch (err) {
    next(err);
  }
};

module.exports = { getOptions, getTemplate, preview, save };
