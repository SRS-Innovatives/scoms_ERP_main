/**
 * Staff Mobile Nav <-> Permission Matrix Coverage
 *
 * Found by manual review, not by this test (it didn't exist yet): the original
 * scoms-app-staff role->tab mapping gave Principal/Vice Principal/Staff the same
 * Attendance/Homework/Examination tabs as Teacher, and gave Teacher/HOD a "Publish
 * Marks" button — but the real permission matrix shows Principal/VP/Staff lack
 * ATTENDANCE_MARK/ASSIGNMENTS_VIEW/MARKS_ENTER entirely, and Teacher/HOD lack
 * RESULTS_PUBLISH (only Principal/VP/Exam Admin/Admin can publish). Every one of
 * those would have 403'd in the app. Fixed in scoms-app-staff/src/navigation/
 * moduleRegistry.tsx and the Examination screen; this test locks the fix in place.
 *
 * ROLE_SCREEN_PERMISSIONS mirrors the `roles` of each entry in scoms-app-staff/src/navigation/
 * moduleRegistry.tsx (which screens a role gets) plus the permission each of those screens
 * calls (see docs/mobile-api.md for the route list). Kept in sync by hand — this suite is
 * plain JS, not TypeScript, so it can't import the .tsx file directly. Super Admin's App
 * Module Access can hide more on top (test/staffAppModules.test.js).
 */
process.env.RBAC_ENFORCEMENT_ENABLED = 'true';

const shadowPermission = require('../shared/middleware/shadowPermission');
const { ROLES, PERMISSIONS } = require('../shared/constants/roles');

const ROLE_SCREEN_PERMISSIONS = {
  // Attendance (view+mark), Homework (view), Examination (view+enter, NOT publish — see above), Leave, Timetable
  [ROLES.TEACHER]: [
    PERMISSIONS.ATTENDANCE_VIEW,
    PERMISSIONS.ATTENDANCE_MARK,
    PERMISSIONS.ASSIGNMENTS_VIEW,
    PERMISSIONS.EXAMS_VIEW,
    PERMISSIONS.MARKS_ENTER,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.TIMETABLE_VIEW,
    PERMISSIONS.PTM_MANAGE, // PTM Notes
    // Added modules (staff-app.md): Research, Events & Clubs (mark attendance), Appointments, Achievements,
    // Question Bank + paper generator, Photo Gallery, SMS to Parents
    PERMISSIONS.RESEARCH_MANAGE,
    PERMISSIONS.EVENTS_MANAGE,
    PERMISSIONS.APPOINTMENTS_MANAGE,
    PERMISSIONS.ACHIEVEMENTS_MANAGE,
    PERMISSIONS.QUESTIONS_VIEW,
    PERMISSIONS.QUESTIONS_CREATE,
    PERMISSIONS.QUESTIONS_GENERATE_PAPER,
    PERMISSIONS.GALLERY_MANAGE,
    PERMISSIONS.NOTIFICATIONS_SEND,
    PERMISSIONS.LAB_MANAGE, // Lab Equipment
  ],
  // Same screens as Teacher, plus correction review and PTM notes. LEAVE_APPLY was missing
  // for HOD / Principal / VP (their "Apply Leave" 403'd under RBAC enforcement) — granted.
  [ROLES.HOD]: [
    PERMISSIONS.ATTENDANCE_VIEW,
    PERMISSIONS.ATTENDANCE_MARK,
    PERMISSIONS.ASSIGNMENTS_VIEW,
    PERMISSIONS.EXAMS_VIEW,
    PERMISSIONS.MARKS_ENTER,
    PERMISSIONS.TIMETABLE_VIEW,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.ATTENDANCE_APPROVE,
    PERMISSIONS.PTM_MANAGE,
    // same added modules as the Teacher (HOD gained questions.generate_paper and notifications.send for them)
    PERMISSIONS.RESEARCH_MANAGE,
    PERMISSIONS.EVENTS_MANAGE,
    PERMISSIONS.APPOINTMENTS_MANAGE,
    PERMISSIONS.ACHIEVEMENTS_MANAGE,
    PERMISSIONS.QUESTIONS_VIEW,
    PERMISSIONS.QUESTIONS_CREATE,
    PERMISSIONS.QUESTIONS_GENERATE_PAPER,
    PERMISSIONS.GALLERY_MANAGE,
    PERMISSIONS.NOTIFICATIONS_SEND,
    PERMISSIONS.LAB_MANAGE,
  ],
  // Leave Approvals, Corrections, PTM Notes, My Leave
  [ROLES.PRINCIPAL]: [PERMISSIONS.LEAVE_APPLY, PERMISSIONS.ATTENDANCE_APPROVE, PERMISSIONS.PTM_MANAGE, PERMISSIONS.APPOINTMENTS_MANAGE, PERMISSIONS.GALLERY_MANAGE],
  [ROLES.VICE_PRINCIPAL]: [PERMISSIONS.LEAVE_APPLY, PERMISSIONS.ATTENDANCE_APPROVE, PERMISSIONS.PTM_MANAGE, PERMISSIONS.APPOINTMENTS_MANAGE, PERMISSIONS.GALLERY_MANAGE],
  [ROLES.LIBRARIAN]: [PERMISSIONS.LIBRARY_MANAGE],
  [ROLES.TRANSPORT_MANAGER]: [PERMISSIONS.TRANSPORT_MANAGE],
  // ACCOUNTANT: no Fee Desk tab any more — fees are handled by the Institute Admin only; the Expenses desk is theirs
  [ROLES.ACCOUNTANT]: [PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.EXPENSES_CREATE],
  [ROLES.HOSTEL_WARDEN]: [PERMISSIONS.HOSTEL_MANAGE],
  [ROLES.EXAM_ADMIN]: [PERMISSIONS.EXAMS_VIEW, PERMISSIONS.EXAMS_CREATE],
  [ROLES.PLACEMENT_OFFICER]: [PERMISSIONS.PLACEMENT_MANAGE],
  // Staff / Accountant: Timetable + My Leave etc. — permissions covered by the catalog
  // check in test/staffAppModules.test.js.
};

const check = (role, permission) => new Promise((resolve) => {
  const mw = shadowPermission(permission);
  mw({ user: { role, id: 'test' }, method: 'GET', originalUrl: '/test' }, {}, (err) => resolve(!err));
});

(async () => {
  let failures = 0;
  console.log('🧪 Checking every staff mobile tab\'s permission requirement against the real matrix...\n');

  for (const [role, permissions] of Object.entries(ROLE_SCREEN_PERMISSIONS)) {
    for (const permission of permissions) {
      const allowed = await check(role, permission);
      console.log(`${allowed ? '✅' : '❌'} ${role.padEnd(20)} ${permission.padEnd(28)} allowed=${allowed}`);
      if (!allowed) failures++;
    }
  }

  process.env.RBAC_ENFORCEMENT_ENABLED = 'false';

  if (failures > 0) {
    console.error(`\n❌ FAIL: ${failures} role(s) are missing a permission their own mobile tab actually calls — that tab would 403 in the app.`);
    process.exit(1);
  }
  console.log('\n🎉 Every staff role listed in moduleRegistry.tsx has every permission its own mobile screens call.');
})();
