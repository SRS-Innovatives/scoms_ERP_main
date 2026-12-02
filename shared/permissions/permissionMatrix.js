/**
 * Role to Permissions Mapping Matrix for SCOMS RBAC
 */

const { ROLES, PERMISSIONS } = require('../constants/roles');

/** Platform owners: Platform Admin can do everything Super Admin can (fixed — not editable in the Permission Matrix). */
const FULL_ACCESS_ROLES = [ROLES.SUPER_ADMIN, ROLES.PLATFORM_ADMIN];
const hasFullAccess = (role) => FULL_ACCESS_ROLES.includes(role);

const ROLE_PERMISSIONS = {
  [ROLES.SUPER_ADMIN]: Object.values(PERMISSIONS),
  [ROLES.PLATFORM_ADMIN]: Object.values(PERMISSIONS),

  [ROLES.INSTITUTE_ADMIN]: [
    PERMISSIONS.ACADEMICS_VIEW,
    PERMISSIONS.ACADEMICS_MANAGE,
    PERMISSIONS.USERS_VIEW,
    PERMISSIONS.USERS_CREATE,
    PERMISSIONS.USERS_UPDATE,
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.STUDENTS_CREATE,
    PERMISSIONS.STUDENTS_UPDATE,
    PERMISSIONS.STUDENTS_PROMOTE,
    PERMISSIONS.STAFF_VIEW,
    PERMISSIONS.STAFF_CREATE,
    PERMISSIONS.STAFF_UPDATE,
    PERMISSIONS.ATTENDANCE_VIEW,
    PERMISSIONS.ATTENDANCE_MARK,
    PERMISSIONS.ATTENDANCE_UPDATE,
    PERMISSIONS.LEAVE_VIEW,
    PERMISSIONS.LEAVE_APPROVE,
    PERMISSIONS.TIMETABLE_VIEW,
    PERMISSIONS.TIMETABLE_MANAGE,
    PERMISSIONS.EXAMS_VIEW,
    PERMISSIONS.EXAMS_CREATE,
    // Admin portal's Marks Entry (oversight entry/correction) and Homework screens
    PERMISSIONS.MARKS_ENTER,
    PERMISSIONS.ASSIGNMENTS_VIEW,
    PERMISSIONS.MARKS_VERIFY,
    PERMISSIONS.ATTENDANCE_APPROVE,
    PERMISSIONS.TIMETABLE_SUBSTITUTE_APPROVE,
    PERMISSIONS.FEES_CONCESSION_APPROVE,
    PERMISSIONS.MARKS_APPROVE,
    PERMISSIONS.RESULTS_PUBLISH,
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.FEES_VIEW,
    PERMISSIONS.FEES_SETUP,
    PERMISSIONS.FEES_COLLECT,
    PERMISSIONS.FEES_REFUND,
    PERMISSIONS.LIBRARY_MANAGE,
    PERMISSIONS.TRANSPORT_MANAGE,
    PERMISSIONS.HOSTEL_MANAGE,
    PERMISSIONS.CERTIFICATES_GENERATE,
    PERMISSIONS.ANNOUNCEMENTS_CREATE,
    PERMISSIONS.NOTIFICATIONS_SEND,
    PERMISSIONS.GRIEVANCES_RESOLVE,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.ANALYTICS_VIEW,
    PERMISSIONS.PLACEMENT_MANAGE,
    PERMISSIONS.EXPENSES_VIEW,
    PERMISSIONS.EXPENSES_CREATE,
    PERMISSIONS.EXPENSES_APPROVE,
  ],

  [ROLES.PRINCIPAL]: [
    // apply for their OWN leave (staff Leave screen) — was missing, so under RBAC
    // enforcement (production) they could not apply at all. Approval stays with the admin.
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.ACADEMICS_VIEW,
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.STAFF_VIEW,
    PERMISSIONS.ATTENDANCE_VIEW,
    PERMISSIONS.LEAVE_APPROVE,
    PERMISSIONS.EXAMS_VIEW,
    PERMISSIONS.MARKS_VERIFY,
    PERMISSIONS.ATTENDANCE_APPROVE,
    PERMISSIONS.TIMETABLE_SUBSTITUTE_APPROVE,
    PERMISSIONS.MARKS_APPROVE,
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.RESULTS_PUBLISH,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.ANALYTICS_VIEW,
    PERMISSIONS.APPOINTMENTS_MANAGE,
    PERMISSIONS.PTM_MANAGE,
    PERMISSIONS.MESSAGING_ACCESS,
    PERMISSIONS.GALLERY_MANAGE,
  ],

  // Mirrors PRINCIPAL — same oversight scope, no institution-wide unique permission of
  // its own in the current feature set. Previously had NO entry in this matrix at all
  // (hasPermission() silently returned false for every permission), a real gap found
  // during Phase 3 shadow-mode wiring, not a pre-existing intentional restriction.
  [ROLES.VICE_PRINCIPAL]: [
    // apply for their OWN leave (staff Leave screen) — was missing, so under RBAC
    // enforcement (production) they could not apply at all. Approval stays with the admin.
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.ACADEMICS_VIEW,
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.STAFF_VIEW,
    PERMISSIONS.ATTENDANCE_VIEW,
    PERMISSIONS.LEAVE_APPROVE,
    PERMISSIONS.EXAMS_VIEW,
    PERMISSIONS.MARKS_VERIFY,
    PERMISSIONS.ATTENDANCE_APPROVE,
    PERMISSIONS.TIMETABLE_SUBSTITUTE_APPROVE,
    PERMISSIONS.MARKS_APPROVE,
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.RESULTS_PUBLISH,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.ANALYTICS_VIEW,
    PERMISSIONS.APPOINTMENTS_MANAGE,
    PERMISSIONS.PTM_MANAGE,
    PERMISSIONS.MESSAGING_ACCESS,
    PERMISSIONS.GALLERY_MANAGE,
  ],

  [ROLES.HOD]: [
    // apply for their OWN leave (staff Leave screen) — was missing, so under RBAC
    // enforcement (production) they could not apply at all. Approval stays with the admin.
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.ACADEMICS_VIEW,
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.STAFF_VIEW,
    PERMISSIONS.ATTENDANCE_VIEW,
    PERMISSIONS.ATTENDANCE_MARK,
    PERMISSIONS.TIMETABLE_VIEW,
    PERMISSIONS.ASSIGNMENTS_VIEW,
    PERMISSIONS.ASSIGNMENTS_CREATE,
    PERMISSIONS.MATERIALS_VIEW,
    PERMISSIONS.MATERIALS_UPLOAD,
    PERMISSIONS.EXAMS_VIEW,
    PERMISSIONS.MARKS_ENTER,
    PERMISSIONS.MARKS_VERIFY,
    PERMISSIONS.ATTENDANCE_APPROVE,
    PERMISSIONS.TIMETABLE_SUBSTITUTE_APPROVE,
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.QUESTIONS_VIEW,
    PERMISSIONS.QUESTIONS_CREATE,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.LAB_MANAGE,
    PERMISSIONS.APPOINTMENTS_MANAGE,
    PERMISSIONS.PTM_MANAGE,
    PERMISSIONS.ACHIEVEMENTS_MANAGE,
    PERMISSIONS.MESSAGING_ACCESS,
    PERMISSIONS.RESEARCH_MANAGE,
    PERMISSIONS.GALLERY_MANAGE,
    PERMISSIONS.EVENTS_MANAGE,
    // HODs prepare subject papers too (the Question Bank module lists them; they could add questions but not generate)
    PERMISSIONS.QUESTIONS_GENERATE_PAPER,
    // SMS to the parents of the classes they teach (limited per person per day: STAFF_SMS_DAILY_LIMIT)
    PERMISSIONS.NOTIFICATIONS_SEND,
  ],

  [ROLES.TEACHER]: [
    PERMISSIONS.ACADEMICS_VIEW,
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.ATTENDANCE_VIEW,
    PERMISSIONS.ATTENDANCE_MARK,
    PERMISSIONS.ATTENDANCE_UPDATE,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.TIMETABLE_VIEW,
    PERMISSIONS.ASSIGNMENTS_VIEW,
    PERMISSIONS.ASSIGNMENTS_CREATE,
    PERMISSIONS.ASSIGNMENTS_GRADE,
    PERMISSIONS.MATERIALS_VIEW,
    PERMISSIONS.MATERIALS_UPLOAD,
    PERMISSIONS.EXAMS_VIEW,
    PERMISSIONS.MARKS_ENTER,
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.QUESTIONS_VIEW,
    PERMISSIONS.QUESTIONS_CREATE,
    PERMISSIONS.QUESTIONS_GENERATE_PAPER,
    PERMISSIONS.ANNOUNCEMENTS_CREATE,
    PERMISSIONS.LAB_MANAGE,
    PERMISSIONS.ACHIEVEMENTS_MANAGE,
    PERMISSIONS.MESSAGING_ACCESS,
    PERMISSIONS.RESEARCH_MANAGE,
    PERMISSIONS.GALLERY_MANAGE,
    PERMISSIONS.EVENTS_MANAGE,
    // PTM notes — teachers hold most parent meetings; the server still limits a note to
    // students of classes the teacher teaches (parentMeetingController)
    PERMISSIONS.PTM_MANAGE,
    // Counselling appointments — students book with the teachers of their own class, so the
    // teacher must be able to see and answer those requests (the list is limited to requests
    // booked with them: appointmentController filters by staffId = me).
    PERMISSIONS.APPOINTMENTS_MANAGE,
    // SMS to the parents of the classes they teach (limited per person per day: STAFF_SMS_DAILY_LIMIT)
    PERMISSIONS.NOTIFICATIONS_SEND,
  ],

  [ROLES.STAFF]: [
    PERMISSIONS.ACADEMICS_VIEW,
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.TIMETABLE_VIEW,
    PERMISSIONS.MATERIALS_VIEW,
    PERMISSIONS.MESSAGING_ACCESS,
  ],

  [ROLES.ACCOUNTANT]: [
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.TIMETABLE_VIEW,
    PERMISSIONS.EXPENSES_VIEW,
    PERMISSIONS.EXPENSES_CREATE,
  ],

  [ROLES.LIBRARIAN]: [
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.LIBRARY_MANAGE,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.TIMETABLE_VIEW,
  ],

  // The following 4 roles had NO entry in this matrix at all before Phase 3 — a real
  // gap (hasPermission() silently returned false for everything), not an intentional
  // restriction. Scoped to each role's actual job function and the routes it already
  // has live access to via Staff_backend today.
  [ROLES.TRANSPORT_MANAGER]: [
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.TRANSPORT_MANAGE,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.TIMETABLE_VIEW,
  ],

  [ROLES.HOSTEL_WARDEN]: [
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.HOSTEL_MANAGE,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.TIMETABLE_VIEW,
  ],

  [ROLES.EXAM_ADMIN]: [
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.EXAMS_VIEW,
    PERMISSIONS.EXAMS_CREATE,
    PERMISSIONS.MARKS_ENTER,
    PERMISSIONS.MARKS_VERIFY,
    PERMISSIONS.MARKS_APPROVE,
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.RESULTS_PUBLISH,
    PERMISSIONS.QUESTIONS_VIEW,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.TIMETABLE_VIEW,
    PERMISSIONS.REPORTS_VIEW,
  ],

  [ROLES.PLACEMENT_OFFICER]: [
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.PLACEMENT_MANAGE,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.TIMETABLE_VIEW,
  ],

  [ROLES.STUDENT]: [
    PERMISSIONS.ACADEMICS_VIEW,
    PERMISSIONS.ATTENDANCE_VIEW,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.TIMETABLE_VIEW,
    PERMISSIONS.ASSIGNMENTS_VIEW,
    PERMISSIONS.ASSIGNMENTS_SUBMIT,
    PERMISSIONS.MATERIALS_VIEW,
    PERMISSIONS.EXAMS_VIEW,
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.FEES_VIEW,
    PERMISSIONS.PAYMENTS_ONLINE,
    PERMISSIONS.GRIEVANCES_SUBMIT,
    PERMISSIONS.AI_ACCESS,
  ],

  [ROLES.PARENT]: [
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.ATTENDANCE_VIEW,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.TIMETABLE_VIEW,
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.FEES_VIEW,
    PERMISSIONS.PAYMENTS_ONLINE,
    // view-only access to the child's homework, study materials and exam schedule / hall
    // ticket — without these the parent app's screens got 403 under RBAC enforcement.
    // Submitting homework stays blocked for parents (blockParentWrite).
    PERMISSIONS.ASSIGNMENTS_VIEW,
    PERMISSIONS.MATERIALS_VIEW,
    PERMISSIONS.EXAMS_VIEW,
  ],
};

const hasPermission = (userRole, requiredPermission) => {
  if (hasFullAccess(userRole)) return true;
  const permissions = ROLE_PERMISSIONS[userRole] || [];
  return permissions.includes(requiredPermission);
};

/** Same decision as hasPermission(), but checks a saved RolePermissionOverride row
 * first — SuperAdmin's Permission Matrix page writes there (userController.js
 * updateRolePermissions), and until this function existed nothing ever read it back
 * for real enforcement, only for redisplaying it in that same page. A role with no
 * override row behaves exactly like hasPermission(). */
const hasPermissionAsync = async (prisma, userRole, requiredPermission) => {
  if (hasFullAccess(userRole)) return true;
  const override = await prisma.rolePermissionOverride.findUnique({ where: { role: userRole } });
  const permissions = override ? override.permissions : (ROLE_PERMISSIONS[userRole] || []);
  return Array.isArray(permissions) && permissions.includes(requiredPermission);
};

/** Every permission a role has (Super Admin's override first) — the portals hide what the person cannot use. */
const permissionsOfRole = async (prisma, userRole) => {
  if (hasFullAccess(userRole)) return ['*'];
  const override = await prisma.rolePermissionOverride.findUnique({ where: { role: userRole } });
  const permissions = override ? override.permissions : (ROLE_PERMISSIONS[userRole] || []);
  return Array.isArray(permissions) ? permissions : [];
};

module.exports = {
  FULL_ACCESS_ROLES,
  hasFullAccess,
  ROLE_PERMISSIONS,
  hasPermission,
  hasPermissionAsync,
  permissionsOfRole,
};
