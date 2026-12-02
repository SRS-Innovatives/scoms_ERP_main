/**
 * Institute Admin Examination Controller
 *
 * Exam → ExamSchedule (per subject) → StudentMark. Staff enters marks for their
 * assigned subjects (Staff_backend); Institute Admin owns exam/schedule setup,
 * oversight/override of marks, and publishing results (only published marks are
 * visible on the Student portal).
 */
const {
  prisma,
  sendSuccess,
  NotFoundError,
  ValidationError,
  BusinessRuleError,
  getGradeScale,
  resolveGrade,
  computeGrade,
  resolveRoom,
  resultLifecycle,
} = require('../../../shared');
const { buildMarksheet } = require('../../../shared/exams/marksheet');
const bulkMarksheets = require('../../../shared/exams/bulkMarksheets');
const { electiveStudentFilter } = require('../../../shared/academic/electives');
const ExcelJS = require('exceljs');
const { buildMarksTemplate, parseMarksSheet } = require('../../../shared/exams/marksExcel');

// ============================================================
// Exams
// ============================================================
const getExams = async (req, res, next) => {
  try {
    const exams = await prisma.exam.findMany({
      where: { institutionId: req.institutionId },
      include: {
        academicYear: { select: { yearName: true } },
        conductedByInstitution: { select: { id: true, name: true } },
        _count: { select: { schedules: true } },
      },
      orderBy: { startDate: 'desc' },
    });
    return sendSuccess(res, exams, 'Exams retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/**
 * Internal / external tagging (see shared/exams/marksheet.js):
 *   assessmentType   GENERAL (default) | INTERNAL | EXTERNAL
 *   internalExamIds  EXTERNAL only — INTERNAL exams of the same academic year whose
 *                    average forms the internal part of the final result
 */
const ASSESSMENT_TYPES = ['GENERAL', 'INTERNAL', 'EXTERNAL'];
const parseAssessment = async (body, { institutionId, academicYearId, examId = null }) => {
  const assessmentType = body.assessmentType || 'GENERAL';
  if (!ASSESSMENT_TYPES.includes(assessmentType)) throw new ValidationError(`assessmentType must be one of ${ASSESSMENT_TYPES.join(', ')}`);
  if (assessmentType !== 'EXTERNAL') {
    if (Array.isArray(body.internalExamIds) && body.internalExamIds.length) throw new ValidationError('Only an External exam can list internal exams');
    return { assessmentType, internalExamIds: null };
  }
  const ids = [...new Set(Array.isArray(body.internalExamIds) ? body.internalExamIds : [])].filter((x) => x !== examId);
  if (ids.length) {
    const found = await prisma.exam.findMany({ where: { id: { in: ids }, institutionId, academicYearId, assessmentType: 'INTERNAL' }, select: { id: true } });
    if (found.length !== ids.length) throw new ValidationError('Internal exams must be Internal-type exams of the same academic year');
  }
  return { assessmentType, internalExamIds: ids.length ? ids : null };
};

/** PATCH /exams/:id/assessment { assessmentType, internalExamIds } */
const setExamAssessment = async (req, res, next) => {
  try {
    const existing = await prisma.exam.findFirst({ where: { id: req.params.id, institutionId: req.institutionId } });
    if (!existing) throw new NotFoundError('Exam not found');
    const assessment = await parseAssessment(req.body, { institutionId: req.institutionId, academicYearId: existing.academicYearId, examId: existing.id });
    if (existing.assessmentType === 'INTERNAL' && assessment.assessmentType !== 'INTERNAL') {
      const usedBy = await prisma.exam.findMany({ where: { institutionId: req.institutionId, assessmentType: 'EXTERNAL' }, select: { name: true, internalExamIds: true } });
      const dependants = usedBy.filter((e) => Array.isArray(e.internalExamIds) && e.internalExamIds.includes(existing.id));
      if (dependants.length) throw new ValidationError(`"${existing.name}" counts towards ${dependants.map((d) => `"${d.name}"`).join(', ')} — remove it there first`);
    }
    const exam = await prisma.exam.update({ where: { id: existing.id }, data: assessment });
    return sendSuccess(res, exam, 'Exam type updated');
  } catch (err) {
    next(err);
  }
};

const createExam = async (req, res, next) => {
  try {
    const { name, examType, academicYearId, startDate, endDate } = req.body;
    if (!name || !academicYearId || !startDate || !endDate) throw new ValidationError('name, academicYearId, startDate, endDate are required');

    const year = await prisma.academicYear.findFirst({ where: { id: academicYearId, institutionId: req.institutionId } });
    if (!year) throw new NotFoundError('Academic year not found or access denied');

    // A plain (non-autonomous) College's exams are really set/owned by its affiliating
    // University — default the conducting authority to that link when one exists. A
    // School, University, or Autonomous College always conducts its own.
    const self = await prisma.institution.findUnique({
      where: { id: req.institutionId },
      select: { type: true, affiliatedUniversityId: true },
    });
    const conductedByInstitutionId = self.type === 'COLLEGE' ? self.affiliatedUniversityId || null : null;

    const assessment = await parseAssessment(req.body, { institutionId: req.institutionId, academicYearId });

    const exam = await prisma.exam.create({
      data: {
        institutionId: req.institutionId,
        name,
        examType: examType || 'UNIT_TEST',
        academicYearId,
        startDate: new Date(startDate),
        endDate: new Date(endDate),
        conductedByInstitutionId,
        ...assessment,
      },
      include: { conductedByInstitution: { select: { id: true, name: true } } },
    });
    return sendSuccess(res, exam, 'Exam created successfully', 201);
  } catch (err) {
    next(err);
  }
};

const updateExamStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const existing = await prisma.exam.findFirst({ where: { id, institutionId: req.institutionId } });
    if (!existing) throw new NotFoundError('Exam not found');

    const exam = await prisma.exam.update({ where: { id }, data: { status } });
    return sendSuccess(res, exam, 'Exam status updated successfully');
  } catch (err) {
    next(err);
  }
};

/** PATCH /exams/:id/hall-tickets { released } — students can download their hall ticket
 * only after the admin releases it (and only while the exam is scheduled / ongoing). */
const setHallTicketRelease = async (req, res, next) => {
  try {
    const { id } = req.params;
    const released = req.body.released === true || req.body.released === 'true';
    const existing = await prisma.exam.findFirst({ where: { id, institutionId: req.institutionId } });
    if (!existing) throw new NotFoundError('Exam not found');
    const exam = await prisma.exam.update({ where: { id }, data: { hallTicketsReleased: released } });
    prisma.auditLog.create({
      data: { institutionId: req.institutionId, userId: req.user.id, action: released ? 'HALL_TICKETS_RELEASED' : 'HALL_TICKETS_WITHDRAWN', module: 'EXAMINATION', entity: 'Exam', entityId: id },
    }).catch(() => {});
    return sendSuccess(res, exam, released ? `Hall tickets released — students can now download them for "${exam.name}"` : `Hall tickets withdrawn for "${exam.name}"`);
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Exam Schedules (per subject)
// ============================================================
const getSchedules = async (req, res, next) => {
  try {
    const { examId } = req.query;
    const schedules = await prisma.examSchedule.findMany({
      where: { exam: { institutionId: req.institutionId }, ...(examId && { examId }) },
      include: {
        subject: { select: { name: true, code: true } },
        course: { select: { name: true } }, // the schedule's own class now, not derived from the subject
        exam: { select: { name: true, examType: true } },
        _count: { select: { studentMarks: true } },
      },
      orderBy: { examDate: 'asc' },
    });
    return sendSuccess(res, schedules, 'Exam schedules retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const createSchedule = async (req, res, next) => {
  try {
    const { examId, subjectId, courseId, examDate, startTime, endTime, maxMarks, passMarks, roomNumber, roomId } = req.body;
    if (!examId || !subjectId || !courseId || !examDate) throw new ValidationError('examId, subjectId, courseId, examDate are required');

    const exam = await prisma.exam.findFirst({ where: { id: examId, institutionId: req.institutionId } });
    if (!exam) throw new NotFoundError('Exam not found or access denied');
    const room = await resolveRoom(roomId, req.institutionId);

    // A subject now serves several classes — courseId says explicitly which one this
    // particular exam schedule is for, so it must actually be mapped to that subject.
    const mapping = await prisma.subjectClassMapping.findFirst({
      where: { subjectId, courseId, subject: { institutionId: req.institutionId }, course: { institutionId: req.institutionId } },
    });
    if (!mapping) throw new ValidationError('This subject is not mapped to the selected class — map it first under Subject Setup');

    const schedule = await prisma.examSchedule.create({
      data: {
        examId,
        subjectId,
        courseId,
        examDate: new Date(examDate),
        startTime: startTime || '',
        endTime: endTime || '',
        maxMarks: Number(maxMarks) || 100,
        passMarks: Number(passMarks) || 35,
        roomNumber: roomNumber || room?.roomNumber || null,
        roomId: room?.id || null,
      },
    });
    return sendSuccess(res, schedule, 'Exam schedule created successfully', 201);
  } catch (err) {
    next(err);
  }
};

const deleteSchedule = async (req, res, next) => {
  try {
    const { id } = req.params;
    const existing = await prisma.examSchedule.findFirst({ where: { id, exam: { institutionId: req.institutionId } } });
    if (!existing) throw new NotFoundError('Exam schedule not found');
    await prisma.examSchedule.delete({ where: { id } });
    return sendSuccess(res, null, 'Exam schedule deleted successfully');
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Marks (oversight / admin entry+correction) — roster is every ACTIVE student
// enrolled in the subject's course, matching how Staff-side entry resolves it.
// ============================================================
const getMarksRoster = async (req, res, next) => {
  try {
    const { scheduleId } = req.params;
    const schedule = await prisma.examSchedule.findFirst({
      where: { id: scheduleId, exam: { institutionId: req.institutionId } },
      include: { subject: true, exam: true },
    });
    if (!schedule) throw new NotFoundError('Exam schedule not found');

    const [students, marks] = await Promise.all([
      prisma.student.findMany({
        // an elective lists only the students who chose it
        where: { courseId: schedule.courseId, status: 'ACTIVE', ...(await electiveStudentFilter(prisma, schedule.subjectId, schedule.courseId)) },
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

const saveMarks = async (req, res, next) => {
  try {
    const { scheduleId } = req.params;
    const { marks } = req.body; // [{ studentId, marksObtained, isAbsent, remarks }]
    if (!Array.isArray(marks)) throw new ValidationError('marks must be an array');

    const schedule = await prisma.examSchedule.findFirst({ where: { id: scheduleId, exam: { institutionId: req.institutionId } } });
    if (!schedule) throw new NotFoundError('Exam schedule not found');
    if (schedule.isPublished) {
      throw new BusinessRuleError('Results for this subject are already published and locked. Unlock for correction first, then re-publish once you\'re done.');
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

const publishResults = async (req, res, next) => {
  try {
    const { scheduleId } = req.params;
    const schedule = await prisma.examSchedule.findFirst({ where: { id: scheduleId, exam: { institutionId: req.institutionId } } });
    if (!schedule) throw new NotFoundError('Exam schedule not found');
    if (!schedule.isPublished) await resultLifecycle.assertPublishable(schedule, req.institutionId);

    const updated = await prisma.examSchedule.update({
      where: { id: scheduleId },
      data: { isPublished: !schedule.isPublished, publishedAt: !schedule.isPublished ? new Date() : null },
    });

    await prisma.auditLog.create({
      data: {
        institutionId: req.institutionId,
        userId: req.user.id,
        action: updated.isPublished ? 'RESULTS_PUBLISHED' : 'RESULTS_UNPUBLISHED',
        module: 'EXAMINATION',
        entity: 'ExamSchedule',
        entityId: scheduleId,
      },
    }).catch(() => {});

    return sendSuccess(res, updated, updated.isPublished ? 'Results published — visible to students now' : 'Results unpublished');
  } catch (err) {
    next(err);
  }
};

/** Admin-only escape hatch: a published result is locked (see saveMarks above) — this
 * explicitly re-opens it for correction, with a reason recorded on the audit trail, so
 * a post-publish edit is always a deliberate, logged admin decision, never a silent one. */
const unlockSchedule = async (req, res, next) => {
  try {
    const { scheduleId } = req.params;
    const { reason } = req.body;
    if (!reason) throw new ValidationError('A reason is required to unlock a published result for correction');

    const schedule = await prisma.examSchedule.findFirst({ where: { id: scheduleId, exam: { institutionId: req.institutionId } } });
    if (!schedule) throw new NotFoundError('Exam schedule not found');
    if (!schedule.isPublished) throw new ValidationError('This result is not published — nothing to unlock');

    await prisma.examSchedule.update({
      where: { id: scheduleId },
      data: { isPublished: false, publishedAt: null },
    });
    const updated = await resultLifecycle.resetForCorrection(scheduleId);

    await prisma.auditLog.create({
      data: {
        institutionId: req.institutionId,
        userId: req.user.id,
        action: 'RESULTS_UNLOCKED',
        module: 'EXAMINATION',
        entity: 'ExamSchedule',
        entityId: scheduleId,
        newValues: JSON.stringify({ reason }),
      },
    }).catch(() => {});

    return sendSuccess(res, updated, 'Unlocked for correction — remember to re-publish once you\'re done, students can\'t see this result until then');
  } catch (err) {
    next(err);
  }
};

/** Parses an uploaded .xlsx/.csv of marks (Roll Number, Marks Obtained, Absent) into a
 * previewable, validated row set — nothing is written yet, the admin reviews it in the
 * normal marks-entry grid and hits Save Marks like any manual edit. */
const marksImportContext = async (req) => {
  const schedule = await prisma.examSchedule.findFirst({
    where: { id: req.params.scheduleId, exam: { institutionId: req.institutionId } },
    include: { subject: true, exam: true, course: { select: { name: true } } },
  });
  if (!schedule) throw new NotFoundError('Exam schedule not found');
  const students = await prisma.student.findMany({
    where: { courseId: schedule.courseId, status: 'ACTIVE', ...(await electiveStudentFilter(prisma, schedule.subjectId, schedule.courseId)) },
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

// ============================================================
// Rank List & Subject Analysis
// ============================================================
const getRankList = async (req, res, next) => {
  try {
    const { examId } = req.params;
    const exam = await prisma.exam.findFirst({ where: { id: examId, institutionId: req.institutionId } });
    if (!exam) throw new NotFoundError('Exam not found');

    const marks = await prisma.studentMark.findMany({
      where: { examSchedule: { examId } },
      include: {
        student: { select: { id: true, firstName: true, lastName: true, rollNumber: true, section: { select: { name: true } } } },
        examSchedule: { select: { subjectId: true, maxMarks: true, subject: { select: { name: true } } } },
      },
    });

    const byStudent = {};
    marks.forEach((m) => {
      if (!byStudent[m.studentId]) {
        byStudent[m.studentId] = { student: m.student, total: 0, maxTotal: 0, subjects: [] };
      }
      // An absence never counts against (or towards) the student's overall percentage —
      // only subjects they actually sat for feed the total, same treatment as a
      // not-yet-entered mark gets in the consolidated report below.
      if (!m.isAbsent) {
        byStudent[m.studentId].total += m.marksObtained;
        byStudent[m.studentId].maxTotal += m.examSchedule.maxMarks;
      }
      byStudent[m.studentId].subjects.push({ subject: m.examSchedule.subject.name, marks: m.marksObtained, maxMarks: m.examSchedule.maxMarks, grade: m.grade, isAbsent: m.isAbsent });
    });

    const ranked = Object.values(byStudent)
      .map((r) => ({ ...r, percentage: r.maxTotal > 0 ? Number(((r.total / r.maxTotal) * 100).toFixed(2)) : 0 }))
      .sort((a, b) => b.percentage - a.percentage)
      .map((r, idx) => ({ ...r, rank: idx + 1 }));

    // Subject-wise class average — absentees excluded, an "AB" of 0 would otherwise drag the average down
    const bySubject = {};
    marks.filter((m) => !m.isAbsent).forEach((m) => {
      const key = m.examSchedule.subject.name;
      if (!bySubject[key]) bySubject[key] = { subject: key, total: 0, count: 0, maxMarks: m.examSchedule.maxMarks };
      bySubject[key].total += m.marksObtained;
      bySubject[key].count += 1;
    });
    const subjectAnalysis = Object.values(bySubject).map((s) => ({
      subject: s.subject,
      average: Number((s.total / s.count).toFixed(2)),
      maxMarks: s.maxMarks,
      studentsAppeared: s.count,
    }));

    return sendSuccess(res, { rankList: ranked, subjectAnalysis }, 'Rank list retrieved successfully');
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Complete / Consolidated Marks Report
// ============================================================

/**
 * One row per student, one column per subject actually scheduled under this exam —
 * the wide "Complete Marks Report" layout. A student is marked FAIL if any subject
 * they have a mark for falls below that subject's own passMarks (a standard
 * per-subject pass rule, not just an overall percentage cutoff). Percentage/rank are
 * computed only from subjects the student actually has marks for, so a student who is
 * missing one subject's mark (not yet entered) isn't unfairly penalized as if they
 * scored zero in it.
 */
const getConsolidatedMarksReport = async (req, res, next) => {
  try {
    const { examId } = req.params;
    const { sectionId } = req.query;

    const exam = await prisma.exam.findFirst({ where: { id: examId, institutionId: req.institutionId } });
    if (!exam) throw new NotFoundError('Exam not found');

    const schedules = await prisma.examSchedule.findMany({
      where: { examId },
      include: { subject: { select: { id: true, name: true, code: true } } },
      orderBy: { subject: { name: 'asc' } },
    });
    if (schedules.length === 0) {
      return sendSuccess(res, { subjects: [], rows: [] }, 'No exam schedules set up for this exam yet');
    }

    const studentList = await prisma.student.findMany({
      where: { institutionId: req.institutionId, ...(sectionId && { sectionId }) },
      select: {
        id: true, firstName: true, lastName: true, rollNumber: true, admissionNumber: true,
        section: { select: { id: true, name: true } },
      },
      orderBy: { rollNumber: 'asc' },
    });

    const marks = await prisma.studentMark.findMany({
      where: { examSchedule: { examId } },
    });
    const marksByStudent = {};
    marks.forEach((m) => {
      if (!marksByStudent[m.studentId]) marksByStudent[m.studentId] = {};
      marksByStudent[m.studentId][m.examScheduleId] = m;
    });

    const subjects = schedules.map((s) => ({
      scheduleId: s.id,
      subjectId: s.subject.id,
      name: s.subject.name,
      code: s.subject.code,
      maxMarks: s.maxMarks,
      passMarks: s.passMarks,
    }));

    const rows = studentList.map((student) => {
      const studentMarks = marksByStudent[student.id] || {};
      let totalMarks = 0;
      let totalMaxMarks = 0;
      let failedAnySubject = false;
      const subjectMarks = subjects.map((subj) => {
        const mark = studentMarks[subj.scheduleId];
        if (!mark) return { ...subj, marksObtained: null, grade: null, isFail: false, isAbsent: false };
        if (mark.isAbsent) return { ...subj, marksObtained: 0, grade: 'AB', isFail: false, isAbsent: true };
        totalMarks += mark.marksObtained;
        totalMaxMarks += subj.maxMarks;
        const isFail = mark.marksObtained < subj.passMarks;
        if (isFail) failedAnySubject = true;
        return { ...subj, marksObtained: mark.marksObtained, grade: mark.grade || computeGrade(mark.marksObtained, subj.maxMarks), isAbsent: false };
      });
      const percentage = totalMaxMarks > 0 ? Number(((totalMarks / totalMaxMarks) * 100).toFixed(2)) : null;

      return {
        studentId: student.id,
        firstName: student.firstName,
        lastName: student.lastName,
        rollNumber: student.rollNumber,
        admissionNumber: student.admissionNumber,
        section: student.section?.name || null,
        subjectMarks,
        totalMarks,
        totalMaxMarks,
        percentage,
        result: totalMaxMarks === 0 ? null : failedAnySubject ? 'FAIL' : 'PASS',
      };
    });

    const ranked = [...rows]
      .filter((r) => r.percentage !== null)
      .sort((a, b) => b.percentage - a.percentage);
    ranked.forEach((r, idx) => { r.rank = idx + 1; });
    rows.forEach((r) => { if (r.rank === undefined) r.rank = null; });

    return sendSuccess(res, { exam: { id: exam.id, name: exam.name }, subjects, rows }, 'Consolidated marks report retrieved successfully');
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Official Marksheet — single student, real SGPA (this exam) + real CGPA
// (credit-weighted average across every exam this student has marks for)
// ============================================================
const getStudentMarksheet = async (req, res, next) => {
  try {
    const { studentId } = req.params;
    const { examId } = req.query;
    if (!examId) throw new ValidationError('examId is required');

    const student = await prisma.student.findFirst({
      where: { id: studentId, institutionId: req.institutionId },
      select: {
        id: true, firstName: true, lastName: true, rollNumber: true, admissionNumber: true,
        section: { select: { name: true, semester: { select: { name: true, course: { select: { name: true } } } } } },
      },
    });
    if (!student) throw new NotFoundError('Student not found');

    const exam = await prisma.exam.findFirst({ where: { id: examId, institutionId: req.institutionId } });
    if (!exam) throw new NotFoundError('Exam not found');

    // Grade points / SGPA / CGPA come from the shared calculation (shared/exams/marksheet.js),
    // the same one the student's own marksheet uses — the admin sees unpublished marks too.
    const sheet = await buildMarksheet({ institutionId: req.institutionId, studentId, examId, publishedOnly: false });
    if (!sheet) {
      return sendSuccess(res, { student, exam, subjects: [], sgpa: null, cgpa: null }, 'No marks entered for this student in this exam yet');
    }
    const { subjects, sgpa, cgpa, classification } = sheet;

    return sendSuccess(res, { student, exam, subjects, sgpa, cgpa, classification }, 'Marksheet retrieved successfully');
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Result lifecycle (submit -> verify -> approve) & correction requests
// ============================================================
const lifecycleHandler = (fn, message) => async (req, res, next) => {
  try {
    const result = await fn({
      scheduleId: req.params.scheduleId,
      institutionId: req.institutionId,
      userId: req.user.id,
      remarks: req.body?.remarks,
    });
    return sendSuccess(res, result, message);
  } catch (err) {
    next(err);
  }
};

const submitMarks = lifecycleHandler(resultLifecycle.submitMarks, 'Marks submitted for verification');
const verifyMarks = lifecycleHandler(resultLifecycle.verifyMarks, 'Marks verified');
const approveMarks = lifecycleHandler(resultLifecycle.approveMarks, 'Marks approved - ready to publish');
const returnMarks = lifecycleHandler(resultLifecycle.returnMarks, 'Marks returned for changes');

/** Schedules waiting on a reviewer, institution-wide. ?status=SUBMITTED|VERIFIED|APPROVED */
const getReviewQueue = async (req, res, next) => {
  try {
    const { status } = req.query;
    const statuses = status ? [status] : ['SUBMITTED', 'VERIFIED', 'APPROVED'];
    const schedules = await prisma.examSchedule.findMany({
      where: { exam: { institutionId: req.institutionId }, isPublished: false, markStatus: { in: statuses } },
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

const getCorrectionRequests = async (req, res, next) => {
  try {
    const requests = await resultLifecycle.listCorrectionRequests({
      institutionId: req.institutionId,
      scheduleId: req.query.scheduleId,
      status: req.query.status,
    });
    return sendSuccess(res, requests, 'Correction requests retrieved');
  } catch (err) {
    next(err);
  }
};

const createCorrectionRequest = async (req, res, next) => {
  try {
    const { studentId, newMarks, newIsAbsent, reason } = req.body;
    const request = await resultLifecycle.createCorrectionRequest({
      scheduleId: req.params.scheduleId,
      institutionId: req.institutionId,
      userId: req.user.id,
      studentId,
      newMarks,
      newIsAbsent,
      reason,
    });
    return sendSuccess(res, request, 'Correction request raised', 201);
  } catch (err) {
    next(err);
  }
};

const reviewCorrectionRequest = async (req, res, next) => {
  try {
    const result = await resultLifecycle.reviewCorrectionRequest({
      requestId: req.params.id,
      institutionId: req.institutionId,
      userId: req.user.id,
      decision: req.body.decision,
      remarks: req.body.remarks,
    });
    return sendSuccess(res, result, req.body.decision === 'APPROVE' ? 'Correction applied' : 'Correction rejected');
  } catch (err) {
    next(err);
  }
};

/**
 * GET /exams/:examId/marksheets.pdf?sectionId= — the whole class's marksheets as one PDF: a class
 * result summary, then one page per student (same numbers as the single marksheet).
 */
const getClassMarksheetsPdf = async (req, res, next) => {
  try {
    const { sectionId } = req.query;
    if (!sectionId) throw new ValidationError('Choose the class / section');
    const data = await bulkMarksheets.collect({ institutionId: req.institutionId, examId: req.params.examId, sectionId: String(sectionId), publishedOnly: false });
    if (data.error) throw (/not found/.test(data.error) ? new NotFoundError(data.error) : new ValidationError(data.error));
    if (!data.sheets.length) throw new ValidationError('No marks have been entered for this class in this exam yet');
    const safe = (v) => String(v || '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 40);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="Marksheets_${safe(data.exam.name)}_${safe(data.section.semester?.course?.name)}_${safe(data.section.name)}.pdf"`);
    res.setHeader('X-Students', String(data.sheets.length));
    res.setHeader('X-No-Marks', String(data.noMarks.length));
    await bulkMarksheets.writeClassMarksheetsPdf(data, res);
    prisma.auditLog.create({ data: { institutionId: req.institutionId, userId: req.user.id, action: 'MARKSHEETS_PDF', module: 'EXAMS', entity: 'Exam', entityId: data.exam.id, newValues: { sectionId, students: data.sheets.length } } }).catch(() => {});
    return undefined;
  } catch (err) {
    if (res.headersSent) { res.end(); return undefined; }
    return next(err);
  }
};

/** Reports → Exam Result Report: pass %, class-wise, subject-wise, grade spread and failed students for one exam. */
const getExamResultReport = async (req, res, next) => {
  try {
    const { buildExamResultReport } = require('../../../shared/exams/examResultReport');
    const report = await buildExamResultReport(prisma, req.institutionId, { examId: req.params.examId, sectionId: req.query.sectionId || undefined });
    return sendSuccess(res, report, 'Exam result report');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getExamResultReport,
  getClassMarksheetsPdf,
  getExams,
  createExam,
  updateExamStatus,
  setHallTicketRelease,
  setExamAssessment,
  getSchedules,
  createSchedule,
  deleteSchedule,
  getMarksRoster,
  saveMarks,
  publishResults,
  unlockSchedule,
  parseMarksImport,
  getMarksTemplate,
  getRankList,
  getConsolidatedMarksReport,
  getStudentMarksheet,
  submitMarks,
  verifyMarks,
  approveMarks,
  returnMarks,
  getReviewQueue,
  getCorrectionRequests,
  createCorrectionRequest,
  reviewCorrectionRequest,
};
