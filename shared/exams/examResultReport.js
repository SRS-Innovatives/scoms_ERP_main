/**
 * Exam Result Report (Institute Admin → Reports → Exam Result Report) — one exam's results at a glance:
 *   summary    students, appeared, passed, failed, absent, pass %, average %, highest %
 *   sections   per class / section: the same numbers and the top 3
 *   subjects   per subject: appeared, pass %, average %, highest, lowest, absent (weakest first)
 *   grades     how many students in each grade of the school's Grade Setup (overall %)
 *   failed     each failed student with the subjects failed
 *
 * The same rules as the Complete Marks Report (examController.getConsolidatedMarksReport):
 *   - a subject is failed when the mark is below THAT subject's pass mark (exam schedule, default 35),
 *   - an absence is not a fail and does not count in the percentage; absent in every subject = absent,
 *   - a student passes when no subject they sat is failed.
 * All entered marks count — published or not — and `published` says how many subjects are published, so the
 * page can say the figures are a draft.
 */
const { DEFAULT_GRADE_CURVE } = require('../utils/grading');
const { NotFoundError } = require('../errors/customErrors');

const round2 = (n) => Math.round(n * 100) / 100;
const pct = (part, whole) => (whole > 0 ? round2((part / whole) * 100) : null);
const nameOf = (s) => `${s.firstName || ''} ${s.lastName || ''}`.trim();
const classOf = (section) => (section ? [section.semester?.course?.name, section.semester?.name, section.name].filter(Boolean).join(' · ') : 'No class');

/** Grade for an overall %, from the school's scale (rounded to 2 places so 89.995 never falls in a gap). */
const gradeFor = (scale, percent) => {
  const p = round2(percent);
  return scale.find((g) => p >= g.minPercentage && p <= g.maxPercentage)?.grade ?? null;
};

/**
 * @param {object} db Prisma client
 * @param {string} institutionId
 * @param {{ examId: string, sectionId?: string }} opts
 */
const buildExamResultReport = async (db, institutionId, { examId, sectionId } = {}) => {
  const exam = examId ? await db.exam.findFirst({ where: { id: examId, institutionId }, select: { id: true, name: true, examType: true, startDate: true, endDate: true } }) : null;
  if (!exam) throw new NotFoundError('Exam not found');

  const [schedules, marks, ownScale] = await Promise.all([
    db.examSchedule.findMany({ where: { examId }, select: { id: true, subjectId: true, maxMarks: true, passMarks: true, isPublished: true, subject: { select: { name: true, code: true } } } }),
    db.studentMark.findMany({
      where: { examSchedule: { examId }, student: { institutionId, ...(sectionId ? { sectionId } : {}) } },
      select: {
        studentId: true, examScheduleId: true, marksObtained: true, isAbsent: true,
        student: {
          select: {
            id: true, firstName: true, lastName: true, rollNumber: true, admissionNumber: true, sectionId: true,
            section: { select: { id: true, name: true, semester: { select: { name: true, course: { select: { name: true } } } } } },
          },
        },
      },
    }),
    db.gradeScale.findMany({ where: { institutionId } }),
  ]);
  const scale = (ownScale.length ? ownScale : DEFAULT_GRADE_CURVE).slice().sort((a, b) => b.minPercentage - a.minPercentage);
  const scheduleById = new Map(schedules.map((s) => [s.id, s]));

  // ---- per student
  const students = new Map();
  for (const m of marks) {
    const sch = scheduleById.get(m.examScheduleId);
    if (!sch) continue;
    const s = students.get(m.studentId) || { student: m.student, sat: 0, absentIn: 0, total: 0, max: 0, failed: [] };
    if (m.isAbsent) {
      s.absentIn += 1;
    } else {
      s.sat += 1;
      s.total += m.marksObtained;
      s.max += sch.maxMarks;
      if (m.marksObtained < sch.passMarks) s.failed.push({ subject: sch.subject.name, marks: m.marksObtained, maxMarks: sch.maxMarks, passMarks: sch.passMarks });
    }
    students.set(m.studentId, s);
  }
  const rows = [...students.values()].map((s) => {
    const appeared = s.sat > 0;
    const percentage = appeared ? pct(s.total, s.max) : null;
    return {
      studentId: s.student.id,
      name: nameOf(s.student),
      rollNumber: s.student.rollNumber || null,
      admissionNumber: s.student.admissionNumber,
      sectionId: s.student.sectionId || null,
      className: classOf(s.student.section),
      appeared,
      passed: appeared && s.failed.length === 0,
      percentage,
      grade: appeared ? gradeFor(scale, percentage) : null,
      failed: s.failed,
      absentIn: s.absentIn,
    };
  });

  const summarise = (list) => {
    const sat = list.filter((r) => r.appeared);
    const passed = sat.filter((r) => r.passed).length;
    return {
      students: list.length,
      appeared: sat.length,
      passed,
      failed: sat.length - passed,
      absent: list.length - sat.length,
      passPercent: pct(passed, sat.length),
      averagePercent: sat.length ? round2(sat.reduce((t, r) => t + r.percentage, 0) / sat.length) : null,
      highestPercent: sat.length ? Math.max(...sat.map((r) => r.percentage)) : null,
    };
  };
  const byPercent = (a, b) => b.percentage - a.percentage || a.name.localeCompare(b.name);

  // ---- sections
  const bySection = new Map();
  for (const r of rows) {
    const k = r.sectionId || 'none';
    if (!bySection.has(k)) bySection.set(k, { sectionId: r.sectionId, className: r.className, list: [] });
    bySection.get(k).list.push(r);
  }
  const sections = [...bySection.values()]
    .map((g) => ({
      sectionId: g.sectionId,
      className: g.className,
      ...summarise(g.list),
      top: g.list.filter((r) => r.appeared).sort(byPercent).slice(0, 3).map((r) => ({ name: r.name, percentage: r.percentage })),
    }))
    .sort((a, b) => a.className.localeCompare(b.className));

  // ---- subjects (by subject: one subject can be scheduled for several classes)
  const bySubject = new Map();
  for (const m of marks) {
    const sch = scheduleById.get(m.examScheduleId);
    if (!sch) continue;
    const s = bySubject.get(sch.subjectId) || { subject: sch.subject.name, code: sch.subject.code, appeared: 0, passed: 0, absent: 0, percents: [], highest: null, lowest: null };
    if (m.isAbsent) {
      s.absent += 1;
    } else {
      s.appeared += 1;
      if (m.marksObtained >= sch.passMarks) s.passed += 1;
      const p = pct(m.marksObtained, sch.maxMarks) ?? 0;
      s.percents.push(p);
      s.highest = s.highest == null ? p : Math.max(s.highest, p);
      s.lowest = s.lowest == null ? p : Math.min(s.lowest, p);
    }
    bySubject.set(sch.subjectId, s);
  }
  const subjects = [...bySubject.entries()]
    .map(([subjectId, s]) => ({
      subjectId,
      subject: s.subject,
      code: s.code,
      appeared: s.appeared,
      passed: s.passed,
      failed: s.appeared - s.passed,
      absent: s.absent,
      passPercent: pct(s.passed, s.appeared),
      averagePercent: s.percents.length ? round2(s.percents.reduce((t, p) => t + p, 0) / s.percents.length) : null,
      highestPercent: s.highest,
      lowestPercent: s.lowest,
    }))
    .sort((a, b) => (a.passPercent ?? 101) - (b.passPercent ?? 101) || a.subject.localeCompare(b.subject));

  // ---- grade spread (in the scale's order, best first)
  const grades = scale.map((g) => ({ grade: g.grade, from: g.minPercentage, to: g.maxPercentage, students: rows.filter((r) => r.appeared && r.grade === g.grade).length }));

  // ---- failed students
  const failed = rows.filter((r) => r.appeared && !r.passed).sort((a, b) => a.className.localeCompare(b.className) || byPercent(a, b))
    .map((r) => ({ studentId: r.studentId, name: r.name, rollNumber: r.rollNumber, admissionNumber: r.admissionNumber, className: r.className, percentage: r.percentage, subjects: r.failed }));

  // ---- the class picker (classes that have marks in this exam), only when not already narrowed
  const classes = sectionId ? undefined : sections.filter((s) => s.sectionId).map((s) => ({ sectionId: s.sectionId, className: s.className }));

  return {
    exam,
    published: { subjects: schedules.length, published: schedules.filter((s) => s.isPublished).length },
    summary: summarise(rows),
    sections,
    subjects,
    grades,
    failed,
    ...(classes ? { classes } : {}),
  };
};

module.exports = { buildExamResultReport, gradeFor };
