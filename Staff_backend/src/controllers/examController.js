/**
 * Staff Question Bank & Automatic Question Paper Generator Controller
 */

const {
  prisma,
  sendSuccess,
  NotFoundError,
  BusinessRuleError,
  ValidationError,
  getGradeScale,
  resolveGrade,
  resultLifecycle,
  attendanceRules,
  teachingScope,
  findList,
} = require('../../../shared');
const ExcelJS = require('exceljs');
const { buildMarksTemplate, parseMarksSheet } = require('../../../shared/exams/marksExcel');

const QUESTION_TYPES = ['MCQ', 'MULTIPLE_CORRECT', 'TRUE_FALSE', 'FILL_BLANK', 'SHORT_ANSWER', 'LONG_ANSWER'];
const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'];
const CHOICE_TYPES = ['MCQ', 'MULTIPLE_CORRECT'];
const Q_LIMIT = { questionText: 2000, explanation: 1000, chapter: 150, topic: 150, correctAnswer: 2000, option: 300, maxOptions: 8, maxMarks: 100 };
const PAPER_MAX_PER_LEVEL = 50;
const QUESTION_SELECT = {
  id: true, subjectId: true, chapter: true, topic: true, type: true, difficulty: true, questionText: true,
  explanation: true, marks: true, options: true, correctAnswer: true, createdAt: true,
};

/** Fisher–Yates, so a generated paper is a different draw each time (it used to be the first N questions). */
const shuffled = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const optionalText = (value, field, max) => {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new ValidationError(`${field} must be text`);
  const v = value.trim();
  if (v.length > max) throw new ValidationError(`${field} can be at most ${max} characters`);
  return v || null;
};

/** One question from a request body, cleaned and checked — it used to be saved exactly as sent. */
const cleanQuestion = (body) => {
  const questionText = typeof body.questionText === 'string' ? body.questionText.trim() : '';
  if (!questionText) throw new ValidationError('questionText is required');
  if (questionText.length > Q_LIMIT.questionText) throw new ValidationError(`The question can be at most ${Q_LIMIT.questionText} characters`);

  const type = body.type || 'MCQ';
  if (!QUESTION_TYPES.includes(type)) throw new ValidationError(`type must be one of ${QUESTION_TYPES.join(', ')}`);
  const difficulty = body.difficulty || 'MEDIUM';
  if (!DIFFICULTIES.includes(difficulty)) throw new ValidationError(`difficulty must be one of ${DIFFICULTIES.join(', ')}`);

  const marks = body.marks === undefined || body.marks === '' ? 1 : Number(body.marks);
  if (!Number.isFinite(marks) || marks <= 0 || marks > Q_LIMIT.maxMarks) throw new ValidationError(`marks must be more than 0 and at most ${Q_LIMIT.maxMarks}`);

  let options;
  if (CHOICE_TYPES.includes(type)) {
    if (!Array.isArray(body.options)) throw new ValidationError('A multiple-choice question needs a list of options');
    const seen = new Set();
    options = [];
    for (const raw of body.options) {
      if (typeof raw !== 'string') throw new ValidationError('Options must be text');
      const o = raw.trim();
      if (!o) continue;
      if (o.length > Q_LIMIT.option) throw new ValidationError(`An option can be at most ${Q_LIMIT.option} characters`);
      if (seen.has(o.toLowerCase())) throw new ValidationError('Two options are the same');
      seen.add(o.toLowerCase());
      options.push(o);
    }
    if (options.length < 2 || options.length > Q_LIMIT.maxOptions) throw new ValidationError(`Give between 2 and ${Q_LIMIT.maxOptions} options`);
  }

  let correctAnswer = typeof body.correctAnswer === 'string' ? body.correctAnswer.trim() : '';
  if (!correctAnswer) throw new ValidationError('correctAnswer is required');
  if (correctAnswer.length > Q_LIMIT.correctAnswer) throw new ValidationError(`The answer can be at most ${Q_LIMIT.correctAnswer} characters`);
  // the answer of a multiple-choice question is the exact text of one option (how the student practice test marks it)
  if (type === 'MCQ' && !options.includes(correctAnswer)) throw new ValidationError('The correct answer must be one of the options');
  if (type === 'TRUE_FALSE') {
    if (!/^(true|false)$/i.test(correctAnswer)) throw new ValidationError('The answer to a true / false question is True or False');
    correctAnswer = correctAnswer[0].toUpperCase() + correctAnswer.slice(1).toLowerCase();
  }

  return {
    chapter: optionalText(body.chapter, 'chapter', Q_LIMIT.chapter),
    topic: optionalText(body.topic, 'topic', Q_LIMIT.topic),
    type,
    difficulty,
    questionText,
    explanation: optionalText(body.explanation, 'explanation', Q_LIMIT.explanation),
    marks,
    options,
    correctAnswer,
  };
};

const createQuestion = async (req, res, next) => {
  try {
    const { subjectId } = req.body;
    // an empty subjectId used to match ANY of the teacher's subjects (Prisma ignores an undefined filter)
    if (!subjectId || typeof subjectId !== 'string') throw new ValidationError('subjectId is required');
    const data = cleanQuestion(req.body);

    const isAssigned = await prisma.subjectTeacherMapping.findFirst({ where: { staffId: req.user.staffId, subjectId }, select: { id: true } });
    if (!isAssigned) throw new BusinessRuleError('You are not assigned to teach this subject');

    const question = await prisma.questionBank.create({
      data: { institutionId: req.institutionId, subjectId, ...data, createdById: req.user.staffId },
      select: QUESTION_SELECT,
    });

    return sendSuccess(res, question, 'Question added to question bank', 201);
  } catch (err) {
    next(err);
  }
};

/** Question bank entries for the subjects this staff member actually teaches. */
/** Question bank entries for the subjects this staff member actually teaches. ?page=&limit= pages it (the app); ?q= searches the question text. */
const getQuestions = async (req, res, next) => {
  try {
    const { subjectId, difficulty, type } = req.query;
    if (difficulty && !DIFFICULTIES.includes(difficulty)) throw new ValidationError(`difficulty must be one of ${DIFFICULTIES.join(', ')}`);
    if (type && !QUESTION_TYPES.includes(type)) throw new ValidationError(`type must be one of ${QUESTION_TYPES.join(', ')}`);
    const term = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';

    const mappings = await prisma.subjectTeacherMapping.findMany({
      where: { staffId: req.user.staffId },
      select: { subjectId: true },
      distinct: ['subjectId'],
    });
    const subjectIds = mappings.map((m) => m.subjectId);
    if (subjectIds.length === 0) return sendSuccess(res, [], 'No subjects assigned yet');

    if (subjectId && !subjectIds.includes(subjectId)) {
      throw new BusinessRuleError('You are not assigned to teach this subject');
    }

    const { rows: questions, meta } = await findList(prisma.questionBank, {
      where: {
        institutionId: req.institutionId,
        subjectId: subjectId || { in: subjectIds },
        ...(difficulty && { difficulty }),
        ...(type && { type }),
        ...(term.length >= 2 && { questionText: { contains: term, mode: 'insensitive' } }),
      },
      // A subject can now serve several classes — no single "course" to select, so the
      // mapped classes are joined into one label (e.g. "Class 9, Class 10") for display.
      select: { ...QUESTION_SELECT, subject: { select: { name: true, code: true, classMappings: { select: { course: { select: { name: true } } } } } } },
      orderBy: { createdAt: 'desc' },
    }, req);
    const withCourseLabel = questions.map((q) => ({
      ...q,
      subject: q.subject && { ...q.subject, course: { name: q.subject.classMappings.map((m) => m.course.name).join(', ') || null } },
    }));

    return sendSuccess(res, withCourseLabel, 'Question bank retrieved successfully', 200, meta);
  } catch (err) {
    next(err);
  }
};

/** The subjects this staff member is assigned to teach — feeds Question Bank / Paper Generator dropdowns. */
const getMySubjects = async (req, res, next) => {
  try {
    const mappings = await prisma.subjectTeacherMapping.findMany({
      where: { staffId: req.user.staffId },
      include: { subject: { select: { id: true, name: true, code: true, classMappings: { select: { course: { select: { name: true } } } } } } },
      distinct: ['subjectId'],
    });
    // Same joined-classes label as getQuestions above — a subject can serve several classes now.
    const subjects = mappings
      .map((m) => m.subject && { ...m.subject, course: { name: m.subject.classMappings.map((c) => c.course.name).join(', ') || null } })
      .filter(Boolean);
    return sendSuccess(res, subjects, 'Assigned subjects retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/**
 * A question paper drawn AT RANDOM from the bank: the requested number of easy / medium / hard questions
 * of one subject (it used to be the first N stored, so every paper was the same). If the bank has fewer than
 * asked for, the paper has what exists and `shortfall` says how many are missing per level.
 */
const generateQuestionPaper = async (req, res, next) => {
  try {
    const { subjectId } = req.body;
    if (!subjectId || typeof subjectId !== 'string') throw new ValidationError('subjectId is required');
    const wanted = {};
    for (const [level, field, fallback] of [['EASY', 'easyCount', 5], ['MEDIUM', 'mediumCount', 5], ['HARD', 'hardCount', 2]]) {
      const n = req.body[field] === undefined ? fallback : Number(req.body[field]);
      if (!Number.isInteger(n) || n < 0 || n > PAPER_MAX_PER_LEVEL) throw new ValidationError(`${field} must be a whole number from 0 to ${PAPER_MAX_PER_LEVEL}`);
      wanted[level] = n;
    }
    if (wanted.EASY + wanted.MEDIUM + wanted.HARD === 0) throw new ValidationError('Ask for at least one question');

    const isAssigned = await prisma.subjectTeacherMapping.findFirst({ where: { staffId: req.user.staffId, subjectId }, select: { id: true } });
    if (!isAssigned) throw new BusinessRuleError('You are not assigned to teach this subject');

    // ids only, then draw — two small queries however big the bank is, instead of three full reads
    const pool = await prisma.questionBank.findMany({
      where: { institutionId: req.institutionId, subjectId, difficulty: { in: DIFFICULTIES } },
      select: { id: true, difficulty: true },
      take: 5000,
    });
    const chosen = [];
    const shortfall = {};
    for (const level of DIFFICULTIES) {
      const ids = shuffled(pool.filter((q) => q.difficulty === level).map((q) => q.id)).slice(0, wanted[level]);
      chosen.push(...ids);
      if (ids.length < wanted[level]) shortfall[level] = wanted[level] - ids.length;
    }
    if (chosen.length === 0) throw new BusinessRuleError('Not enough questions in Question Bank for the requested criteria');

    const rows = await prisma.questionBank.findMany({ where: { id: { in: chosen } }, select: QUESTION_SELECT });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const questions = chosen.map((id) => byId.get(id)).filter(Boolean); // easy, then medium, then hard
    const totalMarks = questions.reduce((sum, q) => sum + (q.marks || 0), 0);

    return sendSuccess(res, { totalQuestions: questions.length, totalMarks, questions, shortfall }, 'Question paper generated successfully');
  } catch (err) {
    next(err);
  }
};

/** Exam schedules for subjects this staff member is actually assigned to teach — their "exam duties". */
const getMySchedules = async (req, res, next) => {
  try {
    const mappings = await prisma.subjectTeacherMapping.findMany({
      where: { staffId: req.user.staffId },
      select: { subjectId: true },
    });
    const subjectIds = [...new Set(mappings.map((m) => m.subjectId))];
    if (subjectIds.length === 0) return sendSuccess(res, [], 'No exam duties assigned yet');

    const schedules = await prisma.examSchedule.findMany({
      where: { subjectId: { in: subjectIds }, exam: { institutionId: req.institutionId } },
      include: {
        subject: { select: { name: true, code: true } },
        exam: { select: { name: true, examType: true } },
        _count: { select: { studentMarks: true } },
      },
      orderBy: { examDate: 'asc' },
    });

    return sendSuccess(res, schedules, 'Exam duties retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/** Student roster (+ any marks already entered) for one of this staff member's exam schedules. */
const getRoster = async (req, res, next) => {
  try {
    const { scheduleId } = req.params;

    const schedule = await prisma.examSchedule.findFirst({
      where: { id: scheduleId, exam: { institutionId: req.institutionId } },
      include: { subject: true, exam: true },
    });
    if (!schedule) throw new NotFoundError('Exam schedule not found');

    // Only students of the classes where this teacher teaches this subject
    const { where: markable } = await teachingScope.getMarkableStudentFilter(req.user, req.institutionId, schedule);

    const [students, marks] = await Promise.all([
      prisma.student.findMany({
        where: markable,
        select: { id: true, firstName: true, lastName: true, rollNumber: true, section: { select: { name: true } } },
        orderBy: { rollNumber: 'asc' },
      }),
      prisma.studentMark.findMany({ where: { examScheduleId: scheduleId } }),
    ]);

    const marksByStudent = Object.fromEntries(marks.map((m) => [m.studentId, m]));
    const roster = students.map((s) => ({ ...s, mark: marksByStudent[s.id] || null }));

    return sendSuccess(res, { schedule, roster }, 'Marks roster retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/** Validates one mark row before it's ever written — outside [0, maxMarks] is rejected
 * rather than silently clamped, so a bad value never reaches an average/rank/SGPA. */
const validateMarkValue = (marksObtained, maxMarks, studentLabel) => {
  if (Number.isNaN(marksObtained)) throw new ValidationError(`Invalid marks for ${studentLabel}`);
  if (marksObtained < 0 || marksObtained > maxMarks) {
    throw new ValidationError(`Marks for ${studentLabel} must be between 0 and ${maxMarks}`);
  }
};

/** Staff enters/corrects marks for their own subject's exam schedule. */
const saveMarks = async (req, res, next) => {
  try {
    const { scheduleId } = req.params;
    const { marks } = req.body; // [{ studentId, marksObtained, isAbsent, remarks }]
    if (!Array.isArray(marks)) throw new ValidationError('marks must be an array');

    const schedule = await prisma.examSchedule.findFirst({ where: { id: scheduleId, exam: { institutionId: req.institutionId } } });
    if (!schedule) throw new NotFoundError('Exam schedule not found');

    // This subject, this class, and every student one this teacher teaches it to
    const { where: markable } = await teachingScope.getMarkableStudentFilter(req.user, req.institutionId, schedule);
    await teachingScope.assertStudentsMarkable(marks.map((m) => m.studentId), markable);
    if (schedule.isPublished) {
      throw new BusinessRuleError('These marks are already published and locked. Ask your Institute Admin to unlock this subject for correction, then re-publish once you\'re done.');
    }
    await resultLifecycle.assertMarksEditable(schedule, req.institutionId);

    const scale = await getGradeScale(req.institutionId);

    const rows = marks.filter((m) => m.isAbsent || (m.marksObtained !== null && m.marksObtained !== undefined && m.marksObtained !== ''));
    rows.forEach((m) => {
      if (!m.isAbsent) validateMarkValue(Number(m.marksObtained), schedule.maxMarks, `student ${m.studentId}`);
    });

    await prisma.$transaction(
      rows.map((m) => {
        const isAbsent = !!m.isAbsent;
        const marksObtained = isAbsent ? 0 : Number(m.marksObtained);
        const grade = isAbsent ? 'AB' : resolveGrade(scale, marksObtained, schedule.maxMarks);
        return prisma.studentMark.upsert({
          where: { examScheduleId_studentId: { examScheduleId: scheduleId, studentId: m.studentId } },
          create: { examScheduleId: scheduleId, studentId: m.studentId, marksObtained, grade, isAbsent, remarks: m.remarks || null },
          update: { marksObtained, grade, isAbsent, remarks: m.remarks || null },
        });
      })
    );

    return sendSuccess(res, null, 'Marks saved successfully');
  } catch (err) {
    next(err);
  }
};

/** Marks a staff member's own exam schedule as published — visible to Student/Parent portals. */
const publishMarks = async (req, res, next) => {
  try {
    const { scheduleId } = req.params;

    const schedule = await prisma.examSchedule.findFirst({ where: { id: scheduleId, exam: { institutionId: req.institutionId } } });
    if (!schedule) throw new NotFoundError('Exam schedule not found');

    await teachingScope.getMarkableStudentFilter(req.user, req.institutionId, schedule);

    const marksCount = await prisma.studentMark.count({ where: { examScheduleId: scheduleId } });
    if (marksCount === 0) throw new BusinessRuleError('Enter marks for at least one student before publishing');
    await resultLifecycle.assertPublishable(schedule, req.institutionId);

    const updated = await prisma.examSchedule.update({
      where: { id: scheduleId },
      data: { isPublished: true, publishedAt: new Date() },
    });

    return sendSuccess(res, updated, 'Marks published successfully — now visible to students and parents');
  } catch (err) {
    next(err);
  }
};

/** Parses an uploaded .xlsx/.csv of marks (Roll Number, Marks Obtained, Absent) into a
 * previewable, validated row set for one of this staff member's own subjects — nothing
 * is written yet, they review it in the normal marks-entry grid and hit Save Marks. */
const marksImportContext = async (req) => {
  const schedule = await prisma.examSchedule.findFirst({
    where: { id: req.params.scheduleId, exam: { institutionId: req.institutionId } },
    include: { subject: true, exam: true, course: { select: { name: true } } },
  });
  if (!schedule) throw new NotFoundError('Exam schedule not found');
  const students = await prisma.student.findMany({
    where: (await teachingScope.getMarkableStudentFilter(req.user, req.institutionId, schedule)).where,
    select: { id: true, firstName: true, lastName: true, rollNumber: true, admissionNumber: true, section: { select: { name: true } } },
  });
  return { schedule, students };
};

/** Excel template for this subject's marks — the roster pre-filled (+ marks already saved). */
const getMarksTemplate = async (req, res, next) => {
  try {
    const { schedule, students } = await marksImportContext(req);
    const marks = await prisma.studentMark.findMany({ where: { examScheduleId: schedule.id, studentId: { in: students.map((s) => s.id) } } });
    const buffer = await buildMarksTemplate({ schedule, students, marks });
    const safe = (v) => String(v || '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Marks_${safe(schedule.exam?.name)}_${safe(schedule.subject?.name)}_${safe(schedule.course?.name)}.xlsx"`);
    return res.send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
};

/** Reads an uploaded marks sheet (.xlsx / .csv) — nothing is saved; the rows go to the grid for review. */
const parseMarksImport = async (req, res, next) => {
  try {
    if (!req.file) throw new ValidationError('No file uploaded. Attach an .xlsx or .csv file as "file".');
    const { schedule, students } = await marksImportContext(req);
    const result = await parseMarksSheet({ buffer: req.file.buffer, originalName: req.file.originalname, schedule, students });
    const { matched, errors, skipped } = result;
    return sendSuccess(res, result, `${matched.length} row(s) read, ${errors.length} error(s)${skipped ? `, ${skipped} left blank` : ''} — review below, nothing is saved yet`);
  } catch (err) {
    next(err);
  }
};

/** Average marks % per subject this staff member teaches. A subject can be mapped to
 * several classes at once now, so "courseName" lists every class it's mapped to —
 * marks themselves are still correctly scoped per class via each ExamSchedule's own courseId. */
const getSubjectPerformance = async (req, res, next) => {
  try {
    const mappings = await prisma.subjectTeacherMapping.findMany({
      where: { staffId: req.user.staffId },
      select: { subjectId: true },
      distinct: ['subjectId'],
    });
    const subjectIds = mappings.map((m) => m.subjectId);
    if (subjectIds.length === 0) return sendSuccess(res, [], 'No subject performance data yet');

    const subjects = await prisma.subject.findMany({
      where: { id: { in: subjectIds } },
      select: { id: true, name: true, classMappings: { select: { course: { select: { name: true } } } } },
    });

    // every subject's marks in one query (not one per subject), grouped here
    const allMarks = await prisma.studentMark.findMany({
      where: { examSchedule: { subjectId: { in: subjects.map((s) => s.id) }, exam: { institutionId: req.institutionId } }, isAbsent: false },
      select: { marksObtained: true, examSchedule: { select: { subjectId: true, maxMarks: true } } },
    });
    const marksBy = new Map();
    allMarks.forEach((m) => {
      if (!marksBy.has(m.examSchedule.subjectId)) marksBy.set(m.examSchedule.subjectId, []);
      marksBy.get(m.examSchedule.subjectId).push(m);
    });
    const results = subjects.map((s) => {
      const courseName = s.classMappings.map((m) => m.course.name).join(', ') || null;
      const marks = marksBy.get(s.id) || [];
      if (marks.length === 0) return { subjectId: s.id, subjectName: s.name, courseName, avgPercentage: null, studentCount: 0 };

      const totalPct = marks.reduce((sum, m) => sum + (m.marksObtained / m.examSchedule.maxMarks) * 100, 0);
      return {
        subjectId: s.id,
        subjectName: s.name,
        courseName,
        avgPercentage: Number((totalPct / marks.length).toFixed(1)),
        studentCount: marks.length,
      };
    });

    return sendSuccess(res, results, 'Subject performance retrieved');
  } catch (err) {
    next(err);
  }
};

/** Per-student attendance % and average marks % across all of this staff member's assigned
 * classes and subjects — the single real data source for the Performance section pages
 * (progress tracker, weak students, top performers, attendance-vs-marks). */
const getStudentPerformanceSummary = async (req, res, next) => {
  try {
    const mappings = await prisma.subjectTeacherMapping.findMany({
      where: { staffId: req.user.staffId },
      select: { sectionId: true, subjectId: true },
    });
    const sectionIds = [...new Set(mappings.map((m) => m.sectionId).filter(Boolean))];
    const subjectIds = [...new Set(mappings.map((m) => m.subjectId))];
    if (sectionIds.length === 0) return sendSuccess(res, [], 'No assigned classes yet');

    const students = await prisma.student.findMany({
      where: { sectionId: { in: sectionIds }, status: 'ACTIVE' },
      select: { id: true, firstName: true, lastName: true, rollNumber: true, admissionNumber: true, gender: true, status: true, section: { select: { name: true } } },
      orderBy: { rollNumber: 'asc' },
    });
    const studentIds = students.map((s) => s.id);

    const [attendanceRecords, marks] = await Promise.all([
      prisma.attendanceRecord.findMany({
        where: { studentId: { in: studentIds }, session: { sectionId: { in: sectionIds }, takenById: req.user.staffId } },
        select: { studentId: true, status: true },
      }),
      prisma.studentMark.findMany({
        where: { studentId: { in: studentIds }, examSchedule: { subjectId: { in: subjectIds } }, isAbsent: false },
        select: { studentId: true, marksObtained: true, examSchedule: { select: { maxMarks: true } } },
      }),
    ]);

    const attStats = {};
    attendanceRecords.forEach((r) => {
      if (!attStats[r.studentId]) attStats[r.studentId] = { total: 0, present: 0 };
      attStats[r.studentId].total += 1;
      if (attendanceRules.isAttended(r.status)) attStats[r.studentId].present += 1;
    });

    const markStats = {};
    marks.forEach((m) => {
      if (!markStats[m.studentId]) markStats[m.studentId] = { totalPct: 0, count: 0 };
      markStats[m.studentId].totalPct += (m.marksObtained / m.examSchedule.maxMarks) * 100;
      markStats[m.studentId].count += 1;
    });

    const summary = students.map((s) => ({
      id: s.id,
      rollNo: s.rollNumber || s.admissionNumber,
      name: `${s.firstName} ${s.lastName}`,
      gender: s.gender === 'MALE' ? 'M' : s.gender === 'FEMALE' ? 'F' : '—',
      class: s.section?.name,
      status: s.status === 'ACTIVE' ? 'Active' : s.status,
      attendancePercent: attStats[s.id] ? Math.round((attStats[s.id].present / attStats[s.id].total) * 100) : null,
      avgMarksPercent: markStats[s.id] ? Math.round(markStats[s.id].totalPct / markStats[s.id].count) : null,
    }));

    return sendSuccess(res, summary, 'Student performance summary retrieved successfully');
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Result lifecycle - teacher submits / raises corrections on their own subject;
// HOD / Exam Admin verify, return and (Exam Admin) approve, gated by permission.
// ============================================================
const assertAssignedTeacher = async (req, scheduleId) => {
  const schedule = await prisma.examSchedule.findFirst({ where: { id: scheduleId, exam: { institutionId: req.institutionId } } });
  if (!schedule) throw new NotFoundError('Exam schedule not found');
  // the subject teacher of this subject for this class (course), not just any class
  await teachingScope.getMarkableStudentFilter(req.user, req.institutionId, schedule);
  return schedule;
};

const submitMarks = async (req, res, next) => {
  try {
    await assertAssignedTeacher(req, req.params.scheduleId);
    const result = await resultLifecycle.submitMarks({ scheduleId: req.params.scheduleId, institutionId: req.institutionId, userId: req.user.id });
    const note = result.missing > 0 ? ` (${result.missing} student${result.missing === 1 ? '' : 's'} still without marks)` : '';
    return sendSuccess(res, result, `Marks submitted for verification${note}`);
  } catch (err) {
    next(err);
  }
};

const reviewerHandler = (fn, message) => async (req, res, next) => {
  try {
    const result = await fn({ scheduleId: req.params.scheduleId, institutionId: req.institutionId, userId: req.user.id, remarks: req.body?.remarks });
    return sendSuccess(res, result, message);
  } catch (err) {
    next(err);
  }
};

const verifyMarks = reviewerHandler(resultLifecycle.verifyMarks, 'Marks verified');
const approveMarks = reviewerHandler(resultLifecycle.approveMarks, 'Marks approved - ready to publish');
const returnMarks = reviewerHandler(resultLifecycle.returnMarks, 'Marks returned to the teacher for changes');

const getReviewQueue = async (req, res, next) => {
  try {
    const { status } = req.query;
    const schedules = await prisma.examSchedule.findMany({
      where: {
        exam: { institutionId: req.institutionId },
        isPublished: false,
        markStatus: { in: status ? [status] : ['SUBMITTED', 'VERIFIED'] },
      },
      include: {
        subject: { select: { name: true, code: true } },
        course: { select: { name: true } },
        exam: { select: { name: true, examType: true } },
        _count: { select: { studentMarks: true } },
      },
      orderBy: [{ submittedAt: 'asc' }],
    });
    return sendSuccess(res, schedules, 'Review queue retrieved');
  } catch (err) {
    next(err);
  }
};

const createCorrectionRequest = async (req, res, next) => {
  try {
    const schedule = await assertAssignedTeacher(req, req.params.scheduleId);
    const { studentId, newMarks, newIsAbsent, reason } = req.body;
    const { where: markable } = await teachingScope.getMarkableStudentFilter(req.user, req.institutionId, schedule);
    await teachingScope.assertStudentsMarkable([studentId], markable);
    const request = await resultLifecycle.createCorrectionRequest({
      scheduleId: req.params.scheduleId,
      institutionId: req.institutionId,
      userId: req.user.id,
      studentId,
      newMarks,
      newIsAbsent,
      reason,
    });
    return sendSuccess(res, request, 'Correction request sent for approval', 201);
  } catch (err) {
    next(err);
  }
};

const getMyCorrectionRequests = async (req, res, next) => {
  try {
    const requests = await resultLifecycle.listCorrectionRequests({
      institutionId: req.institutionId,
      scheduleId: req.query.scheduleId,
      requestedById: req.user.id,
    });
    return sendSuccess(res, requests, 'Correction requests retrieved');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createQuestion,
  getQuestions,
  getMySubjects,
  generateQuestionPaper,
  getMySchedules,
  getRoster,
  saveMarks,
  publishMarks,
  parseMarksImport,
  getMarksTemplate,
  getSubjectPerformance,
  getStudentPerformanceSummary,
  submitMarks,
  verifyMarks,
  approveMarks,
  returnMarks,
  getReviewQueue,
  createCorrectionRequest,
  getMyCorrectionRequests,
};
