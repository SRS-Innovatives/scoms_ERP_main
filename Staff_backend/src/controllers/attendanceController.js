/**
 * Staff Attendance Controller (Recording daily / subject student attendance)
 */

const {
  prisma,
  sendSuccess,
  ConflictError,
  NotFoundError,
  sendSMSNotification,
  pushNotificationToMany,
  logger,
  BusinessRuleError,
  ValidationError,
  attendanceRules,
  teachingScope,
} = require('../../../shared');
const { isFeatureEnabled } = require('../../../shared/features/resolveFeatures');
const { electiveStudentFilterForSection } = require('../../../shared/academic/electives');

const { isAttended, assertDateEditable } = attendanceRules;

/** Whether the Institute Admin currently allows staff-triggered absence SMS — the "Take
 * Attendance" screen reads this to tell staff the truth about what pressing Save will do. */
const getSmsStatus = async (req, res, next) => {
  try {
    const settings = await prisma.institutionSettings.findUnique({
      where: { institutionId: req.institutionId },
      select: { staffAttendanceSmsEnabled: true },
    });
    const enabled = settings ? settings.staffAttendanceSmsEnabled !== false : true;
    return sendSuccess(res, { enabled }, 'SMS status retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/**
 * The classes (section + subject) this staff member is assigned to teach, so the
 * "Take Attendance" screen only ever offers real classes — never a free-text picker.
 */
const getMyClasses = async (req, res, next) => {
  try {
    const mappings = await prisma.subjectTeacherMapping.findMany({
      where: { staffId: req.user.staffId, sectionId: { not: null } },
      include: {
        subject: { select: { id: true, name: true, code: true } },
        section: {
          select: {
            id: true,
            name: true,
            // Program/batch/department are null for institutions that don't use those
            // levels (e.g. schools) — the portal shows whichever apply
            semester: {
              select: {
                name: true,
                batch: { select: { name: true } },
                course: { select: { name: true, program: { select: { name: true } }, department: { select: { name: true } } } },
              },
            },
            _count: { select: { students: true } },
          },
        },
      },
    });
    return sendSuccess(res, mappings, 'Assigned classes retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/** Sections this staff member is CLASS TEACHER of — they take daily attendance and decide
 * student leave for these, on top of any subject they teach there. */
const getClassTeacherSections = async (req, res, next) => {
  try {
    const sections = await prisma.section.findMany({
      where: { classTeacherId: req.user.staffId, semester: { course: { institutionId: req.institutionId } } },
      select: {
        id: true,
        name: true,
        semester: { select: { name: true, course: { select: { name: true } } } },
        _count: { select: { students: true } },
      },
    });
    return sendSuccess(res, sections, 'Class teacher sections retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/** Today's date in India (YYYY-MM-DD) — attendance is recorded per calendar day there. */
const todayInIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/**
 * The Attendance menu badge — real counts for this staff member, instead of a fixed "Pending":
 *   unmarkedToday       sections they are class teacher of with no attendance taken today
 *                       (0 on Sundays and on the institution's HOLIDAY calendar days)
 *   correctionsToReview correction requests waiting, only for staff who may approve them
 */
const getPendingSummary = async (req, res, next) => {
  try {
    const today = todayInIndia();
    const day = new Date(`${today}T00:00:00.000Z`);
    const { hasPermissionAsync } = require('../../../shared/permissions/permissionMatrix');
    const { cachedPermissionClient } = require('../../../shared/utils/hotCache');
    const { PERMISSIONS } = require('../../../shared');

    const [sections, holiday, canApprove] = await Promise.all([
      prisma.section.findMany({
        where: { classTeacherId: req.user.staffId, semester: { course: { institutionId: req.institutionId } } },
        select: { id: true },
      }),
      prisma.academicCalendarEvent.findFirst({
        where: {
          institutionId: req.institutionId,
          eventType: 'HOLIDAY',
          startDate: { lte: day },
          OR: [{ endDate: null, startDate: day }, { endDate: { gte: day } }],
        },
        select: { title: true },
      }),
      hasPermissionAsync(cachedPermissionClient, req.user.role, PERMISSIONS.ATTENDANCE_APPROVE),
    ]);

    const offDay = day.getUTCDay() === 0 || Boolean(holiday);
    let unmarkedToday = 0;
    if (!offDay && sections.length > 0) {
      const marked = await prisma.attendanceSession.findMany({
        where: { institutionId: req.institutionId, sectionId: { in: sections.map((s) => s.id) }, date: day },
        select: { sectionId: true },
        distinct: ['sectionId'],
      });
      unmarkedToday = sections.length - marked.length;
    }
    const correctionsToReview = canApprove
      ? await prisma.attendanceCorrectionRequest.count({ where: { institutionId: req.institutionId, status: 'PENDING' } })
      : 0;

    return sendSuccess(res, {
      date: today,
      offDay,
      holiday: holiday?.title || null,
      unmarkedToday,
      correctionsToReview,
      total: unmarkedToday + correctionsToReview,
    }, 'Attendance pending summary retrieved');
  } catch (err) {
    next(err);
  }
};

/** Student roster for a section, in name order — the list a staff member marks attendance against. */
const getRoster = async (req, res, next) => {
  try {
    const { sectionId, subjectId } = req.query;
    if (!sectionId) throw new ValidationError('sectionId is required');
    // Only a class this staff member teaches, class-teaches, or (HOD/Principal) oversees
    await teachingScope.assertCanViewSection(req.user, req.institutionId, sectionId);

    // for an elective subject, only the students who chose it
    const elective = await electiveStudentFilterForSection(prisma, subjectId, sectionId);
    const students = await prisma.student.findMany({
      where: { sectionId, status: 'ACTIVE', ...elective },
      select: { id: true, firstName: true, lastName: true, rollNumber: true, admissionNumber: true, gender: true, status: true },
      orderBy: { rollNumber: 'asc' },
    });

    // Real, computed attendance % per student from actual recorded sessions in this
    // section — null (not 0) when nothing has been recorded yet, so the UI can show
    // "No data" instead of a misleading 0%.
    // Counted in the database per (student, status) — a handful of rows per student —
    // instead of loading every attendance record of the section for the whole year.
    const groups = students.length
      ? await prisma.attendanceRecord.groupBy({
          by: ['studentId', 'status'],
          where: { session: { sectionId }, studentId: { in: students.map((s) => s.id) } },
          _count: { _all: true },
        })
      : [];
    const statsByStudent = {};
    groups.forEach((g) => {
      if (!statsByStudent[g.studentId]) statsByStudent[g.studentId] = { total: 0, present: 0 };
      statsByStudent[g.studentId].total += g._count._all;
      if (isAttended(g.status)) statsByStudent[g.studentId].present += g._count._all;
    });

    const withStats = students.map((s) => ({
      ...s,
      attendancePercent: statsByStudent[s.id]
        ? Math.round((statsByStudent[s.id].present / statsByStudent[s.id].total) * 100)
        : null,
    }));

    return sendSuccess(res, withStats, 'Roster retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/** Look up whether a session already exists for this section/subject/date/period — powers edit mode. */
const getSession = async (req, res, next) => {
  try {
    const { sectionId, date, periodNumber = 1 } = req.query;
    if (!sectionId || !date) throw new ValidationError('sectionId and date are required');
    await teachingScope.assertCanViewSection(req.user, req.institutionId, sectionId);

    const session = await prisma.attendanceSession.findFirst({
      where: {
        institutionId: req.institutionId,
        sectionId,
        date: new Date(date),
        periodNumber: Number(periodNumber),
      },
      include: { records: true, subject: { select: { name: true } } },
    });
    const locked = session ? attendanceRules.isDateLocked(session.date, await attendanceRules.getLockDays(req.institutionId)) : false;
    return sendSuccess(res, session && { ...session, locked }, session ? 'Existing session found' : 'No session recorded yet');
  } catch (err) {
    next(err);
  }
};

/** The India calendar day of a moment (YYYY-MM-DD). */
const indiaDay = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/**
 * Staff app offline attendance (body.clientRef + body.takenAt): the phone saved the attendance with
 * its own id while there was no network and sends it later.
 *   - the same clientRef twice → the first one is returned (200, duplicate: true), never a second session;
 *   - a student who left the class meanwhile is left out (response.skipped) instead of failing the rest;
 *   - offlineTakenAt keeps when it was really taken (shown as "taken offline at …, received at …");
 *   - absence alerts go only if it arrives the same day it was taken (a "your child was absent" message
 *     a day late confuses parents) — response.absenceAlerts = SENT | SKIPPED_LATE.
 */
const markAttendance = async (req, res, next) => {
  try {
    const { sectionId, subjectId, date, periodNumber = 1 } = req.body;
    let { records } = req.body;
    if (!sectionId || !date) throw new ValidationError('sectionId and date are required');
    if (!Array.isArray(records)) throw new ValidationError('records must be a list of { studentId, status }');
    const sessionDate = new Date(date);
    if (Number.isNaN(sessionDate.getTime())) throw new ValidationError('date is not a valid date');

    const clientRef = req.body.clientRef == null ? null : String(req.body.clientRef);
    if (clientRef && !/^[A-Za-z0-9_-]{8,64}$/.test(clientRef)) throw new ValidationError('clientRef is not valid');
    let offlineTakenAt = null;
    if (clientRef) {
      const already = await prisma.attendanceSession.findFirst({ where: { clientRef, institutionId: req.institutionId }, include: { records: true } });
      if (already) {
        if (already.takenById !== req.user.staffId) throw new ConflictError('This attendance was sent from another account');
        return sendSuccess(res, { ...already, duplicate: true, skipped: [] }, 'Already received', 200);
      }
      const takenAt = req.body.takenAt ? new Date(req.body.takenAt) : null;
      if (takenAt && !Number.isNaN(takenAt.getTime())) {
        if (takenAt.getTime() > Date.now() + 5 * 60 * 1000) throw new ValidationError('The phone\'s clock is ahead — please check the date and time on the phone');
        if (Date.now() - takenAt.getTime() > 2 * 60 * 1000) offlineTakenAt = takenAt;
      }
    }

    // Subject attendance -> that subject's teacher in this class (or today's approved
    // substitute); daily attendance (no subject) -> the class teacher. Every student must
    // belong to this class.
    await teachingScope.assertCanRecordAttendance(req.user, req.institutionId, { sectionId, subjectId: subjectId || null, date: sessionDate });
    const elective = await electiveStudentFilterForSection(prisma, subjectId, sectionId);
    let skipped = [];
    if (clientRef) {
      // taken offline: the class may have changed since — keep the students still in it (and, for an
      // elective, still taking it), report the others
      const ids = [...new Set(records.map((r) => r.studentId))];
      const inClass = await prisma.student.findMany({ where: { id: { in: ids }, sectionId, deletedAt: null, ...(elective.electives ? elective : {}) }, select: { id: true } });
      const keep = new Set(inClass.map((s) => s.id));
      const gone = ids.filter((id) => !keep.has(id));
      if (gone.length) {
        const names = await prisma.student.findMany({ where: { id: { in: gone }, institutionId: req.institutionId }, select: { id: true, firstName: true, lastName: true } });
        skipped = gone.map((id) => { const s = names.find((n) => n.id === id); return { studentId: id, name: s ? `${s.firstName} ${s.lastName}`.trim() : 'Unknown student' }; });
        records = records.filter((r) => keep.has(r.studentId));
      }
      if (!records.length) throw new ValidationError('None of these students are in this class any more');
    } else {
      await teachingScope.assertStudentsInSection(records.map((r) => r.studentId), sectionId);
      // an elective's attendance may only include the students who chose it
      if (elective.electives) {
        const ids = [...new Set(records.map((r) => r.studentId))];
        const takers = await prisma.student.count({ where: { id: { in: ids }, sectionId, ...elective } });
        if (takers !== ids.length) throw new ValidationError(`${ids.length - takers} of these students have not chosen this elective`);
      }
    }
    await assertDateEditable(sessionDate, req.institutionId);

    // Prevent duplicate attendance recording for same section, subject, date, period
    const existingSession = await prisma.attendanceSession.findFirst({
      where: {
        institutionId: req.institutionId,
        sectionId,
        date: sessionDate,
        periodNumber: Number(periodNumber),
      },
      include: { takenBy: { select: { firstName: true, lastName: true } } },
    });

    // the same offline submission arriving twice at the same moment: the other copy already saved it
    if (existingSession && clientRef && existingSession.clientRef === clientRef && existingSession.takenById === req.user.staffId) {
      const same = await prisma.attendanceSession.findUnique({ where: { id: existingSession.id }, include: { records: true } });
      return sendSuccess(res, { ...same, duplicate: true, skipped: [] }, 'Already received', 200);
    }
    if (existingSession) {
      const by = existingSession.takenBy ? ` by ${`${existingSession.takenBy.firstName} ${existingSession.takenBy.lastName}`.trim()}` : '';
      throw new ConflictError(`Attendance has already been recorded for this section, date, and period${by}. Use edit instead.`);
    }

    const session = await prisma.attendanceSession.create({
      data: {
        institutionId: req.institutionId,
        sectionId,
        subjectId: subjectId || null,
        takenById: req.user.staffId,
        date: sessionDate,
        periodNumber: Number(periodNumber),
        clientRef,
        offlineTakenAt,
        records: {
          create: records.map((rec) => ({
            studentId: rec.studentId,
            status: rec.status,
            remarks: rec.remarks,
          })),
        },
      },
      include: {
        records: true,
      },
    });

    const lateForAlerts = offlineTakenAt && indiaDay(offlineTakenAt) !== indiaDay(new Date());
    if (!lateForAlerts) notifyAbsentParents(records, req.institutionId, req.user.staffId);

    return sendSuccess(res, { ...session, skipped, absenceAlerts: lateForAlerts ? 'SKIPPED_LATE' : 'SENT' }, 'Attendance session recorded successfully', 201);
  } catch (err) {
    // two copies of the same offline submission arriving together: the second one finds the first
    if (err?.code === 'P2002' && req.body?.clientRef) {
      const first = await prisma.attendanceSession.findFirst({ where: { clientRef: String(req.body.clientRef), institutionId: req.institutionId }, include: { records: true } }).catch(() => null);
      if (first && first.takenById === req.user.staffId) return sendSuccess(res, { ...first, duplicate: true, skipped: [] }, 'Already received', 200);
    }
    next(err);
  }
};

/** Edit an already-recorded session's records (e.g. correct a mistake, mark a late-arrival present). */
const updateAttendance = async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    const { records } = req.body;

    const session = await prisma.attendanceSession.findFirst({
      where: { id: sessionId, institutionId: req.institutionId },
    });
    if (!session) throw new NotFoundError('Attendance session not found');
    if (!Array.isArray(records)) throw new ValidationError('records must be a list of { studentId, status }');
    // Same rule as recording it in the first place
    await teachingScope.assertCanRecordAttendance(req.user, req.institutionId, { sectionId: session.sectionId, subjectId: session.subjectId, date: session.date });
    await teachingScope.assertStudentsInSection(records.map((r) => r.studentId), session.sectionId);
    await assertDateEditable(session.date, req.institutionId);

    await prisma.$transaction(
      records.map((rec) =>
        prisma.attendanceRecord.upsert({
          where: { sessionId_studentId: { sessionId, studentId: rec.studentId } },
          create: { sessionId, studentId: rec.studentId, status: rec.status, remarks: rec.remarks },
          update: { status: rec.status, remarks: rec.remarks },
        })
      )
    );

    notifyAbsentParents(records, req.institutionId);

    const updated = await prisma.attendanceSession.findUnique({ where: { id: sessionId }, include: { records: true } });
    return sendSuccess(res, updated, 'Attendance updated successfully');
  } catch (err) {
    next(err);
  }
};

/** Recent sessions taken by this staff member, most recent first — for reviewing/editing past attendance. */
const getHistory = async (req, res, next) => {
  try {
    const { sectionId } = req.query;
    // Default: the last 30 sessions (dashboard, "sessions with absences"). Screens that total
    // up attendance per class/subject pass a larger ?limit= — 30 sessions is only about a week
    // for a teacher with several periods a day, so their totals were silently wrong.
    const limit = Math.min(2000, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const sessions = await prisma.attendanceSession.findMany({
      where: {
        institutionId: req.institutionId,
        takenById: req.user.staffId,
        ...(sectionId && { sectionId }),
      },
      include: {
        section: { select: { name: true } },
        subject: { select: { name: true } },
        records: { select: { status: true } },
      },
      orderBy: { date: 'desc' },
      take: limit,
    });

    const summarized = sessions.map((s) => ({
      id: s.id,
      date: s.date,
      periodNumber: s.periodNumber,
      sectionId: s.sectionId,
      section: s.section?.name,
      subject: s.subject?.name,
      totalStudents: s.records.length,
      presentCount: s.records.filter((r) => isAttended(r.status)).length,
      absentCount: s.records.filter((r) => r.status === 'ABSENT').length,
    }));

    return sendSuccess(res, summarized, 'Attendance history retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/** Per-student, per-day P/A/L grid for a section over a given month — built from this
 * staff member's own recorded sessions only, never a fabricated calendar. */
const getMonthlyGrid = async (req, res, next) => {
  try {
    const { sectionId, month, year } = req.query;
    if (!sectionId || !month || !year) throw new ValidationError('sectionId, month and year are required');
    await teachingScope.assertCanViewSection(req.user, req.institutionId, sectionId);

    const startDate = new Date(Number(year), Number(month) - 1, 1);
    const endDate = new Date(Number(year), Number(month), 0, 23, 59, 59);

    const sessions = await prisma.attendanceSession.findMany({
      where: {
        institutionId: req.institutionId,
        sectionId,
        takenById: req.user.staffId,
        date: { gte: startDate, lte: endDate },
      },
      include: { records: { select: { studentId: true, status: true } } },
      orderBy: { date: 'asc' },
    });

    const students = await prisma.student.findMany({
      where: { sectionId, status: 'ACTIVE' },
      select: { id: true, firstName: true, lastName: true, rollNumber: true },
      orderBy: { rollNumber: 'asc' },
    });

    const days = [...new Set(sessions.map((s) => s.date.getUTCDate()))].sort((a, b) => a - b);

    const grid = students.map((st) => {
      const byDay = {};
      sessions.forEach((s) => {
        const rec = s.records.find((r) => r.studentId === st.id);
        if (rec) byDay[s.date.getUTCDate()] = rec.status;
      });
      return { studentId: st.id, name: `${st.firstName} ${st.lastName}`, rollNumber: st.rollNumber, byDay };
    });

    return sendSuccess(res, { days, grid }, 'Monthly attendance grid retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/**
 * Fires a real SMS to each absent student's parent — reuses the SMS credit wallet built
 * earlier (blocked automatically if the institution's balance is exhausted). Runs in the
 * background so a slow/blocked SMS never delays the attendance-save response.
 */
const notifyAbsentParents = async (records, institutionId, staffId) => {
  const absentIds = records.filter((r) => r.status === 'ABSENT').map((r) => r.studentId);
  if (absentIds.length === 0) return;

  try {
    const students = await prisma.student.findMany({
      where: { id: { in: absentIds } },
      select: {
        id: true,
        userId: true,
        firstName: true,
        lastName: true,
        parents: { include: { parent: { select: { fatherPhone: true, motherPhone: true, guardianPhone: true } } } },
      },
    });

    // The student's own in-app notification is independent of the parent-SMS toggle below —
    // it's the student's own account, not the SMS feature the Institute Admin is gating.
    pushNotificationToMany({
      userIds: students.map((s) => s.userId),
      institutionId,
      title: 'Marked Absent',
      message: "You were marked ABSENT for today's class. Contact your class teacher if this is unexpected.",
      type: 'ATTENDANCE',
      link: '/student/attendance',
    }).catch(() => {});

    // Super Admin switched "Absentee SMS to parents" off → no parent SMS (the student's own
    // in-app notification above still goes)
    if (!(await isFeatureEnabled(institutionId, 'attendance.absentee_sms'))) {
      logger.info(`📱 [SMS SKIPPED] Absentee SMS sub-module is off for institution ${institutionId}`);
      return;
    }

    // The Institute Admin decides whether staff can trigger this SMS at all (Settings →
    // SMS Gateway) — off by default is never assumed, so a missing settings row still sends.
    const settings = await prisma.institutionSettings.findUnique({
      where: { institutionId },
      select: { staffAttendanceSmsEnabled: true },
    });
    if (settings && settings.staffAttendanceSmsEnabled === false) {
      logger.info(`📱 [SMS SKIPPED] Staff attendance SMS is disabled by the Institute Admin for institution ${institutionId}`);
      return;
    }

    // each family's SMS language (English / Tamil / Hindi) — shared/sms/smsLanguage.js
    const { languagesForStudents, smsText } = require('../../../shared/sms/smsLanguage');
    const langs = await languagesForStudents(prisma, institutionId, students.map((s) => s.id));
    for (const student of students) {
      const phone = student.parents[0]?.parent?.fatherPhone || student.parents[0]?.parent?.motherPhone || student.parents[0]?.parent?.guardianPhone;
      if (!phone) continue;
      sendSMSNotification({
        to: phone,
        message: smsText('ABSENT', langs.get(student.id), { name: `${student.firstName} ${student.lastName}`.trim() }),
        institutionId,
        purpose: 'ATTENDANCE_ALERT',
        sentByStaffId: staffId,
      }).catch((err) => logger.error('Failed to send absence SMS:', err));
    }
  } catch (err) {
    logger.error('Failed to notify absent parents:', err);
  }
};

/** Raise a correction for a locked session — only the staff member who took it, or who teaches that section. */
const createCorrectionRequest = async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    const session = await prisma.attendanceSession.findFirst({ where: { id: sessionId, institutionId: req.institutionId } });
    if (!session) throw new NotFoundError('Attendance session not found');
    if (session.takenById !== req.user.staffId) {
      // Not the one who took it -> must be someone who may record it (its subject teacher,
      // that day's substitute, or the class teacher for daily attendance)
      await teachingScope.assertCanRecordAttendance(req.user, req.institutionId, { sectionId: session.sectionId, subjectId: session.subjectId, date: session.date })
        .catch(() => { throw new BusinessRuleError('You can only request corrections for classes you teach'); });
    }
    const { studentId, newStatus, reason } = req.body;
    const request = await attendanceRules.createCorrectionRequest({
      sessionId,
      institutionId: req.institutionId,
      userId: req.user.id,
      studentId,
      newStatus,
      reason,
    });
    return sendSuccess(res, request, 'Correction request raised', 201);
  } catch (err) {
    next(err);
  }
};

const getMyCorrectionRequests = async (req, res, next) => {
  try {
    const requests = await attendanceRules.listCorrectionRequests({ institutionId: req.institutionId, requestedById: req.user.id });
    return sendSuccess(res, requests, 'Correction requests retrieved');
  } catch (err) {
    next(err);
  }
};

const getPendingCorrections = async (req, res, next) => {
  try {
    // HOD: their department's sections only; Principal / VP: the whole institution
    const sectionIds = await teachingScope.getCorrectionReviewSectionIds(req.user, req.institutionId);
    const requests = await attendanceRules.listCorrectionRequests({ institutionId: req.institutionId, status: req.query.status || 'PENDING', sectionIds });
    return sendSuccess(res, requests, 'Correction requests retrieved');
  } catch (err) {
    next(err);
  }
};

const reviewCorrectionRequest = async (req, res, next) => {
  try {
    const sectionIds = await teachingScope.getCorrectionReviewSectionIds(req.user, req.institutionId);
    const result = await attendanceRules.reviewCorrectionRequest({
      requestId: req.params.id,
      institutionId: req.institutionId,
      userId: req.user.id,
      sectionIds,
      decision: req.body.decision,
      remarks: req.body.remarks,
    });
    return sendSuccess(res, result, req.body.decision === 'APPROVE' ? 'Correction applied' : 'Correction rejected');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getPendingSummary,
  createCorrectionRequest,
  getMyCorrectionRequests,
  getPendingCorrections,
  reviewCorrectionRequest,
  getSmsStatus,
  getMyClasses,
  getClassTeacherSections,
  getRoster,
  getSession,
  markAttendance,
  updateAttendance,
  getHistory,
  getMonthlyGrid,
};
