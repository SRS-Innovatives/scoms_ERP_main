/**
 * Sub-module (feature) catalog — what Super Admin can switch off INSIDE a module, per
 * institution (Super Admin → Institutions → Module Access → expand a module).
 *
 * A module (shared/constants/institutionModules.js) is what the institution bought, e.g.
 * "Fee Management". A feature is one business capability inside it, e.g. "Online payment",
 * and covers that capability everywhere: Institute Admin, Staff and Student pages (`web`)
 * and the server paths behind them (`api`, filled per portal). What a module always keeps
 * — the part it can't work without — is `core` (text only, never switchable).
 *
 * Storage: Institution.disabledFeatures — only the switched-OFF keys. Missing = on, so every
 * existing institution keeps everything, and a feature added here later starts on.
 * A feature is off when its module is off OR its key is in disabledFeatures
 * (shared/features/resolveFeatures.js). Only Super Admin can change it.
 *
 * web paths are relative to the portal root (/admin, /staff, /student). A page belongs to
 * the feature whose path is the longest prefix of the page's path (same rule the mobile
 * app catalog uses for API paths), so "admissions/pre-admission/settings" can be a feature
 * while "admissions/pre-admission" stays core.
 *
 * Keys are permanent (they are stored) — rename the label, never the key.
 */

const MODULE_FEATURES = {
  setup: {
    core: 'Institute profile, academic year, departments, classes, semesters, sections, subjects',
    features: [
      { key: 'setup.electives', label: 'Elective subjects', description: 'Elective allotment — subjects only some students of a class take', web: { admin: ['setup/electives'] } },
      { key: 'setup.houses', label: 'Houses / groups', description: 'House system and house points', web: { admin: ['setup/house'] } },
      { key: 'setup.structure', label: 'Campus / faculty / program / batch', description: 'Extra academic levels for multi-campus colleges and universities', web: { admin: ['setup/campus', 'setup/faculty', 'setup/program', 'setup/batch'] } },
      { key: 'setup.affiliated', label: 'Affiliated colleges', description: 'Universities: the colleges affiliated to them', web: { admin: ['setup/affiliated-colleges'] } },
    ],
  },
  student: {
    core: 'Admission form, student directory, student profile',
    features: [
      { key: 'student.bulk_admission', label: 'Bulk Excel admission', description: 'Admit many students at once from an Excel sheet', web: { admin: ['student/bulk-admission'] } },
      { key: 'student.leave', label: 'Student leave requests', description: 'Students apply for leave; class teachers approve', web: { admin: ['student/leave'], staff: ['leave/student-approvals', 'reports/leave'], student: ['leave'] } },
      { key: 'student.id_card', label: 'Student ID cards', description: 'ID card designer and the student\'s digital QR ID card', web: { admin: ['student/id-card'], student: ['id-card'] } },
      { key: 'student.documents', label: 'Document vault', description: 'Birth certificate, TC, marksheets etc. on the student record (+ the student\'s "My Documents")', web: { admin: ['student/documents'], student: ['documents'] } },
      { key: 'student.promotion', label: 'Promotion', description: 'Promote students to the next class / semester', web: { admin: ['student/promote'] } },
      { key: 'student.exit', label: 'Withdrawal / transfer', description: 'Student exit requests and records', web: { admin: ['student/exit'] } },
      { key: 'student.early_warning', label: 'Students at risk (early warning)', description: 'Daily score from attendance, marks, homework, discipline and overdue fees; follow-up notes and messages to parents', web: { admin: ['student/at-risk'], staff: ['students/at-risk'] } },
    ],
  },
  staff: {
    core: 'Staff registration, staff directory, staff profile, teacher assignments',
    features: [
      { key: 'staff.form_builder', label: 'Staff form builder', description: 'Custom fields on the staff registration form', web: { admin: ['staff/form-builder'] } },
      { key: 'staff.qualifications', label: 'Qualifications & experience', description: 'Education and work-history records', web: { admin: ['staff/qualifications', 'staff/experience'], staff: ['profile/qualification', 'profile/experience'] } },
      { key: 'staff.salary', label: 'Salary structure', description: 'Salary components per staff member', web: { admin: ['staff/salary'] } },
      { key: 'staff.leave', label: 'Staff leave', description: 'Staff apply for leave, balances, approvals', web: { admin: ['staff/leave'], staff: ['leave/apply', 'leave/history', 'leave/balance', 'leave/status'] } },
      { key: 'staff.attendance', label: 'Staff attendance', description: 'Staff check-in register (+ the staff member\'s own attendance pages)', web: { admin: ['staff/attendance'], staff: ['self-attendance'] } },
      { key: 'staff.id_card', label: 'Staff ID cards', description: 'Staff ID card printing', web: { admin: ['staff/id-card'] } },
      { key: 'staff.service_certificate', label: 'Service certificate', description: 'Service / experience letter for staff', web: { admin: ['staff/service-cert'] } },
      { key: 'staff.documents', label: 'Staff document upload', description: 'Staff upload their own documents', web: { staff: ['profile/documents'] } },
    ],
  },
  attendance: {
    core: 'Daily attendance (taking, editing, absent list)',
    features: [
      { key: 'attendance.subject_wise', label: 'Subject / period-wise attendance', description: 'Attendance per period and subject, not just once a day', web: { admin: ['attendance/subject'], staff: ['attendance/subject'] } },
      { key: 'attendance.biometric', label: 'Biometric import', description: 'Import attendance from a biometric device export', web: { admin: ['attendance/biometric'] } },
      { key: 'attendance.absentee_sms', label: 'Absentee SMS to parents', description: 'Absentee list with SMS, and the automatic SMS when a student is marked absent', web: { admin: ['attendance/absentee'] } },
      { key: 'attendance.corrections', label: 'Lock & corrections', description: 'Attendance lock, correction requests from staff and students, approvals', web: { admin: ['attendance/corrections'], staff: ['attendance/corrections'] } },
      { key: 'attendance.reports', label: 'Attendance reports', description: 'Monthly and consolidated attendance reports', web: { admin: ['attendance/reports'], staff: ['attendance/reports', 'attendance/monthly'] } },
    ],
  },
  timetable: {
    core: 'Class timetable, a teacher\'s own timetable',
    features: [
      { key: 'timetable.teacher', label: 'Teacher timetable (admin view)', description: 'Timetable of any teacher for the office', web: { admin: ['timetable/teacher'] } },
      { key: 'timetable.substitutes', label: 'Substitutes & free periods', description: 'Substitute requests and free-period finder', web: { admin: ['timetable/substitutes'], staff: ['timetable/substitute', 'timetable/free'] } },
      { key: 'timetable.exam', label: 'Exam timetable', description: 'Exam timetable view', web: { admin: ['timetable/exam'] } },
    ],
  },
  examination: {
    core: 'Exam setup, exam schedule, marks entry, grades, result publishing',
    features: [
      { key: 'examination.duties', label: 'Exam duties (invigilation)', description: 'Invigilation duty allotment and the staff duty letter', web: { admin: ['examination/duties'], staff: ['print/duty-letter'] } },
      { key: 'examination.hall_tickets', label: 'Hall tickets', description: 'Hall ticket generation and release (+ the student\'s hall ticket download)', web: { admin: ['examination/hall-ticket'], student: ['exams/:id/hall-ticket'] } },
      { key: 'examination.class_marks_upload', label: 'Class marks upload (Excel)', description: 'All subjects of a class in one Excel sheet', web: { admin: ['examination/class-marks-upload'] } },
      { key: 'examination.question_bank', label: 'Question bank & paper generator', description: 'Staff question bank, import, question paper generator', web: { staff: ['exams/bank', 'exams/create-q', 'exams/import-q', 'exams/generator', 'exams/preview'] } },
      { key: 'examination.internal_assessment', label: 'Internal assessment', description: 'Internal / continuous assessment marks', web: { staff: ['exams/internal'] } },
      { key: 'examination.marksheet', label: 'Marksheets & progress reports', description: 'Marksheet template and progress report cards', web: { admin: ['examination/marksheet', 'examination/progress-report'], staff: ['print/progress'] } },
      { key: 'examination.analysis', label: 'Rank list & performance analysis', description: 'Rank list, result analysis, weak / top students, attendance vs marks', web: { admin: ['examination/rank-list'], staff: ['exams/analysis', 'performance/progress', 'performance/subject', 'performance/weak', 'performance/top', 'performance/marks-vs-attendance'] } },
      { key: 'examination.practice_tests', label: 'Student practice tests', description: 'Question bank and practice tests for students', web: { student: ['question-bank', 'practice-tests'] } },
    ],
  },
  fee: {
    core: 'Fee heads, fee structures, collecting fees at the counter, receipts, pending fees',
    features: [
      { key: 'fee.online_payment', label: 'Online payment', description: 'Students / parents pay online (payment gateway)', web: { admin: ['settings/gateway'], student: ['fees/pay'] } },
      { key: 'fee.policy', label: 'Fee policy rules', description: 'Fee holds, oldest-fee-first, previous-year dues, part payments', web: { admin: ['fee/policy', 'fee/previous-dues'] } },
      { key: 'fee.installments', label: 'Installments', description: 'Fees split into installments with their own due dates', web: { admin: ['fee/installments'] } },
      { key: 'fee.scholarship', label: 'Scholarship / concession', description: 'Scholarships and concessions (+ class-teacher approval, student scholarship page)', web: { admin: ['fee/scholarship'], staff: ['scholarship-approvals'], student: ['scholarships'] } },
      { key: 'fee.late_fee', label: 'Late fees', description: 'Automatic late fee after the due date', web: { admin: ['fee/late-fees'] } },
      { key: 'fee.refunds', label: 'Refunds', description: 'Fee refunds', web: { admin: ['fee/refund'] } },
      { key: 'fee.challan', label: 'Bank challan', description: 'Bank challan generation', web: { admin: ['fee/challan'] } },
      { key: 'fee.cash_book', label: 'Cash book & day book', description: 'Cash book and day book ledgers', web: { admin: ['fee/cash-book', 'fee/day-book'] } },
      { key: 'fee.reminders', label: 'Fee SMS reminders', description: 'Automatic fee due / overdue SMS reminders', web: {} },
      { key: 'fee.form_builder', label: 'Fee form builder', description: 'Custom fields on fee forms', web: { admin: ['fee/form-builder'] } },
      { key: 'fee.legacy', label: 'Legacy fee screens', description: 'Older fee category / assignment / collection screens', web: { admin: ['fee/category', 'fee/structure', 'fee/assignment', 'fee/bulk-assignment', 'fee/collect'] } },
    ],
  },
  communication: {
    core: 'Announcements',
    features: [
      { key: 'communication.circulars', label: 'Official circulars', description: 'Formal circulars with read tracking', web: { admin: ['communication/circulars'], staff: ['communication/circulars'], student: ['circulars'] } },
      { key: 'communication.sms', label: 'SMS centre', description: 'SMS broadcast (DLT) and SMS settings', web: { admin: ['communication/sms-center', 'settings/sms'], staff: ['communication/sms', 'communication/parent-messages', 'communication/history'] } },
      { key: 'communication.email', label: 'Email broadcast', description: 'Email broadcast and SMTP settings', web: { admin: ['communication/email-center', 'settings/email'], staff: ['communication/email'] } },
      { key: 'communication.whatsapp', label: 'WhatsApp broadcast', description: 'WhatsApp broadcast', web: { admin: ['communication/whatsapp'] } },
      { key: 'communication.scheduled', label: 'Scheduled notifications', description: 'Notifications sent at a set time', web: { admin: ['communication/scheduled'] } },
      { key: 'communication.templates', label: 'Message templates', description: 'Reusable message templates', web: { admin: ['communication/templates'] } },
      { key: 'communication.notice_board', label: 'Class notice board', description: 'Class-wise notices by teachers', web: { staff: ['communication/notices'] } },
    ],
  },
  library: {
    core: 'Book catalogue, issue and return',
    features: [
      { key: 'library.fines', label: 'Library fines', description: 'Overdue fines and fine collection', web: { admin: ['library/fines'], staff: ['library/fine'] } },
      { key: 'library.card', label: 'Library card', description: 'Student library card', web: { admin: ['library/card'] } },
      { key: 'library.student_view', label: 'Student digital library', description: 'Students see the catalogue and their issued books', web: { student: ['library'] } },
      { key: 'library.reports', label: 'Library reports', description: 'Library reports', web: { admin: ['library/reports'] } },
      { key: 'library.form_builder', label: 'Library form builder', description: 'Custom fields on library forms', web: { admin: ['library/form-builder'] } },
    ],
  },
  transport: {
    core: 'Routes, vehicles, student route mapping',
    features: [
      { key: 'transport.live_tracking', label: 'Live bus tracking', description: 'Live map of buses from the driver\'s phone, stops, arrival alerts for families', web: { admin: ['transport/live'] } },
      { key: 'transport.drivers', label: 'Drivers', description: 'Driver records', web: { admin: ['transport/drivers'] } },
      { key: 'transport.fee', label: 'Transport fee', description: 'Transport fee setup', web: { admin: ['transport/fee'] } },
      { key: 'transport.vehicle_attendance', label: 'Vehicle attendance', description: 'Boarding attendance on the bus', web: { admin: ['transport/attendance'] } },
      { key: 'transport.form_builder', label: 'Transport form builder', description: 'Custom fields on transport forms', web: { admin: ['transport/form-builder'] } },
    ],
  },
  hostel: {
    core: 'Hostel setup, room and bed allocation',
    features: [
      { key: 'hostel.attendance', label: 'Hostel attendance', description: 'Night roll call', web: { admin: ['hostel/attendance'] } },
      { key: 'hostel.mess_fee', label: 'Mess fee', description: 'Mess fee management', web: { admin: ['hostel/mess-fee'] } },
      { key: 'hostel.visitors', label: 'Hostel visitor register', description: 'Visitors to hostel students', web: { admin: ['hostel/visitors'] } },
      { key: 'hostel.form_builder', label: 'Hostel form builder', description: 'Custom fields on hostel forms', web: { admin: ['hostel/form-builder'] } },
    ],
  },
  inventory: {
    core: 'Asset register',
    features: [
      { key: 'inventory.lab', label: 'Lab & computer inventory', description: 'Lab equipment, computer lab, lab usage register', web: { admin: ['inventory/lab-equipment', 'inventory/computer-lab'], staff: ['lab/inventory', 'lab/usage'] } },
      { key: 'inventory.equipment_issue', label: 'Equipment issue / return', description: 'Staff issue and return lab equipment', web: { staff: ['lab/issue', 'lab/return'] } },
      { key: 'inventory.purchase', label: 'Purchase orders & vendors', description: 'Purchase orders and vendor directory', web: { admin: ['inventory/purchase', 'inventory/vendors'] } },
      { key: 'inventory.stock', label: 'Stock in / out', description: 'Consumable stock movements', web: { admin: ['inventory/stock'] } },
      { key: 'inventory.maintenance', label: 'Maintenance', description: 'Asset and lab maintenance register', web: { admin: ['inventory/maintenance'], staff: ['lab/maintenance'] } },
    ],
  },
  certificates: {
    core: 'Transfer certificate (TC), bonafide certificate',
    features: [
      { key: 'certificates.formats', label: 'Custom certificate formats', description: 'Design your own certificate layouts', web: { admin: ['certificates/format'] } },
      { key: 'certificates.completion', label: 'Course completion certificate', description: 'Course completion certificate', web: { admin: ['certificates/completion'] } },
      { key: 'certificates.conduct', label: 'Conduct certificate', description: 'Conduct certificate', web: { admin: ['certificates/conduct'] } },
      { key: 'certificates.fee_paid', label: 'Fee paid certificate', description: 'Fee paid certificate', web: { admin: ['certificates/feepaid'] } },
      { key: 'certificates.experience', label: 'Experience certificate', description: 'Experience certificate for staff', web: { admin: ['certificates/experience'] } },
      { key: 'certificates.requests', label: 'Online certificate requests', description: 'Students request certificates online', web: { admin: ['certificates/requests'], student: ['certificates'] } },
    ],
  },
  homework: {
    core: 'Creating and listing homework / assignments',
    features: [
      { key: 'homework.submissions', label: 'Online submission', description: 'Students submit homework online', web: { staff: ['assignments/submissions'] } },
      { key: 'homework.evaluation', label: 'Evaluation & grading', description: 'Teachers evaluate and grade submissions', web: { staff: ['assignments/evaluate', 'print/evaluation'] } },
      { key: 'homework.analytics', label: 'Homework analytics', description: 'Submission and score analytics', web: { staff: ['assignments/analytics'] } },
    ],
  },
  pre_admission: {
    core: 'Application list and review, converting to admission',
    features: [
      { key: 'pre_admission.website_api', label: 'Website form integration', description: 'Your website\'s admission form submits straight in (API key)', web: { admin: ['admissions/pre-admission/settings'] } },
      { key: 'pre_admission.pipeline', label: 'Admission pipeline', description: 'Enquiry-to-admission board, follow-ups, tests / interviews, seats, stage messages and the admission funnel', web: { admin: ['admissions/pipeline'] } },
      { key: 'pre_admission.application_fee', label: 'Application fee', description: 'Collect an application fee online', web: {} },
      { key: 'pre_admission.form_builder', label: 'Admission form builder', description: 'Custom fields on the admission form', web: { admin: ['admissions/form-builder'] } },
    ],
  },
  reports: {
    core: 'The reports menu',
    features: [
      { key: 'reports.builder', label: 'Report builder', description: 'Build your own reports', web: { admin: ['reports/center', 'reports/builder'] } },
      { key: 'reports.attention', label: 'Needs attention', description: 'Students with low attendance, overdue fees or low marks, and the weekly summary', web: { admin: ['reports/needs-attention'] } },
      { key: 'reports.admission', label: 'Admission reports', description: 'Admission report', web: { admin: ['reports/admission'] } },
      { key: 'reports.attendance', label: 'Attendance reports', description: 'Attendance, date-wise and consolidated reports', web: { admin: ['reports/attendance', 'reports/attendance-datewise', 'reports/attendance-consolidated'] } },
      { key: 'reports.fee', label: 'Fee reports', description: 'Collection and outstanding fee reports', web: { admin: ['reports/fee-collection', 'reports/outstanding'] } },
      { key: 'reports.exam', label: 'Exam reports', description: 'Result and consolidated marks reports', web: { admin: ['reports/exam-results', 'reports/marks-consolidated'] } },
      { key: 'reports.staff', label: 'Staff reports', description: 'Staff report', web: { admin: ['reports/staff'] } },
      { key: 'reports.transport', label: 'Transport reports', description: 'Transport report', web: { admin: ['reports/transport'] } },
      { key: 'reports.library', label: 'Library reports', description: 'Library report', web: { admin: ['reports/library'] } },
    ],
  },
  events_clubs: {
    core: 'The events & clubs menu',
    features: [
      { key: 'events_clubs.events', label: 'Events', description: 'Campus events, duties and event attendance', web: { admin: ['communication/events'], staff: ['events/duties', 'events/attendance'], student: ['events'] } },
      { key: 'events_clubs.clubs', label: 'Clubs & societies', description: 'Clubs and memberships', web: { admin: ['communication/clubs'], staff: ['events/clubs'], student: ['clubs'] } },
      { key: 'events_clubs.competitions', label: 'Competitions', description: 'Competition management', web: { staff: ['events/competitions'] } },
      { key: 'events_clubs.certificates', label: 'Event certificates', description: 'Participation / prize certificates', web: { staff: ['events/certificates'] } },
    ],
  },
  grievance_feedback: {
    core: 'The grievance & feedback menu',
    features: [
      { key: 'grievance_feedback.grievances', label: 'Grievances', description: 'Student grievance redressal', web: { admin: ['communication/grievances'], student: ['grievances'] } },
      { key: 'grievance_feedback.feedback', label: 'Faculty feedback', description: 'Anonymous course / faculty feedback', web: { admin: ['reports/feedback'], student: ['feedback'] } },
    ],
  },
  career_portfolio: {
    core: 'The career portfolio menu',
    features: [
      { key: 'career_portfolio.resume', label: 'Resume builder', description: 'Students build a resume', web: { student: ['resume'] } },
      { key: 'career_portfolio.achievements', label: 'Achievements portfolio', description: 'Students record achievements and certificates', web: { student: ['achievements'] } },
    ],
  },
  placement: {
    core: 'Job postings',
    features: [
      { key: 'placement.internships', label: 'Internships', description: 'Internship postings for students', web: { student: ['internships'] } },
      { key: 'placement.placements', label: 'Placement drives & applications', description: 'Placement postings and student applications', web: { student: ['placements', 'applications'] } },
    ],
  },
  ai_tutor: {
    core: 'The AI tutor menu',
    features: [
      { key: 'ai_tutor.assistant', label: 'AI study assistant', description: 'Ask questions about the textbooks', web: { student: ['ai'] } },
      { key: 'ai_tutor.study_plan', label: 'AI study plan', description: 'AI-generated study plan', web: { student: ['ai/study-plan'] } },
    ],
  },
};

/**
 * Server paths per portal that belong ONLY to one feature — refused with 403 FEATURE_DISABLED
 * when the feature is off (shared/features/featureGuard.js). Relative to the portal's API
 * root (/api/v1/admin, /staff, /student). ":x" matches any one segment; a pattern also covers
 * everything below it; the most specific pattern wins.
 *
 * An endpoint another screen still needs (a dropdown lookup, a core page) is deliberately NOT
 * listed — e.g. /setup/faculties feeds Department Setup, /templates feeds the SMS / email /
 * WhatsApp compose windows — those features are hidden at page level only.
 */
const API_PATHS = {
  admin: {
    'setup.electives': ['/electives'],
    'setup.houses': ['/setup/houses'],
    'setup.affiliated': ['/affiliated-colleges'],
    'student.bulk_admission': ['/students/bulk-admission'],
    'student.leave': ['/student-leave'],
    'student.documents': ['/students/:id/documents', '/students/documents'],
    'student.promotion': ['/students/promote'],
    'student.exit': ['/students/exits'],
    'student.early_warning': ['/students/early-warning'],
    'staff.qualifications': ['/staff/:id/qualifications', '/staff/:id/experience'],
    'staff.salary': ['/staff/:id/salary', '/staff/salaries'],
    'staff.leave': ['/staff/leave'],
    'staff.attendance': ['/staff/attendance'],
    'attendance.biometric': ['/attendance/biometric-import'],
    'attendance.absentee_sms': ['/attendance/absentees'],
    'attendance.corrections': ['/attendance/corrections'],
    'attendance.reports': ['/attendance/reports'],
    'timetable.teacher': ['/timetable/teacher'],
    'timetable.substitutes': ['/timetable/substitutes'],
    'examination.duties': ['/exams/:id/duties', '/exam-duties'],
    'examination.hall_tickets': ['/exams/:id/hall-tickets'],
    'examination.class_marks_upload': ['/exams/:id/class-marks'],
    'examination.marksheet': ['/students/:id/marksheet', '/students/:id/progress-report', '/exams/:id/marksheets.pdf'],
    'examination.analysis': ['/exams/:id/rank-list', '/exams/:id/subject-analysis'],
    'fee.policy': ['/fees/policy', '/fees/holds', '/fees/hold-exemptions', '/fees/dues-exceptions', '/fees/carry-forward', '/fees/previous-dues', '/fees/templates'],
    'fee.installments': ['/fees/installments'],
    'fee.scholarship': ['/fees/scholarships', '/fees/concessions', '/fees/concession-schemes'],
    'fee.late_fee': ['/fees/late-fees'],
    'fee.refunds': ['/fees/refunds'],
    'fee.challan': ['/fees/challans'],
    'fee.cash_book': ['/fees/daybook'],
    'fee.reminders': ['/fees/reminders'],
    'fee.legacy': ['/fees/categories', '/fees/collect'],
    'communication.circulars': ['/circulars'],
    'communication.sms': ['/broadcast/sms'],
    'communication.email': ['/broadcast/email'],
    'communication.whatsapp': ['/broadcast/whatsapp'],
    'communication.scheduled': ['/notifications/scheduled'],
    'library.fines': ['/library/fines'],
    'library.reports': ['/library/reports'],
    'transport.vehicle_attendance': ['/transport/trips'],
    'transport.live_tracking': ['/transport/live', '/transport/tracking-settings', '/transport/routes/:id/stops', '/transport/students/:id/stop', '/transport/vehicles/:id/driver', '/transport/bus-trips'],
    'hostel.attendance': ['/hostel/attendance'],
    'hostel.mess_fee': ['/hostel/mess-fees'],
    'hostel.visitors': ['/hostel/visitors'],
    'inventory.lab': ['/inventory/computer-labs'],
    'inventory.purchase': ['/inventory/purchase-orders', '/inventory/vendors'],
    'inventory.stock': ['/inventory/stock-items', '/inventory/stock-transactions'],
    'inventory.maintenance': ['/inventory/maintenance'],
    'certificates.formats': ['/certificate-templates/:code/format'],
    'certificates.requests': ['/certificate-requests'],
    'reports.builder': ['/reports/dynamic'],
    'reports.attention': ['/reports/needs-attention'],
    'reports.admission': ['/reports/ADMISSION_REPORT', '/reports/STUDENT_LIST'],
    'reports.attendance': ['/reports/ATTENDANCE_DETAILED', '/reports/ATTENDANCE_SUMMARY'],
    'reports.fee': ['/reports/FEE_COLLECTION', '/reports/FEE_OUTSTANDING'],
    'reports.exam': ['/reports/EXAM_RESULT', '/reports/RANK_LIST', '/reports/STUDENT_MARKSHEET', '/reports/STUDENT_PERFORMANCE'],
    'reports.staff': ['/reports/STAFF_LIST'],
    'events_clubs.events': ['/events'],
    'events_clubs.clubs': ['/clubs'],
    'grievance_feedback.grievances': ['/grievances'],
    'grievance_feedback.feedback': ['/feedback'],
    'pre_admission.pipeline': ['/admissions'],
    'pre_admission.website_api': ['/pre-admission/settings'],
  },
  staff: {
    'student.leave': ['/student-leave'],
    'student.early_warning': ['/early-warning'],
    'staff.qualifications': ['/profile/qualifications', '/profile/experience'],
    'staff.leave': ['/leave'],
    'staff.attendance': ['/attendance/self'],
    'staff.documents': ['/profile/documents'],
    'attendance.corrections': ['/attendance-corrections', '/attendance/:id/corrections'],
    'timetable.substitutes': ['/timetable/substitutes'],
    'examination.duties': ['/exam-duties'],
    'examination.question_bank': ['/questions'],
    'examination.analysis': ['/exams/student-performance', '/exams/subject-performance'],
    'fee.scholarship': ['/scholarship-approvals'],
    'fee.installments': ['/fee-desk/installments'],
    'fee.refunds': ['/fee-desk/refunds'],
    'fee.challan': ['/fee-desk/challans'],
    'fee.cash_book': ['/fee-desk/daybook'],
    'communication.circulars': ['/circulars'],
    'communication.sms': ['/sms'],
    'library.fines': ['/library/fines'],
    'inventory.equipment_issue': ['/lab/issue', '/lab/issues'],
    'events_clubs.events': ['/events'],
    'events_clubs.clubs': ['/clubs'],
    'homework.submissions': ['/assignments/:id/submissions'],
    'homework.evaluation': ['/assignments/submissions/:id/evaluate'],
    'hostel.attendance': ['/hostel/attendance'],
    'hostel.mess_fee': ['/hostel/mess-fees'],
    'hostel.visitors': ['/hostel/visitors'],
    'transport.vehicle_attendance': ['/transport/trips'],
    'transport.live_tracking': ['/driver'],
  },
  // Student / parent portal (and the student mobile app, which reuses this router). Left out on
  // purpose: /exams/:id/marksheet (the Results page's main data), /postings (shared by
  // internships and placements), /ai (shared by the assistant and the study plan).
  student: {
    'transport.live_tracking': ['/transport/live'],
    'student.leave': ['/leave'],
    'student.id_card': ['/profile/id-card'],
    'student.documents': ['/documents'],
    'attendance.corrections': ['/attendance/corrections'],
    'examination.hall_tickets': ['/exams/:id/hall-ticket'],
    'examination.practice_tests': ['/question-bank'],
    'fee.online_payment': ['/fees/pay'],
    'fee.scholarship': ['/fees/concessions', '/fees/concession-schemes'],
    'communication.circulars': ['/circulars'],
    'library.student_view': ['/library'],
    'events_clubs.events': ['/events'],
    'events_clubs.clubs': ['/clubs'],
    'grievance_feedback.grievances': ['/grievances'],
    'grievance_feedback.feedback': ['/feedback'],
    'certificates.requests': ['/certificate-requests', '/certificate-types'],
    'career_portfolio.resume': ['/resume'],
    'career_portfolio.achievements': ['/achievements'],
    'homework.submissions': ['/assignments/submit'],
  },
};

const FEATURE_CATALOG = Object.entries(MODULE_FEATURES).flatMap(([moduleKey, m]) =>
  m.features.map((f) => ({
    module: moduleKey,
    web: {},
    ...f,
    api: Object.fromEntries(Object.entries(API_PATHS).filter(([, map]) => map[f.key]).map(([portal, map]) => [portal, map[f.key]])),
  })));
// a typo in API_PATHS must fail loudly, not silently protect nothing
Object.values(API_PATHS).forEach((map) => Object.keys(map).forEach((k) => {
  if (!MODULE_FEATURES[k.split('.')[0]]?.features.some((f) => f.key === k)) throw new Error(`featureCatalog: API_PATHS has unknown feature "${k}"`);
}));
const FEATURE_KEYS = FEATURE_CATALOG.map((f) => f.key);
const FEATURES_BY_KEY = Object.fromEntries(FEATURE_CATALOG.map((f) => [f.key, f]));

/** For the Super Admin screen: per module, its core text and its features. */
const featureCatalogByModule = () => Object.fromEntries(
  Object.entries(MODULE_FEATURES).map(([moduleKey, m]) => [moduleKey, {
    core: m.core,
    features: m.features.map(({ key, label, description }) => ({ key, label, description })),
  }]),
);

/** Only real catalog keys, de-duplicated — what may be stored. */
const sanitizeFeatureKeys = (keys) => [...new Set((Array.isArray(keys) ? keys : []).filter((k) => FEATURES_BY_KEY[k]))];

module.exports = { MODULE_FEATURES, FEATURE_CATALOG, FEATURE_KEYS, FEATURES_BY_KEY, featureCatalogByModule, sanitizeFeatureKeys };
