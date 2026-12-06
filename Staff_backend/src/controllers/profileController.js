/**
 * Staff Self-Service Controller
 *
 * Everything here is scoped strictly to req.user.staffId — a staff member reads/edits
 * only their own record. Reuses the exact same Staff/StaffQualification/StaffExperience/
 * StaffAttendance/LeaveRequest models the Institute Admin backend manages, just narrowed
 * to "my own".
 */
const {
  prisma,
  sendSuccess,
  NotFoundError,
  ValidationError,
  getActiveList,
} = require('../../../shared');
const { isAvatarUrl, hasValue } = require('../../../shared/media/mediaUrl');
const workflow = require('../../../shared/workflow/engine');

/** The leave types this institution actually offers right now — its own customized
 * list if it has one, the standard default otherwise. Powers the Apply Leave dropdown. */
const getLeaveTypes = async (req, res, next) => {
  try {
    const types = await getActiveList(req.institutionId, 'LEAVE_TYPE');
    return sendSuccess(res, types, 'Leave types retrieved successfully');
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Profile
// ============================================================
const getMyProfile = async (req, res, next) => {
  try {
    const staff = await prisma.staff.findUnique({
      where: { id: req.user.staffId },
      include: {
        user: { select: { email: true, mobile: true, role: true, avatar: true, scomsId: true } },
        department: true,
        salary: true,
        qualifications: { orderBy: { yearOfPassing: 'desc' } },
        experiences: { orderBy: { fromDate: 'desc' } },
      },
    });
    if (!staff) throw new NotFoundError('Staff profile not found');
    return sendSuccess(res, staff, 'Profile retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const updateMyProfile = async (req, res, next) => {
  try {
    const { phone, altPhone, dob, bloodGroup, bankName, bankAccountNumber, bankIfscCode, bankAccountName, panNumber, emergencyContactName, emergencyContactRelation, emergencyContactPhone, emergencyContactAddress } = req.body;
    // The photo URL this API handed out, sent back unchanged, means "keep the current photo"
    const avatar = isAvatarUrl(req.body.avatar) ? undefined : req.body.avatar;

    if (phone || avatar !== undefined) {
      if (avatar !== undefined && avatar !== '' && !/^data:image\/(png|jpeg|jpg);base64,/.test(avatar)) {
        throw new ValidationError('Profile photo must be a PNG or JPEG image');
      }
      await prisma.user.update({
        where: { id: req.user.id },
        data: {
          ...(phone && { mobile: phone }),
          ...(avatar !== undefined && { avatar: avatar === '' ? null : avatar }),
        },
      });
    }

    const staff = await prisma.staff.update({
      where: { id: req.user.staffId },
      data: {
        ...(altPhone !== undefined && { altPhone }),
        ...(dob && { dob: new Date(dob) }),
        ...(bloodGroup !== undefined && { bloodGroup }),
        ...(bankName !== undefined && { bankName }),
        ...(bankAccountNumber !== undefined && { bankAccountNumber }),
        ...(bankIfscCode !== undefined && { bankIfscCode }),
        ...(bankAccountName !== undefined && { bankAccountName }),
        ...(panNumber !== undefined && { panNumber }),
        ...(emergencyContactName !== undefined && { emergencyContactName }),
        ...(emergencyContactRelation !== undefined && { emergencyContactRelation }),
        ...(emergencyContactPhone !== undefined && { emergencyContactPhone }),
        ...(emergencyContactAddress !== undefined && { emergencyContactAddress }),
      },
    });
    return sendSuccess(res, staff, 'Profile updated successfully');
  } catch (err) {
    next(err);
  }
};

const addMyQualification = async (req, res, next) => {
  try {
    const { degree, institutionName, yearOfPassing, grade } = req.body;
    if (!degree || !institutionName || !yearOfPassing) throw new ValidationError('degree, institutionName, yearOfPassing are required');

    const qualification = await prisma.staffQualification.create({
      data: { staffId: req.user.staffId, degree, institutionName, yearOfPassing: Number(yearOfPassing), grade: grade || null },
    });
    return sendSuccess(res, qualification, 'Qualification added successfully', 201);
  } catch (err) {
    next(err);
  }
};

const addMyExperience = async (req, res, next) => {
  try {
    const { organization, roleTitle, fromDate, toDate, description } = req.body;
    if (!organization || !roleTitle || !fromDate) throw new ValidationError('organization, roleTitle, fromDate are required');

    const experience = await prisma.staffExperience.create({
      data: { staffId: req.user.staffId, organization, roleTitle, fromDate: new Date(fromDate), toDate: toDate ? new Date(toDate) : null, description: description || null },
    });
    return sendSuccess(res, experience, 'Experience record added successfully', 201);
  } catch (err) {
    next(err);
  }
};

// ============================================================
// My Leave
// ============================================================
const getMyLeaves = async (req, res, next) => {
  try {
    // attachments aren't shown in the list — say whether there is one instead of sending every file
    const leaves = await prisma.leaveRequest.findMany({
      where: { staffId: req.user.staffId },
      omit: { attachmentUrl: true },
      orderBy: { createdAt: 'desc' },
    });
    const withAttachment = await hasValue(prisma, 'LeaveRequest', 'attachmentUrl', leaves.map((l) => l.id));
    leaves.forEach((l) => { l.hasAttachment = withAttachment.get(l.id) || false; });
    // where each pending request is in the approval chain (step, waiting for whom)
    const chainInfo = await workflow.chainInfoFor('STAFF_LEAVE', leaves.map((l) => l.id), req.institutionId);
    leaves.forEach((l) => { l.approvalChain = chainInfo[l.id] || null; });

    const currentYear = new Date().getFullYear();
    const usedByType = { CASUAL: 0, EARNED: 0, MEDICAL: 0, DUTY: 0 };
    leaves
      .filter((l) => l.status === 'APPROVED' && new Date(l.startDate).getFullYear() === currentYear)
      .forEach((l) => {
        const days = Math.ceil((new Date(l.endDate) - new Date(l.startDate)) / (1000 * 60 * 60 * 24)) + 1;
        usedByType[l.type] = (usedByType[l.type] || 0) + days;
      });

    return sendSuccess(res, { leaves, usedByType }, 'Leave applications retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const applyMyLeave = async (req, res, next) => {
  try {
    const { type, startDate, endDate, reason } = req.body;
    if (!startDate || !endDate || !reason) throw new ValidationError('startDate, endDate, reason are required');

    const leave = await prisma.leaveRequest.create({
      data: { institutionId: req.institutionId, staffId: req.user.staffId, type: type || 'CASUAL', startDate: new Date(startDate), endDate: new Date(endDate), reason },
    });
    // the school's Staff-leave approval chain, if it has an active one (shared/workflow/engine.js)
    const chain = await workflow.startIfConfigured({ type: 'STAFF_LEAVE', entityId: leave.id, institutionId: req.institutionId, startedById: req.user.id });
    return sendSuccess(res, leave, chain ? 'Leave application submitted — it now goes through the approval chain' : 'Leave application submitted to Principal & HOD for approval!', 201);
  } catch (err) {
    next(err);
  }
};

// ============================================================
// My Attendance
// ============================================================
const getMyAttendance = async (req, res, next) => {
  try {
    const { month, year } = req.query;
    const now = new Date();
    const y = year !== undefined ? Number(year) : now.getFullYear();
    // month is 0-based (0 = January), as it always was for this route
    const m = month !== undefined ? Number(month) : now.getMonth();
    // a bad value used to build an Invalid Date and fail as a server error
    if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new ValidationError('year must be between 2000 and 2100');
    if (!Number.isInteger(m) || m < 0 || m > 11) throw new ValidationError('month must be 0 (January) to 11 (December)');

    const start = new Date(Date.UTC(y, m, 1));
    const end = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59));

    const records = await prisma.staffAttendance.findMany({
      where: { staffId: req.user.staffId, date: { gte: start, lte: end } },
      select: { id: true, date: true, status: true, checkInTime: true, checkOutTime: true },
      orderBy: { date: 'asc' },
    });

    const presentCount = records.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length;
    const lateCount = records.filter((r) => r.status === 'LATE').length;
    const absentCount = records.filter((r) => r.status === 'ABSENT').length;
    const halfDayCount = records.filter((r) => r.status === 'HALF_DAY').length;
    const leaveCount = records.filter((r) => r.status === 'LEAVE').length;
    const totalMarked = records.length;
    const punctualityRate = totalMarked > 0 ? Number((((totalMarked - lateCount) / totalMarked) * 100).toFixed(1)) : 100;

    return sendSuccess(res, { records, presentCount, lateCount, absentCount, halfDayCount, leaveCount, totalMarked, punctualityRate }, 'Attendance retrieved successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getMyProfile,
  updateMyProfile,
  addMyQualification,
  addMyExperience,
  getMyLeaves,
  applyMyLeave,
  getMyAttendance,
  getLeaveTypes,
};
