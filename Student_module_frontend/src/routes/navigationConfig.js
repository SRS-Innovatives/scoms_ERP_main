import {
  LayoutDashboard,
  GraduationCap,
  FileCheck,
  CreditCard,
  Building,
  Wrench,
  Briefcase,
  Bot,
  Folder,
  MessageSquare,
  Calendar as CalendarIcon,
  User,
  Settings,
  HelpCircle,
  Video
} from 'lucide-react';

export const navigationConfig = [
  {
    key: 'dashboard',
    title: 'Dashboard',
    icon: LayoutDashboard,
    path: '/student/dashboard'
  },
  {
    key: 'academics',
    title: 'My Academics',
    icon: GraduationCap,
    children: [
      { key: 'subjects', title: 'My Subjects', path: '/student/subjects' },
      { key: 'attendance', title: 'Attendance', path: '/student/attendance', module: 'attendance' },
      // Apply for leave → goes to the class teacher (Staff portal) and the Institute Admin
      { key: 'leave', title: 'Leave Requests', path: '/student/leave' },
      { key: 'timetable', title: 'Timetable', path: '/student/timetable', module: 'timetable' },
      { key: 'assignments', title: 'Assignments', path: '/student/assignments', module: 'homework' },
      { key: 'materials', title: 'Study Materials', path: '/student/materials' },
      { key: 'question-bank', title: 'Question Bank', path: '/student/question-bank' },
      { key: 'practice-tests', title: 'Practice Tests', path: '/student/practice-tests' }
    ]
  },
  {
    key: 'examinations',
    title: 'Examinations',
    icon: FileCheck,
    children: [
      { key: 'exam-schedule', title: 'Exam Schedule', path: '/student/exams', module: 'examination' },
      { key: 'results', title: 'Results & Performance', path: '/student/results', module: 'examination' }
    ]
  },
  {
    key: 'fees',
    title: 'Fees & Scholarships',
    icon: CreditCard,
    module: 'fee',
    children: [
      // liveBadge: real fee state from /fees/badge (StudentSidebar.jsx) — Overdue / Due, hidden when all paid
      { key: 'fee-overview', title: 'Fee Overview', path: '/student/fees', liveBadge: 'fees' },
      { key: 'pay-fees', title: 'Pay Fees Online', path: '/student/fees/pay' },
      { key: 'receipts', title: 'Fee Receipts', path: '/student/fees/receipts' },
      { key: 'scholarships', title: 'Scholarships', path: '/student/scholarships' }
    ]
  },
  {
    key: 'campus',
    title: 'Campus Life',
    icon: Building,
    children: [
      { key: 'announcements', title: 'Announcements', path: '/student/announcements', module: 'communication' },
      { key: 'circulars', title: 'Official Circulars', path: '/student/circulars', module: 'communication' },
      { key: 'events', title: 'Campus Events', path: '/student/events', module: 'events_clubs' },
      { key: 'clubs', title: 'Clubs & Societies', path: '/student/clubs', module: 'events_clubs' },
      { key: 'library', title: 'Digital Library', path: '/student/library', module: 'library' },
      { key: 'transport', title: 'Transport', path: '/student/transport', module: 'transport' },
      { key: 'hostel', title: 'Hostel & Mess', path: '/student/hostel', module: 'hostel' },
      { key: 'gallery', title: 'Photo Gallery', path: '/student/gallery', module: 'gallery' }
    ]
  },
  {
    key: 'services',
    title: 'Campus Services',
    icon: Wrench,
    children: [
      { key: 'certificates', title: 'Certificates & Documents', path: '/student/certificates', module: 'certificates' },
      // documents the school keeps on my record (TC, marksheets, ID proof…) — read-only
      { key: 'my-documents', title: 'My Documents', path: '/student/documents' },
      { key: 'grievances', title: 'Grievances & Complaints', path: '/student/grievances', module: 'grievance_feedback' },
      { key: 'appointments', title: 'Counselling Appointments', path: '/student/appointments', module: 'counselling' },
      { key: 'feedback', title: 'Faculty Feedback', path: '/student/feedback', module: 'grievance_feedback', titleTemplate: (academic) => `${academic.label('teacher')} Feedback` }
    ]
  },
  {
    key: 'career',
    title: 'Career & Placement',
    icon: Briefcase,
    children: [
      { key: 'resume', title: 'Resume Builder', path: '/student/resume', module: 'career_portfolio' },
      { key: 'internships', title: 'Internships', path: '/student/internships', module: 'placement' },
      { key: 'placements', title: 'Placements', path: '/student/placements', module: 'placement' },
      { key: 'my-applications', title: 'My Applications', path: '/student/applications', module: 'placement' },
      { key: 'achievements', title: 'Achievements Portfolio', path: '/student/achievements', module: 'career_portfolio' }
    ]
  },
  {
    key: 'ai',
    title: 'AI Study Tools',
    icon: Bot,
    badge: 'AI Powered',
    children: [
      { key: 'ai-assistant', title: 'AI Study Assistant', path: '/student/ai', module: 'ai_tutor' },
      { key: 'ai-plan', title: 'AI Study Plan', path: '/student/ai/study-plan' }
    ]
  },
  {
    key: 'documents',
    title: 'Documents & ID',
    icon: Folder,
    children: [
      { key: 'digital-id', title: 'Digital QR ID Card', path: '/student/id-card' },
      { key: 'my-degree', title: 'My Degree', path: '/student/degree', module: 'convocation' }
    ]
  },
  {
    key: 'communication',
    title: 'Messages',
    icon: MessageSquare,
    path: '/student/messages',
    module: 'messaging'
  },
  {
    // video parent-teacher meetings — parents only (a student login has none)
    key: 'meetings',
    title: 'Online Meetings',
    icon: Video,
    path: '/student/meetings',
    module: 'online_meetings',
    parentOnly: true
  },
  {
    key: 'calendar',
    title: 'Academic Calendar',
    icon: CalendarIcon,
    path: '/student/calendar',
    // the backend route requires this module — without the gate, institutions that
    // haven't enabled it showed the menu item and an error page
    module: 'academic_calendar'
  },
  {
    key: 'profile',
    title: 'My Profile',
    icon: User,
    path: '/student/profile'
  },
  {
    key: 'settings',
    title: 'Settings',
    icon: Settings,
    path: '/student/settings'
  },
  {
    key: 'help',
    title: 'Help & Support',
    icon: HelpCircle,
    path: '/student/help'
  }
];
