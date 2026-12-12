import {
  Video,
  LayoutDashboard,
  UserCheck,
  Users,
  CheckSquare,
  FileText,
  FolderDown,
  GraduationCap,
  TrendingUp,
  Calendar,
  MessageSquare,
  Clock,
  Award,
  BookOpen,
  FlaskConical,
  BarChart3,
  Printer,
  ShieldCheck,
  Images,
  Wallet,
  Receipt,
  Bus,
  Building2,
  Briefcase,
  GitBranch
} from 'lucide-react';

export const navigationConfig = [
  {
    key: 'dashboard',
    title: 'Dashboard',
    icon: LayoutDashboard,
    path: '/staff/dashboard'
  },
  {
    // key = the module: shown only where the school has the Workflow Engine on
    key: 'workflow_engine',
    title: 'My Approvals',
    icon: GitBranch,
    path: '/staff/approvals'
  },
  {
    key: 'profile',
    title: 'My Profile',
    icon: UserCheck,
    children: [
      { key: 'profile-main', title: 'View Profile', path: '/staff/profile' },
      { key: 'profile-edit', title: 'Edit Profile', path: '/staff/profile/edit' },
      { key: 'profile-qual', title: 'Qualifications', path: '/staff/profile/qualification' },
      { key: 'profile-exp', title: 'Experience Details', path: '/staff/profile/experience' },
      { key: 'profile-docs', title: 'Documents Upload', path: '/staff/profile/documents' },
      { key: 'profile-bank', title: 'Bank Details', path: '/staff/profile/bank' },
      { key: 'profile-emerg', title: 'Emergency Contacts', path: '/staff/profile/emergency' },
      { key: 'profile-pwd', title: 'Change Password', path: '/staff/profile/password' }
    ]
  },
  {
    key: 'classes',
    title: 'My Classes',
    icon: Users,
    children: [
      { key: 'assigned-classes', title: 'Assigned Classes', path: '/staff/classes' },
      { key: 'class-details', title: 'Class Overview', path: '/staff/classes/details' },
      { key: 'student-list', title: 'Student Directory', path: '/staff/classes/students' },
      { key: 'subject-mapping', title: 'Subject Mapping', path: '/staff/classes/mapping' },
      { key: 'class-strength', title: 'Class Strength Summary', path: '/staff/classes/strength' },
      { key: 'students-at-risk', title: 'Students at Risk', path: '/staff/students/at-risk' },
      // class teacher decides students' scholarship / concession applications
      { key: 'scholarship-approvals', title: 'Scholarship Approvals', path: '/staff/scholarship-approvals', module: 'fee' }
    ]
  },
  {
    key: 'attendance',
    title: 'Attendance Module',
    icon: CheckSquare,
    // real count from /attendance/pending-summary (Sidebar.jsx); hidden when nothing is pending
    liveBadge: 'attendancePending',
    children: [
      { key: 'take-attendance', title: 'Take Attendance', path: '/staff/attendance/take' },
      { key: 'edit-attendance', title: 'Edit Attendance', path: '/staff/attendance/edit' },
      { key: 'attendance-corrections', title: 'Correction Approvals', path: '/staff/attendance/corrections' },
      { key: 'subject-attendance', title: 'Subject-wise Attendance', path: '/staff/attendance/subject' },
      { key: 'monthly-attendance', title: 'Monthly Attendance', path: '/staff/attendance/monthly' },
      { key: 'absent-students', title: 'Absent Student List', path: '/staff/attendance/absent' },
      { key: 'attendance-reports', title: 'Attendance Reports', path: '/staff/attendance/reports' }
    ]
  },
  {
    key: 'homework',
    title: 'Assignments & Homework',
    icon: FileText,
    children: [
      { key: 'create-assignment', title: 'Create Assignment', path: '/staff/assignments/create' },
      { key: 'assignment-list', title: 'Assignment List', path: '/staff/assignments/list' },
      { key: 'assignment-details', title: 'Assignment Details', path: '/staff/assignments/details' },
      { key: 'student-submissions', title: 'Student Submissions', path: '/staff/assignments/submissions' },
      { key: 'assignment-analytics', title: 'Assignment Analytics', path: '/staff/assignments/analytics' }
    ]
  },
  {
    key: 'materials',
    title: 'Study Materials',
    icon: FolderDown,
    children: [
      { key: 'upload-material', title: 'Upload Material', path: '/staff/materials/upload' },
      { key: 'material-library', title: 'Material Library', path: '/staff/materials/library' },
      { key: 'download-history', title: 'Download History', path: '/staff/materials/history' }
    ]
  },
  {
    key: 'examination',
    title: 'Examinations & Question Paper',
    icon: GraduationCap,
    children: [
      { key: 'exam-setup', title: 'Exam Setup', path: '/staff/exams/setup' },
      { key: 'exam-duties', title: 'My Exam Duties', path: '/staff/exams/duties' },
      { key: 'question-bank', title: 'Question Bank', path: '/staff/exams/bank' },
      { key: 'create-question', title: 'Create Question', path: '/staff/exams/create-q' },
      { key: 'import-questions', title: 'Import Questions', path: '/staff/exams/import-q' },
      { key: 'paper-generator', title: 'Question Paper Generator', path: '/staff/exams/generator' },
      { key: 'preview-paper', title: 'Preview Question Paper', path: '/staff/exams/preview' },
      { key: 'marks-entry', title: 'Marks Entry', path: '/staff/exams/marks-entry' },
      { key: 'publish-marks', title: 'Publish Marks', path: '/staff/exams/publish' },
      { key: 'result-analysis', title: 'Result Analysis', path: '/staff/exams/analysis' }
    ]
  },
  {
    key: 'performance',
    title: 'Student Performance',
    icon: TrendingUp,
    children: [
      { key: 'student-progress', title: 'Student Progress', path: '/staff/performance/progress' },
      { key: 'subject-perf', title: 'Subject Performance', path: '/staff/performance/subject' },
      { key: 'weak-students', title: 'Weak Students', path: '/staff/performance/weak' },
      { key: 'top-performers', title: 'Top Performers', path: '/staff/performance/top' },
      { key: 'marks-vs-attd', title: 'Attendance vs Marks', path: '/staff/performance/marks-vs-attendance' }
    ]
  },
  {
    key: 'timetable',
    title: 'My Timetable',
    icon: Calendar,
    children: [
      { key: 'daily-timetable', title: 'Daily Schedule', path: '/staff/timetable/daily' },
      { key: 'weekly-timetable', title: 'Weekly Schedule Grid', path: '/staff/timetable/weekly' },
      { key: 'substitute-classes', title: 'Substitute Classes', path: '/staff/timetable/substitute' },
      { key: 'free-periods', title: 'Free Periods', path: '/staff/timetable/free' },
      { key: 'academic-calendar', title: 'Academic Calendar', path: '/staff/academic-calendar', module: 'academic_calendar' }
    ]
  },
  {
    key: 'communication',
    title: 'Communication & Notices',
    icon: MessageSquare,
    children: [
      { key: 'send-announcement', title: 'Send Announcement', path: '/staff/communication/announcements' },
      { key: 'circulars', title: 'Official Circulars', path: '/staff/communication/circulars' },
      { key: 'parent-message', title: 'Parent Messaging', path: '/staff/communication/parent-messages' },
      { key: 'student-chat', title: 'Student Chat', path: '/staff/communication/student-chat' },
      { key: 'sms-center', title: 'SMS Broadcast Center', path: '/staff/communication/sms' },
      { key: 'message-history', title: 'Message History', path: '/staff/communication/history' }
    ]
  },
  {
    key: 'leave',
    title: 'Leave Management',
    icon: Clock,
    children: [
      { key: 'apply-leave', title: 'Apply Leave', path: '/staff/leave/apply' },
      { key: 'leave-balance', title: 'Leave Balance', path: '/staff/leave/balance' },
      { key: 'student-leave-approvals', title: 'Student Leave Approvals', path: '/staff/leave/student-approvals' }
    ]
  },
  {
    key: 'events_clubs',
    title: 'Events & Co-Curricular',
    icon: Award,
    children: [
      { key: 'event-duties', title: 'Event Duties', path: '/staff/events/duties' },
      { key: 'club-activities', title: 'Club Activities', path: '/staff/events/clubs' },
      { key: 'event-attd', title: 'Event Attendance', path: '/staff/events/attendance' },
      { key: 'certificates', title: 'Certificate Entry', path: '/staff/events/certificates' }
    ]
  },
  {
    key: 'counselling',
    title: 'Appointment Requests',
    icon: Clock,
    path: '/staff/appointments'
  },
  {
    key: 'ptm',
    title: 'Parent-Teacher Meetings',
    icon: MessageSquare,
    path: '/staff/performance/parent-notes'
  },
  {
    // video parent meetings (a whole class or one parent) — module `online_meetings`
    key: 'online_meetings',
    title: 'Online Meetings',
    icon: Video,
    path: '/staff/meetings'
  },
  {
    key: 'career_portfolio',
    title: 'Student Achievements',
    icon: Award,
    path: '/staff/performance/achievements'
  },
  {
    key: 'gallery',
    title: 'Photo Gallery',
    icon: Images,
    path: '/staff/gallery'
  },
  {
    key: 'self-attendance',
    title: 'Staff Self Attendance',
    icon: ShieldCheck,
    children: [
      { key: 'my-attendance', title: 'My Attendance Calendar', path: '/staff/self-attendance/my' },
      { key: 'late-entry', title: 'Late Entry Logs', path: '/staff/self-attendance/late' }
    ]
  },
  {
    key: 'library',
    title: 'Library Staff',
    icon: BookOpen,
    children: [
      { key: 'book-issue', title: 'Book Issue', path: '/staff/library/issue' },
      { key: 'book-return', title: 'Book Return', path: '/staff/library/return' },
      { key: 'fine-collection', title: 'Fine Collection', path: '/staff/library/fine' }
    ]
  },
  {
    key: 'inventory',
    title: 'Lab Staff & Assets',
    icon: FlaskConical,
    children: [
      { key: 'lab-inventory', title: 'Lab Inventory', path: '/staff/lab/inventory' },
      { key: 'equipment-issue', title: 'Equipment Issue', path: '/staff/lab/issue' }
    ]
  },
  {
    key: 'research',
    title: 'My Publications',
    icon: FlaskConical,
    path: '/staff/research'
  },
  {
    key: 'reports',
    title: 'Reports & Analytics',
    icon: BarChart3,
    children: [
      { key: 'rep-attd', title: 'Attendance Taken Report', path: '/staff/reports/attendance' },
      { key: 'rep-asn', title: 'Assignment Report', path: '/staff/reports/assignments' },
      { key: 'rep-marks', title: 'Marks Entry Report', path: '/staff/reports/marks' },
      { key: 'rep-workload', title: 'Workload Analysis Report', path: '/staff/reports/workload' },
      { key: 'rep-leave', title: 'Staff Leave Report', path: '/staff/reports/leave' }
    ]
  },
  {
    key: 'print',
    title: 'Printable Templates',
    icon: Printer,
    children: [
      { key: 'print-register', title: 'Attendance Register (A4)', path: '/staff/print/register' },
      { key: 'print-eval', title: 'Assignment Evaluation Sheet', path: '/staff/print/evaluation' },
      { key: 'print-marksheet', title: 'Mark Entry Sheet', path: '/staff/print/marksheet' },
      { key: 'print-progress', title: 'Student Progress Report Card', path: '/staff/print/progress' },
      { key: 'print-parent', title: 'Parent Meeting Record Sheet', path: '/staff/print/parent-record' },
      { key: 'print-duty', title: 'Duty Allotment Letter', path: '/staff/print/duty-letter' }
    ]
  },
  // (Fee Collection Desk removed — fees are handled by the Institute Admin only)
  {
    key: 'expense_management',
    title: 'Expense Log',
    icon: Receipt,
    path: '/staff/finance/expenses'
  },
  {
    key: 'transport',
    title: 'Transport Desk',
    icon: Bus,
    path: '/staff/transport/desk'
  },
  {
    key: 'hostel',
    title: 'Hostel Desk',
    icon: Building2,
    path: '/staff/hostel/desk'
  },
  {
    key: 'placement',
    title: 'Placement Cell',
    icon: Briefcase,
    path: '/staff/placement/desk'
  }
];
