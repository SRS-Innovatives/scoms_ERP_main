/**
 * Staff API Routes Definition
 */

const express = require('express');
const multer = require('multer');
const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const authController = require('../controllers/authController');
const attendanceController = require('../controllers/attendanceController');
const assignmentController = require('../controllers/assignmentController');
const examController = require('../controllers/examController');
const announcementController = require('../controllers/announcementController');
const circularController = require('../controllers/circularController');
const timetableController = require('../controllers/timetableController');
const dashboardSummaryController = require('../controllers/dashboardSummaryController');
const profileController = require('../controllers/profileController');
const staffDocumentController = require('../controllers/staffDocumentController');
const examDutyController = require('../controllers/examDutyController');
const libraryController = require('../controllers/libraryController');
const eventController = require('../controllers/eventController');
const clubController = require('../controllers/clubController');
const materialController = require('../controllers/materialController');
const studentLeaveController = require('../controllers/studentLeaveController');
const scholarshipApprovalController = require('../controllers/scholarshipApprovalController');
const messageController = require('../controllers/messageController');
const labController = require('../controllers/labController');
const appointmentController = require('../controllers/appointmentController');
const parentMeetingController = require('../controllers/parentMeetingController');
const smsController = require('../controllers/smsController');
const achievementController = require('../controllers/achievementController');
const studentLookupController = require('../controllers/studentLookupController');
const researchController = require('../controllers/researchController');
const galleryController = require('../controllers/galleryController');
const academicCalendarController = require('../controllers/academicCalendarController');
const examAdminController = require('../controllers/examAdminController');
const feeDeskController = require('../controllers/feeDeskController');
const expenseController = require('../controllers/expenseController');
const transportController = require('../controllers/transportController');
const hostelController = require('../controllers/hostelController');
const placementController = require('../controllers/placementController');
const {
  requireAuth, requireTenant, requireModule, handleForgotPassword, handleVerifyOtp, handleResetPassword,
  loginLimiter, otpLimiter,
  handleGetNotifications, handleGetUnreadCount, handleMarkNotificationRead, handleMarkAllNotificationsRead,
  shadowPermission, requirePermissionStrict, PERMISSIONS, AuthorizationError, requireRole, ROLES,
} = require('../../../shared');

// Standalone Auth Routes
router.post('/auth/login', loginLimiter, authController.login);
router.post('/auth/login/verify-otp', otpLimiter, authController.verifyLoginOtp);
router.post('/auth/login/resend-otp', otpLimiter, authController.resendLoginOtp);
router.post('/auth/forgot-password', otpLimiter, handleForgotPassword);
router.post('/auth/verify-otp', otpLimiter, handleVerifyOtp);
router.post('/auth/reset-password', otpLimiter, handleResetPassword);
router.post('/auth/refresh', authController.refreshToken);
router.post('/auth/logout', authController.logout);

// Guarded Tenant Routes
router.use(requireAuth);
router.use(requireTenant);
// The Staff API is for staff only — the same roles the Staff portal's sign-in admits. Without
// this a student's or parent's token could call staff routes.
router.use(requireRole(
  ROLES.PRINCIPAL, ROLES.VICE_PRINCIPAL, ROLES.HOD, ROLES.TEACHER, ROLES.STAFF, ROLES.ACCOUNTANT, ROLES.LIBRARIAN,
  ROLES.TRANSPORT_MANAGER, ROLES.HOSTEL_WARDEN, ROLES.EXAM_ADMIN, ROLES.PLACEMENT_OFFICER,
));

// Sub-modules Super Admin switched off for this institution answer 403 FEATURE_DISABLED
// (shared/constants/featureCatalog.js API_PATHS.staff; paths not listed there are untouched)
router.use(require('../../../shared/features/featureGuard').requireFeatures('staff'));
router.get('/auth/me', authController.getMe);
router.post('/auth/change-password', authController.changePassword);
router.patch('/auth/profile', authController.updateProfile);

// Notification Center
router.get('/notifications', handleGetNotifications);
router.get('/notifications/unread-count', handleGetUnreadCount);

// Home screen in one request — counts + today's timetable (dashboardSummaryController)
router.get('/dashboard/summary', dashboardSummaryController.getDashboardSummary);
router.patch('/notifications/:id/read', handleMarkNotificationRead);
router.patch('/notifications/read-all', handleMarkAllNotificationsRead);

// Profile (self-service)
router.get('/profile/me', profileController.getMyProfile);
router.patch('/profile/me', profileController.updateMyProfile);
// your own bank account / PAN in full (masked in every other response); the view is audited
router.get('/profile/me/bank', require('../../../shared/security/revealController').ownBank);
router.post('/profile/qualifications', profileController.addMyQualification);
router.post('/profile/experience', profileController.addMyExperience);
// the signed-in staff member's own documents (Profile → Documents Upload)
router.get('/profile/documents', staffDocumentController.listMyDocuments);
router.post('/profile/documents', staffDocumentController.uploadMyDocument);
router.delete('/profile/documents/:id', staffDocumentController.deleteMyDocument);

// Leave (self-service)
router.get('/leave/types', profileController.getLeaveTypes);
router.get('/leave', profileController.getMyLeaves);
router.post('/leave', shadowPermission(PERMISSIONS.LEAVE_APPLY), profileController.applyMyLeave);

// Attendance Routes
router.use('/attendance', requireModule('attendance'));
router.get('/attendance/self', profileController.getMyAttendance);
router.get('/attendance/pending-summary', shadowPermission(PERMISSIONS.ATTENDANCE_VIEW), attendanceController.getPendingSummary);
router.get('/attendance/sms-status', shadowPermission(PERMISSIONS.ATTENDANCE_VIEW), attendanceController.getSmsStatus);
router.get('/attendance/my-classes', shadowPermission(PERMISSIONS.ATTENDANCE_VIEW), attendanceController.getMyClasses);
router.get('/attendance/class-teacher-sections', shadowPermission(PERMISSIONS.ATTENDANCE_VIEW), attendanceController.getClassTeacherSections);
router.get('/attendance/roster', shadowPermission(PERMISSIONS.ATTENDANCE_VIEW), attendanceController.getRoster);
router.get('/attendance/session', shadowPermission(PERMISSIONS.ATTENDANCE_VIEW), attendanceController.getSession);
router.get('/attendance/history', shadowPermission(PERMISSIONS.ATTENDANCE_VIEW), attendanceController.getHistory);
router.get('/attendance/monthly-grid', shadowPermission(PERMISSIONS.ATTENDANCE_VIEW), attendanceController.getMonthlyGrid);
router.post('/attendance/mark', shadowPermission(PERMISSIONS.ATTENDANCE_MARK), attendanceController.markAttendance);
router.patch('/attendance/:sessionId', shadowPermission(PERMISSIONS.ATTENDANCE_UPDATE), attendanceController.updateAttendance);
router.post('/attendance/:sessionId/corrections', shadowPermission(PERMISSIONS.ATTENDANCE_UPDATE), attendanceController.createCorrectionRequest);
router.get('/attendance-corrections/mine', requireModule('attendance'), shadowPermission(PERMISSIONS.ATTENDANCE_VIEW), attendanceController.getMyCorrectionRequests);
router.get('/attendance-corrections', requireModule('attendance'), requirePermissionStrict(PERMISSIONS.ATTENDANCE_APPROVE), attendanceController.getPendingCorrections);
router.post('/attendance-corrections/:id/review', requireModule('attendance'), requirePermissionStrict(PERMISSIONS.ATTENDANCE_APPROVE), attendanceController.reviewCorrectionRequest);

// Assignment / Homework Routes
router.use('/assignments', requireModule('homework'));
router.get('/assignments/my-classes', shadowPermission(PERMISSIONS.ASSIGNMENTS_VIEW), assignmentController.getMyClasses);
router.get('/assignments', shadowPermission(PERMISSIONS.ASSIGNMENTS_VIEW), assignmentController.getAssignments);
router.post('/assignments', shadowPermission(PERMISSIONS.ASSIGNMENTS_CREATE), assignmentController.createAssignment);
router.get('/assignments/:id', shadowPermission(PERMISSIONS.ASSIGNMENTS_VIEW), assignmentController.getAssignmentById);
router.get('/assignments/:id/submissions', shadowPermission(PERMISSIONS.ASSIGNMENTS_VIEW), assignmentController.getSubmissions);
router.patch('/assignments/submissions/:submissionId/evaluate', shadowPermission(PERMISSIONS.ASSIGNMENTS_GRADE), assignmentController.evaluateSubmission);

// Question Bank & Paper Generator Routes
router.use('/questions', requireModule('examination'));
router.get('/questions', shadowPermission(PERMISSIONS.QUESTIONS_VIEW), examController.getQuestions);
router.get('/questions/my-subjects', shadowPermission(PERMISSIONS.QUESTIONS_VIEW), examController.getMySubjects);
router.post('/questions', shadowPermission(PERMISSIONS.QUESTIONS_CREATE), examController.createQuestion);
router.post('/questions/generate-paper', shadowPermission(PERMISSIONS.QUESTIONS_GENERATE_PAPER), examController.generateQuestionPaper);

// Exam Duties & Marks Entry
router.use('/exams', requireModule('examination'));
router.use('/exam-schedules', requireModule('examination'));
// duties the Institute Admin allotted to me — the Duty Allotment Letter
router.get('/exam-duties/mine', requireModule('examination'), examDutyController.getMyDuties);
router.get('/exams/my-schedules', shadowPermission(PERMISSIONS.EXAMS_VIEW), examController.getMySchedules);
router.get('/exams/subject-performance', shadowPermission(PERMISSIONS.EXAMS_VIEW), examController.getSubjectPerformance);
router.get('/exams/student-performance', shadowPermission(PERMISSIONS.EXAMS_VIEW), examController.getStudentPerformanceSummary);
router.get('/exam-schedules/:scheduleId/roster', shadowPermission(PERMISSIONS.EXAMS_VIEW), examController.getRoster);
router.post('/exam-schedules/:scheduleId/marks', shadowPermission(PERMISSIONS.MARKS_ENTER), examController.saveMarks);
router.post('/exam-schedules/:scheduleId/publish', shadowPermission(PERMISSIONS.RESULTS_PUBLISH), examController.publishMarks);
router.get('/exam-schedules/:scheduleId/marks-template', shadowPermission(PERMISSIONS.MARKS_ENTER), examController.getMarksTemplate);
router.post('/exam-schedules/:scheduleId/import', upload.single('file'), shadowPermission(PERMISSIONS.MARKS_ENTER), examController.parseMarksImport);
router.post('/exam-schedules/:scheduleId/submit', shadowPermission(PERMISSIONS.MARKS_ENTER), examController.submitMarks);
router.post('/exam-schedules/:scheduleId/corrections', shadowPermission(PERMISSIONS.MARKS_ENTER), examController.createCorrectionRequest);
router.get('/exams/my-corrections', shadowPermission(PERMISSIONS.MARKS_ENTER), examController.getMyCorrectionRequests);
router.get('/exams/review-queue', requirePermissionStrict(PERMISSIONS.MARKS_VERIFY), examController.getReviewQueue);
router.post('/exam-schedules/:scheduleId/verify', requirePermissionStrict(PERMISSIONS.MARKS_VERIFY), examController.verifyMarks);
router.post('/exam-schedules/:scheduleId/return', requirePermissionStrict(PERMISSIONS.MARKS_VERIFY), examController.returnMarks);
router.post('/exam-schedules/:scheduleId/approve', requirePermissionStrict(PERMISSIONS.MARKS_APPROVE), examController.approveMarks);

// Announcements
router.use('/announcements', requireModule('communication'));
router.get('/announcements', announcementController.getAnnouncements);
router.post('/announcements', shadowPermission(PERMISSIONS.ANNOUNCEMENTS_CREATE), announcementController.createAnnouncement);

// Official circulars from the Institute Admin (audience ALL / STAFF)
router.get('/circulars', requireModule('communication'), circularController.getCirculars);
router.get('/circulars/:id', requireModule('communication'), circularController.getCircular);

// Timetable
router.use('/timetable', requireModule('timetable'));
router.get('/timetable/my', shadowPermission(PERMISSIONS.TIMETABLE_VIEW), timetableController.getMyTimetable);
router.post('/timetable/substitutes', shadowPermission(PERMISSIONS.TIMETABLE_VIEW), timetableController.createSubstituteRequest);
router.get('/timetable/substitutes/mine', shadowPermission(PERMISSIONS.TIMETABLE_VIEW), timetableController.getMySubstituteRequests);
router.get('/timetable/substitutes/covering', shadowPermission(PERMISSIONS.TIMETABLE_VIEW), timetableController.getMyCoverClasses);
router.post('/timetable/substitutes/:id/cancel', shadowPermission(PERMISSIONS.TIMETABLE_VIEW), timetableController.cancelSubstituteRequest);
router.get('/timetable/substitutes', requirePermissionStrict(PERMISSIONS.TIMETABLE_SUBSTITUTE_APPROVE), timetableController.getPendingSubstituteRequests);
router.get('/timetable/substitutes/:id/available', requirePermissionStrict(PERMISSIONS.TIMETABLE_SUBSTITUTE_APPROVE), timetableController.getAvailableSubstitutes);
router.post('/timetable/substitutes/:id/review', requirePermissionStrict(PERMISSIONS.TIMETABLE_SUBSTITUTE_APPROVE), timetableController.reviewSubstituteRequest);

// Library Desk
router.use('/library', requireModule('library'));
router.get('/library/students', shadowPermission(PERMISSIONS.LIBRARY_MANAGE), libraryController.searchStudents);
router.get('/library/books', shadowPermission(PERMISSIONS.LIBRARY_MANAGE), libraryController.searchBooks);
router.post('/library/issue', shadowPermission(PERMISSIONS.LIBRARY_MANAGE), libraryController.issueBook);
router.get('/library/issues', shadowPermission(PERMISSIONS.LIBRARY_MANAGE), libraryController.getActiveIssues);
router.post('/library/return', shadowPermission(PERMISSIONS.LIBRARY_MANAGE), libraryController.returnBook);
router.get('/library/fines', shadowPermission(PERMISSIONS.LIBRARY_MANAGE), libraryController.getFines);
router.patch('/library/fines/:id/collect', shadowPermission(PERMISSIONS.LIBRARY_MANAGE), libraryController.collectFine);

// Campus Events (read-only calendar view)
router.use('/events', requireModule('events_clubs'));
router.get('/events', eventController.getEvents);
router.get('/events/:eventId/registrations', eventController.getEventRegistrations);
router.post('/events/:eventId/attendance', shadowPermission(PERMISSIONS.EVENTS_MANAGE), eventController.markEventAttendance);

// Lab Equipment & Asset Register
router.use('/lab', requireModule('inventory'));
router.get('/lab/students', shadowPermission(PERMISSIONS.LAB_MANAGE), studentLookupController.searchMyStudents); // the picker for "issue to a student"
router.get('/lab/assets', shadowPermission(PERMISSIONS.LAB_MANAGE), labController.getLabAssets);
router.post('/lab/assets', shadowPermission(PERMISSIONS.LAB_MANAGE), labController.createLabAsset);
router.get('/lab/issues', shadowPermission(PERMISSIONS.LAB_MANAGE), labController.getIssuedEquipment);
router.post('/lab/issue', shadowPermission(PERMISSIONS.LAB_MANAGE), labController.issueEquipment);
router.patch('/lab/issues/:issueId/return', shadowPermission(PERMISSIONS.LAB_MANAGE), labController.returnEquipment);

// Appointment Requests
router.use('/appointments', requireModule('counselling'));
router.get('/appointments', shadowPermission(PERMISSIONS.APPOINTMENTS_MANAGE), appointmentController.getMyAppointments);
router.patch('/appointments/:id', shadowPermission(PERMISSIONS.APPOINTMENTS_MANAGE), appointmentController.updateAppointmentStatus);

// Parent-Teacher Meeting Notes
router.use('/parent-meetings', requireModule('ptm'));
// Online Meetings — a teacher's video parent meetings (a class or one parent) · shared/meetings
const meetingController = require('../../../shared/meetings/meetingController');
router.use('/meetings', requireModule('online_meetings'));
router.get('/meetings', shadowPermission(PERMISSIONS.PTM_MANAGE), meetingController.list);
router.get('/meetings/requests', shadowPermission(PERMISSIONS.PTM_MANAGE), meetingController.requestList);
router.get('/meetings/requests/count', shadowPermission(PERMISSIONS.PTM_MANAGE), meetingController.requestCount);
router.post('/meetings/requests/:id/accept', shadowPermission(PERMISSIONS.PTM_MANAGE), meetingController.requestAccept);
router.post('/meetings/requests/:id/decline', shadowPermission(PERMISSIONS.PTM_MANAGE), meetingController.requestDecline);
router.get('/meetings/options', shadowPermission(PERMISSIONS.PTM_MANAGE), meetingController.options);
router.get('/meetings/students', shadowPermission(PERMISSIONS.PTM_MANAGE), meetingController.students);
router.post('/meetings', shadowPermission(PERMISSIONS.PTM_MANAGE), meetingController.create);
router.patch('/meetings/:id', shadowPermission(PERMISSIONS.PTM_MANAGE), meetingController.update);
router.post('/meetings/:id/cancel', shadowPermission(PERMISSIONS.PTM_MANAGE), meetingController.cancel);
router.post('/meetings/:id/join', shadowPermission(PERMISSIONS.PTM_MANAGE), meetingController.join);
router.get('/meetings/:id/attendance', shadowPermission(PERMISSIONS.PTM_MANAGE), meetingController.attendance);
router.get('/parent-meetings', shadowPermission(PERMISSIONS.PTM_MANAGE), parentMeetingController.getMyNotes);
router.get('/parent-meetings/students', shadowPermission(PERMISSIONS.PTM_MANAGE), parentMeetingController.getMyStudents);
router.post('/parent-meetings', shadowPermission(PERMISSIONS.PTM_MANAGE), parentMeetingController.createNote);

// SMS Broadcast Center & History
router.get('/sms/sections', smsController.getMySections); // classes I can message
router.get('/sms/templates', smsController.getSmsTemplates); // ready-made class messages + the school's own
router.get('/sms/preview', shadowPermission(PERMISSIONS.NOTIFICATIONS_SEND), smsController.previewBroadcast); // how many SMS, before sending
router.post('/sms/estimate', shadowPermission(PERMISSIONS.NOTIFICATIONS_SEND), smsController.estimateBroadcast); // a template in each family's language: people per language + credits
router.post('/sms/broadcast', shadowPermission(PERMISSIONS.NOTIFICATIONS_SEND), smsController.broadcastToSection);
router.post('/sms/send-to-parent', shadowPermission(PERMISSIONS.NOTIFICATIONS_SEND), smsController.sendToParent);
router.get('/sms/history', smsController.getMyHistory);
router.get('/sms/parent-contacts', smsController.getParentContacts);

// Student Achievements / Event Certificate Entry
router.use('/achievements', requireModule('career_portfolio'));
router.get('/achievements/students', shadowPermission(PERMISSIONS.ACHIEVEMENTS_MANAGE), studentLookupController.searchMyStudents); // the picker
router.get('/achievements', shadowPermission(PERMISSIONS.ACHIEVEMENTS_MANAGE), achievementController.getAchievements);
router.post('/achievements', shadowPermission(PERMISSIONS.ACHIEVEMENTS_MANAGE), achievementController.createAchievement);

// Clubs & Societies (read-only view)
router.use('/clubs', requireModule('events_clubs'));
router.get('/clubs', clubController.getClubs);

// Study Materials
router.get('/materials/my-subjects', materialController.getMySubjects);
// Download History — which students opened this teacher's own materials
router.get('/materials/download-history', shadowPermission(PERMISSIONS.MATERIALS_VIEW), materialController.getDownloadSummary);
router.get('/materials/:id/downloads', shadowPermission(PERMISSIONS.MATERIALS_VIEW), materialController.getMaterialDownloads);
router.get('/materials', shadowPermission(PERMISSIONS.MATERIALS_VIEW), materialController.getMaterials);
router.post('/materials', shadowPermission(PERMISSIONS.MATERIALS_UPLOAD), materialController.createMaterial);
router.delete('/materials/:id', shadowPermission(PERMISSIONS.MATERIALS_UPLOAD), materialController.deleteMaterial);

// Student Leave Approval (for sections this staff member teaches)
// Access is decided per section inside the controller (class teacher decides, subject
// teachers view) — see shared/academic/teachingScope.js — not by a role-wide permission
router.get('/student-leave', studentLeaveController.getStudentLeaves);
router.patch('/student-leave/:id', studentLeaveController.updateStudentLeaveStatus);
// Students at risk (early warning): class teachers — their sections; Principal / VP — the whole school. No fee data.
const earlyWarning = require('../../../shared/students/earlyWarningController').staff;
router.get('/early-warning', earlyWarning.list);
router.get('/early-warning/:studentId', earlyWarning.detail);
router.post('/early-warning/:studentId/notes', earlyWarning.addNote);
router.post('/early-warning/:studentId/message', earlyWarning.message);
// Scholarship applications from students of my class(es) — the class teacher decides
router.get('/scholarship-approvals', requireModule('fee'), scholarshipApprovalController.getApprovals);
router.post('/scholarship-approvals/:id/review', requireModule('fee'), scholarshipApprovalController.reviewApplication);
// My Approvals — steps of the school's approval chains waiting for my role (shared/workflow/engine.js)
const approvalsController = require('../controllers/approvalsController');
router.get('/approvals', requireModule('workflow_engine'), approvalsController.getMyApprovals);
router.get('/approvals/:id', requireModule('workflow_engine'), approvalsController.getApproval);
router.post('/approvals/:id/decide', requireModule('workflow_engine'), approvalsController.decide);

// Messages
router.use('/messages', requireModule('messaging'));
router.get('/messages/students', shadowPermission(PERMISSIONS.MESSAGING_ACCESS), messageController.getMyStudents);
router.get('/messages/conversation', shadowPermission(PERMISSIONS.MESSAGING_ACCESS), messageController.getConversation);
router.post('/messages', shadowPermission(PERMISSIONS.MESSAGING_ACCESS), messageController.sendMessage);

// Research & Publications
router.use('/research', requireModule('research'));
router.get('/research', shadowPermission(PERMISSIONS.RESEARCH_MANAGE), researchController.getMyPublications);
router.post('/research', shadowPermission(PERMISSIONS.RESEARCH_MANAGE), researchController.createPublication);
router.patch('/research/:id', shadowPermission(PERMISSIONS.RESEARCH_MANAGE), researchController.updatePublication);
router.delete('/research/:id', shadowPermission(PERMISSIONS.RESEARCH_MANAGE), researchController.deletePublication);

// Photo Gallery
router.use('/gallery', requireModule('gallery'));
router.get('/gallery/albums', shadowPermission(PERMISSIONS.GALLERY_MANAGE), galleryController.getAlbums);
router.get('/gallery/albums/:id/photos', shadowPermission(PERMISSIONS.GALLERY_MANAGE), galleryController.getAlbumPhotos);
router.post('/gallery/albums/:id/photos', shadowPermission(PERMISSIONS.GALLERY_MANAGE), galleryController.addPhoto);

// Academic Calendar (read-only)
router.get('/academic-calendar', requireModule('academic_calendar'), academicCalendarController.getEvents);

// Exam Setup (Exam Admin — create/schedule; marks entry & publishing already above)
router.use('/exam-setup', requireModule('examination'));
router.get('/exam-setup/academic-years', shadowPermission(PERMISSIONS.EXAMS_VIEW), examAdminController.getAcademicYears);
router.get('/exam-setup/exams', shadowPermission(PERMISSIONS.EXAMS_VIEW), examAdminController.getExams);
router.post('/exam-setup/exams', shadowPermission(PERMISSIONS.EXAMS_CREATE), examAdminController.createExam);
router.patch('/exam-setup/exams/:id/status', shadowPermission(PERMISSIONS.EXAMS_CREATE), examAdminController.updateExamStatus);
router.post('/exam-setup/schedules', shadowPermission(PERMISSIONS.EXAMS_CREATE), examAdminController.createSchedule);
router.delete('/exam-setup/schedules/:id', shadowPermission(PERMISSIONS.EXAMS_CREATE), examAdminController.deleteSchedule);

// Fee Collection Desk (Accountant)
// Fee work (collection, refunds, challans, fee reports) is done ONLY by the Institute Admin
// in the Admin portal. The Staff Fee Desk is closed for every staff role — enforced here,
// independent of the permission matrix, RBAC_ENFORCEMENT_ENABLED or any role override.
router.use('/fee-desk', (req, res, next) => next(new AuthorizationError('Fees are handled by the Institute Admin only. Please contact the institution office.')));
router.use('/fee-desk', requireModule('fee'));
router.get('/fee-desk/structures', shadowPermission(PERMISSIONS.FEES_VIEW), feeDeskController.getFeeStructures);
router.get('/fee-desk/assignments', shadowPermission(PERMISSIONS.FEES_VIEW), feeDeskController.getStudentAssignments);
router.get('/fee-desk/installments', shadowPermission(PERMISSIONS.FEES_VIEW), feeDeskController.getInstallments);
router.get('/fee-desk/receipts/:id', shadowPermission(PERMISSIONS.FEES_VIEW), feeDeskController.getReceipt);
router.get('/fee-desk/challans', shadowPermission(PERMISSIONS.FEES_VIEW), feeDeskController.getChallans);
router.post('/fee-desk/challans', shadowPermission(PERMISSIONS.FEES_COLLECT), feeDeskController.createChallan);
router.get('/fee-desk/pending', shadowPermission(PERMISSIONS.FEES_VIEW), feeDeskController.getPendingFees);
router.get('/fee-desk/dashboard', shadowPermission(PERMISSIONS.FEES_VIEW), feeDeskController.getFeeDashboard);
router.get('/fee-desk/daybook', shadowPermission(PERMISSIONS.FEES_VIEW), feeDeskController.getDayBook);
router.post('/fee-desk/collect', shadowPermission(PERMISSIONS.FEES_COLLECT), feeDeskController.collectOfflineFee);
router.get('/fee-desk/refunds', shadowPermission(PERMISSIONS.FEES_VIEW), feeDeskController.getRefunds);
router.post('/fee-desk/refunds', shadowPermission(PERMISSIONS.FEES_REFUND), feeDeskController.createRefund);
router.patch('/fee-desk/refunds/:id', shadowPermission(PERMISSIONS.FEES_REFUND), feeDeskController.processRefund);

// Expense Logging (Accountant)
router.use('/expenses', requireModule('expense_management'));
router.get('/expenses', shadowPermission(PERMISSIONS.EXPENSES_VIEW), expenseController.getExpenses);
router.get('/expenses/summary', shadowPermission(PERMISSIONS.EXPENSES_VIEW), expenseController.getExpenseSummary);
router.post('/expenses', shadowPermission(PERMISSIONS.EXPENSES_CREATE), expenseController.createExpense);
router.delete('/expenses/:id', shadowPermission(PERMISSIONS.EXPENSES_CREATE), expenseController.deleteExpense);

// Transport Desk (Transport Manager)
router.use('/transport', requireModule('transport'));
// Driver area (staff app): start / stop a trip and share the bus's position — only for the bus's own driver
const busDriver = require('../../../shared/transport/liveTrackingController').driver;
router.get('/driver/today', requireModule('transport'), busDriver.today);
router.post('/driver/trips', requireModule('transport'), busDriver.start);
router.post('/driver/trips/:id/locations', requireModule('transport'), busDriver.locations);
router.post('/driver/trips/:id/end', requireModule('transport'), busDriver.end);
router.get('/transport/vehicles', shadowPermission(PERMISSIONS.TRANSPORT_MANAGE), transportController.getVehicles);
router.post('/transport/vehicles', shadowPermission(PERMISSIONS.TRANSPORT_MANAGE), transportController.createVehicle);
router.get('/transport/routes', shadowPermission(PERMISSIONS.TRANSPORT_MANAGE), transportController.getRoutes);
router.post('/transport/routes', shadowPermission(PERMISSIONS.TRANSPORT_MANAGE), transportController.createRoute);
router.get('/transport/mappings', shadowPermission(PERMISSIONS.TRANSPORT_MANAGE), transportController.getMappings);
router.post('/transport/mappings', shadowPermission(PERMISSIONS.TRANSPORT_MANAGE), transportController.assignStudentToRoute);
router.get('/transport/trips', shadowPermission(PERMISSIONS.TRANSPORT_MANAGE), transportController.getTrips);
router.post('/transport/trips/complete', shadowPermission(PERMISSIONS.TRANSPORT_MANAGE), transportController.markTripComplete);

// Hostel Desk (Hostel Warden)
router.use('/hostel', requireModule('hostel'));
router.get('/hostel/hostels', shadowPermission(PERMISSIONS.HOSTEL_MANAGE), hostelController.getHostels);
router.post('/hostel/hostels', shadowPermission(PERMISSIONS.HOSTEL_MANAGE), hostelController.createHostel);
router.get('/hostel/students', shadowPermission(PERMISSIONS.HOSTEL_MANAGE), hostelController.searchStudents);
router.get('/hostel/beds', shadowPermission(PERMISSIONS.HOSTEL_MANAGE), hostelController.getBeds);
router.post('/hostel/beds', shadowPermission(PERMISSIONS.HOSTEL_MANAGE), hostelController.createBed);
router.post('/hostel/beds/allocate', shadowPermission(PERMISSIONS.HOSTEL_MANAGE), hostelController.allocateBed);
router.patch('/hostel/beds/:id/vacate', shadowPermission(PERMISSIONS.HOSTEL_MANAGE), hostelController.vacateBed);
router.get('/hostel/attendance', shadowPermission(PERMISSIONS.HOSTEL_MANAGE), hostelController.getAttendance);
router.post('/hostel/attendance', shadowPermission(PERMISSIONS.HOSTEL_MANAGE), hostelController.markAttendance);
router.get('/hostel/mess-fees', shadowPermission(PERMISSIONS.HOSTEL_MANAGE), hostelController.getMessFees);
router.get('/hostel/visitors', shadowPermission(PERMISSIONS.HOSTEL_MANAGE), hostelController.getVisitors);
router.post('/hostel/visitors/checkin', shadowPermission(PERMISSIONS.HOSTEL_MANAGE), hostelController.checkInVisitor);
router.patch('/hostel/visitors/:id/checkout', shadowPermission(PERMISSIONS.HOSTEL_MANAGE), hostelController.checkOutVisitor);

// Placement Cell (Placement Officer)
router.use('/postings', requireModule('placement'));
router.get('/postings', shadowPermission(PERMISSIONS.PLACEMENT_MANAGE), placementController.getPostings);
router.post('/postings', shadowPermission(PERMISSIONS.PLACEMENT_MANAGE), placementController.createPosting);
router.patch('/postings/:id/close', shadowPermission(PERMISSIONS.PLACEMENT_MANAGE), placementController.closePosting);
router.get('/postings/:id/applications', shadowPermission(PERMISSIONS.PLACEMENT_MANAGE), placementController.getApplications);
router.patch('/postings/applications/:id', shadowPermission(PERMISSIONS.PLACEMENT_MANAGE), placementController.updateApplicationStatus);

module.exports = router;
