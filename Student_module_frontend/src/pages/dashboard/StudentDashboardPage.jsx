import React, { useState, useEffect, useMemo } from 'react';
import KpiTile from '../../../../shared/components/dashboard/KpiTile';
import ReportCard, { ReportBody } from '../../../../shared/components/dashboard/ReportCard';
import AreaLineChart from '../../../../shared/components/dashboard/AreaLineChart';
import HBarList from '../../../../shared/components/dashboard/HBarList';
import MiniTable from '../../../../shared/components/dashboard/MiniTable';
import { PALETTE, toneForPercent } from '../../../../shared/components/dashboard/palette';
import MyHouseCard from '../../components/dashboard/MyHouseCard';
import StatusBadge from '../../components/common/StatusBadge';
import { useStudentAuth } from '../../context/StudentAuthContext';
import { useNotification } from '../../context/NotificationContext';
import { useAcademic, useInstitution } from '../../context/InstitutionContext';
import {
  Clock,
  GraduationCap,
  Calendar,
  FileText,
  CreditCard,
  BookOpen,
  Sparkles,
  ChevronRight,
  Award,
  Bell,
  Loader2
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import attendanceService from '../../services/attendanceService';
import timetableService from '../../services/timetableService';
import examService from '../../services/examService';
import feeService from '../../services/feeService';
import announcementService from '../../services/announcementService';
import assignmentService from '../../services/assignmentService';
import campusService from '../../services/campusService';

const TODAY_NAME = new Date().toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase();

// same list the server uses for "attended" (shared/attendance/attendanceRules.js)
const ATTENDED = ['PRESENT', 'LATE', 'ON_DUTY'];
const pct1 = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
const statusLabel = (st) => String(st || '').toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export const StudentDashboardPage = () => {
  const { student, isParent } = useStudentAuth();
  const { error: showError } = useNotification();
  const academic = useAcademic();
  const { isPathAllowed } = useInstitution(); // shortcuts to switched-off modules / sub-modules are left out
  const navigate = useNavigate();

  const [attendance, setAttendance] = useState(null);
  const [timetable, setTimetable] = useState([]);
  const [examSchedule, setExamSchedule] = useState([]);
  const [results, setResults] = useState([]);
  const [fees, setFees] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [libraryIssues, setLibraryIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reportTab, setReportTab] = useState(null); // 'attendance' | 'results'

  useEffect(() => {
    Promise.all([
      attendanceService.getAttendance().catch(() => ({ data: null })),
      timetableService.getTimetable().catch(() => ({ data: [] })),
      examService.getExamSchedule().catch(() => ({ data: [] })),
      examService.getResults().catch(() => ({ data: [] })),
      feeService.getFees().catch(() => ({ data: [] })),
      announcementService.getAll().catch(() => ({ data: [] })),
      assignmentService.getAssignments().catch(() => ({ data: [] })),
      campusService.getMyLibrary().catch(() => ({ data: [] })),
    ]).then(([attRes, ttRes, examRes, resultsRes, feeRes, annRes, assignRes, libRes]) => {
      setAttendance(attRes.data);
      setTimetable(ttRes.data || []);
      setExamSchedule(examRes.data || []);
      setResults(resultsRes.data || []);
      setFees(feeRes.data || []);
      setAnnouncements(annRes.data || []);
      setAssignments(assignRes.data || []);
      setLibraryIssues(libRes.data || []);
    }).catch((err) => showError(err.message || 'Failed to load dashboard', 'Load Failed'))
      .finally(() => setLoading(false));
  }, [showError]);

  const todaysClasses = useMemo(() => timetable.filter((e) => e.dayOfWeek === TODAY_NAME).sort((a, b) => a.period - b.period), [timetable]);

  const { completedCount, upcomingCount } = useMemo(() => {
    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    let completed = 0;
    todaysClasses.forEach((e) => {
      const [h, m] = e.endTime.split(':').map(Number);
      if (h * 60 + m <= nowMinutes) completed++;
    });
    return { completedCount: completed, upcomingCount: todaysClasses.length - completed };
  }, [todaysClasses]);

  const gpa = useMemo(() => {
    if (results.length === 0) return null;
    const totalObtained = results.reduce((sum, r) => sum + r.marksObtained, 0);
    const totalMax = results.reduce((sum, r) => sum + r.examSchedule.maxMarks, 0);
    if (totalMax === 0) return null;
    return ((totalObtained / totalMax) * 10).toFixed(2);
  }, [results]);

  const upcomingExamCount = useMemo(() => examSchedule.filter((e) => new Date(e.examDate) >= new Date()).length, [examSchedule]);
  const nextExam = useMemo(() => examSchedule.find((e) => new Date(e.examDate) >= new Date()) || null, [examSchedule]); // schedule is oldest first
  const pendingHomeworkCount = useMemo(() => assignments.filter((a) => !a.mySubmission).length, [assignments]);
  const issuedBookCount = useMemo(() => libraryIssues.filter((i) => !i.returnedAt).length, [libraryIssues]);
  const totalFeeDue = useMemo(() => fees.reduce((sum, a) => sum + a.dueAmount, 0), [fees]);
  const nearestFeeDueDate = useMemo(() => {
    const dates = fees.filter((a) => a.dueAmount > 0).map((a) => new Date(a.feeStructure?.dueDate));
    return dates.length > 0 ? new Date(Math.min(...dates)) : null;
  }, [fees]);

  // ---- report card data: the student's real attendance records and published results
  const attendanceTrend = useMemo(() => {
    const byMonth = new Map();
    (attendance?.records || []).forEach((r) => {
      const d = new Date(r.date);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      const m = byMonth.get(key) || { date: new Date(d.getFullYear(), d.getMonth(), 1), present: 0, total: 0 };
      m.total += 1;
      if (ATTENDED.includes(r.status)) m.present += 1;
      byMonth.set(key, m);
    });
    return [...byMonth.values()].sort((a, b) => a.date - b.date).slice(-6).map((m) => ({
      label: m.date.toLocaleDateString(undefined, { month: 'short' }),
      value: pct1(m.present, m.total),
      hint: `${m.present} of ${m.total} classes attended`,
    }));
  }, [attendance]);

  const subjectAttendance = useMemo(() => (attendance?.subjectBreakdown || [])
    .filter((x) => x.total > 0)
    .map((x) => ({ label: x.subject, value: x.percentage, display: `${x.percentage}%`, color: toneForPercent(x.percentage) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6), [attendance]);

  const recentAttendance = useMemo(() => (attendance?.records || []).slice(0, 4).map((r) => ({
    id: r.id,
    date: new Date(r.date).toLocaleDateString(undefined, { day: '2-digit', month: 'short' }),
    subject: r.subject,
    status: statusLabel(r.status),
  })), [attendance]);

  // results arrive newest exam first; absent papers carry no marks and are left out
  const examGroups = useMemo(() => {
    const groups = new Map();
    results.forEach((r) => {
      const ex = r.examSchedule?.exam;
      if (!ex || r.isAbsent || !(r.examSchedule.maxMarks > 0)) return;
      const g = groups.get(ex.id) || { id: ex.id, name: ex.name, obtained: 0, max: 0, rows: [] };
      g.obtained += r.marksObtained;
      g.max += r.examSchedule.maxMarks;
      g.rows.push(r);
      groups.set(ex.id, g);
    });
    return [...groups.values()];
  }, [results]);

  const resultsTrend = useMemo(() => [...examGroups].reverse().slice(-6).map((g) => ({
    label: g.name.length > 11 ? `${g.name.slice(0, 10)}…` : g.name,
    value: pct1(g.obtained, g.max),
    hint: `${g.name} · ${g.obtained} of ${g.max}`,
  })), [examGroups]);

  const latestSubjects = useMemo(() => (examGroups[0]?.rows || [])
    .map((r) => ({ label: r.examSchedule.subject?.name || 'Subject', value: pct1(r.marksObtained, r.examSchedule.maxMarks) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6)
    .map((x) => ({ ...x, display: `${x.value}%`, color: toneForPercent(x.value) })), [examGroups]);

  const latestResultRows = useMemo(() => (examGroups[0]?.rows || []).slice(0, 4).map((r) => ({
    id: r.id,
    subject: r.examSchedule.subject?.name || 'Subject',
    marks: `${r.marksObtained}/${r.examSchedule.maxMarks}`,
    grade: r.grade || '—',
  })), [examGroups]);

  const feeTotals = useMemo(() => {
    const total = fees.reduce((t, a) => t + (a.totalAmount || 0) - (a.discountAmount || 0), 0);
    const paid = fees.reduce((t, a) => t + (a.paidAmount || 0), 0);
    return { total, paid, due: totalFeeDue };
  }, [fees, totalFeeDue]);

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-[#6b5bd2]" /></div>;
  }

  // the report card shows what this institution has switched on (Attendance / Results pages)
  const attendanceTabOn = isPathAllowed('/student/attendance');
  const resultsTabOn = isPathAllowed('/student/results');
  const activeTab = reportTab === 'attendance' && attendanceTabOn ? 'attendance'
    : reportTab === 'results' && resultsTabOn ? 'results'
      : attendanceTabOn ? 'attendance' : resultsTabOn ? 'results' : null;
  const paidPct = feeTotals.total > 0 ? Math.min(100, Math.round((feeTotals.paid / feeTotals.total) * 100)) : 0;
  const duePct = feeTotals.total > 0 ? Math.min(100 - paidPct, Math.round((feeTotals.due / feeTotals.total) * 100)) : 0;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = student?.name?.split(' ')[0] || 'there';

  return (
    <div className="space-y-6">
      {/* Student Profile Hero Header */}
      <div className="p-6 rounded-3xl bg-linear-to-br from-[#4a3bb0] via-[#6b5bd2] to-[#4a90c2] text-white relative overflow-hidden shadow-xl shadow-[#6b5bd2]/25 border-none">
        <span className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full bg-white/10" />
        <span className="pointer-events-none absolute -bottom-20 right-24 h-48 w-48 rounded-full bg-white/10" />
        <div className="relative z-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center text-2xl font-black border-2 border-white/40 shadow-lg shrink-0">
              {student?.name ? `${student.name[0]}${student.name.split(' ')[1]?.[0] || ''}` : '..'}
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white/20 backdrop-blur-md uppercase tracking-wider">
                  {student?.admissionNo}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-400 text-emerald-950">
                  {student?.status}
                </span>
              </div>
              <p className="text-xs text-white/75 font-semibold mt-2">
                {isParent ? `${greeting} 👋 — viewing` : `${greeting}, ${firstName} 👋`}
              </p>
              <h2 className="text-xl sm:text-2xl font-black mt-0.5">{student?.name}</h2>
              <p className="text-xs text-white/85 mt-0.5">
                {student?.course} • {student?.department} ({academic.label('semester')}: {student?.semester}, {academic.label('section')} {student?.section})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {isPathAllowed('/student/ai') && (
            <button
              onClick={() => navigate('/student/ai')}
              className="px-4 py-2 text-xs font-bold text-[#4a3bb0] bg-white hover:bg-violet-50 rounded-xl shadow-md transition-all flex items-center gap-1.5"
            >
              <Sparkles className="w-4 h-4 text-[#6b5bd2]" />
              <span>AI Study Assistant</span>
            </button>
            )}

            {isPathAllowed('/student/id-card') && (
            <button
              onClick={() => navigate('/student/id-card')}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-white/20 hover:bg-white/30 rounded-xl backdrop-blur-md transition-all"
            >
              View Digital ID
            </button>
            )}
          </div>
        </div>
      </div>

      {/* My House — hidden when the student isn't in a house */}
      <MyHouseCard />

      {/* KPI Cards — real, computed from live data */}
      <div>
        <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-3">
          Academic Overview & Stats
        </h3>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {isPathAllowed('/student/attendance') && (
          <KpiTile
            title="Attendance"
            value={attendance ? `${attendance.percentage}%` : '—'}
            subtitle={attendance ? `${attendance.presentCount} / ${attendance.totalClasses} classes` : 'No records yet'}
            tone={attendance && attendance.percentage < 75 ? 'rose' : 'teal'}
            ring={attendance ? attendance.percentage : 0}
            badge={attendance && attendance.percentage >= 75 ? 'Good' : attendance ? 'Low' : undefined}
            onClick={() => navigate('/student/attendance')}
          />
          )}
          {isPathAllowed('/student/results') && (
          <KpiTile
            title="Current GPA"
            value={gpa || '—'}
            subtitle={gpa ? 'Computed from published results' : 'No published results yet'}
            icon={Award}
            tone="purple"
            onClick={() => navigate('/student/results')}
          />
          )}
          {isPathAllowed('/student/assignments') && (
          <KpiTile
            title="Pending Homework"
            value={`${pendingHomeworkCount}`}
            subtitle={pendingHomeworkCount === 0 ? 'All caught up!' : `${pendingHomeworkCount} awaiting submission`}
            icon={FileText}
            tone="amber"
            badge={pendingHomeworkCount > 0 ? 'Due' : undefined}
            onClick={() => navigate('/student/assignments')}
          />
          )}
          {isPathAllowed('/student/exams') && (
          <KpiTile
            title="Upcoming Exams"
            value={`${upcomingExamCount} Exam${upcomingExamCount === 1 ? '' : 's'}`}
            subtitle={nextExam ? `Next: ${nextExam.exam?.name}` : 'None scheduled'}
            icon={Calendar}
            tone="rose"
            onClick={() => navigate('/student/exams')}
          />
          )}
          {isPathAllowed('/student/fees') && (
          <KpiTile
            title="Fee Balance"
            value={`₹${totalFeeDue.toLocaleString()}`}
            subtitle={nearestFeeDueDate ? `Due by ${nearestFeeDueDate.toLocaleDateString('en-IN')}` : 'Nothing due'}
            icon={CreditCard}
            tone="sky"
            onClick={() => navigate('/student/fees')}
          />
          )}
          {isPathAllowed('/student/timetable') && (
          <KpiTile
            title="Today's Classes"
            value={`${todaysClasses.length} Classes`}
            subtitle={`${completedCount} Completed • ${upcomingCount} Left`}
            tone="purple"
            ring={todaysClasses.length > 0 ? (completedCount / todaysClasses.length) * 100 : 0}
            ringLabel={`${completedCount}/${todaysClasses.length}`}
            onClick={() => navigate('/student/timetable')}
          />
          )}
          {isPathAllowed('/student/library') && (
          <KpiTile
            title="Library Books"
            value={`${issuedBookCount}`}
            subtitle={issuedBookCount === 0 ? 'None issued' : `${issuedBookCount} currently with you`}
            icon={BookOpen}
            tone="teal"
            onClick={() => navigate('/student/library')}
          />
          )}
          {isPathAllowed('/student/announcements') && (
          <KpiTile
            title="Announcements"
            value={`${announcements.length} Notice${announcements.length === 1 ? '' : 's'}`}
            subtitle={announcements[0]?.title || 'Nothing new'}
            icon={Bell}
            tone="sky"
            onClick={() => navigate('/student/announcements')}
          />
          )}
        </div>
      </div>

      {/* Report card — attendance and results, real records */}
      {activeTab && (
      <ReportCard
        label="Academic Overview"
        meta={activeTab === 'attendance'
          ? (attendanceTrend.length > 0 ? `Last ${attendanceTrend.length} month${attendanceTrend.length === 1 ? '' : 's'}` : 'Attendance')
          : (resultsTrend.length > 0 ? `${resultsTrend.length} exam${resultsTrend.length === 1 ? '' : 's'}` : 'Results')}
        actions={attendanceTabOn && resultsTabOn ? (
          <div className="inline-flex rounded-full bg-slate-100 p-1 text-xs font-bold dark:bg-slate-800">
            {[['attendance', 'Attendance'], ['results', 'Results']].map(([key, label]) => (
              <button
                key={key}
                onClick={() => setReportTab(key)}
                className={`rounded-full px-3.5 py-1.5 transition-colors ${activeTab === key ? 'bg-white text-[#5a49c2] shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
      >
        {activeTab === 'attendance' ? (
          <ReportBody
            main={(
              <AreaLineChart
                title="Attendance trend"
                subtitle={attendance && attendance.totalClasses > 0 ? `Attended % by month • overall ${attendance.percentage}% (${attendance.presentCount} of ${attendance.totalClasses} classes)` : 'Attended % by month'}
                data={attendanceTrend}
                max={100}
                color={PALETTE.purple}
                format={(v) => `${Math.round(v)}%`}
                emptyText="No attendance recorded yet."
              />
            )}
            side={(
              <>
                <HBarList title="Subject-wise attendance" items={subjectAttendance} max={100} emptyText="No subject data yet" />
                <MiniTable
                  columns={[{ key: 'date', label: 'Date' }, { key: 'subject', label: 'Subject' }, { key: 'status', label: 'Status', align: 'right' }]}
                  rows={recentAttendance}
                  emptyText="No records yet"
                />
              </>
            )}
          />
        ) : (
          <ReportBody
            main={(
              <AreaLineChart
                title="Exam performance"
                subtitle={examGroups[0] ? `Marks % by exam • latest: ${examGroups[0].name}` : 'Marks % by exam'}
                data={resultsTrend}
                max={100}
                color={PALETTE.teal}
                format={(v) => `${Math.round(v)}%`}
                emptyText="No published results yet."
              />
            )}
            side={(
              <>
                <HBarList title={examGroups[0] ? `${examGroups[0].name} — by subject` : 'Marks by subject'} items={latestSubjects} max={100} emptyText="No published results yet" />
                <MiniTable
                  columns={[{ key: 'subject', label: 'Subject' }, { key: 'marks', label: 'Marks' }, { key: 'grade', label: 'Grade', align: 'right' }]}
                  rows={latestResultRows}
                  emptyText="No results yet"
                />
              </>
            )}
          />
        )}
      </ReportCard>
      )}

      {/* Today's Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 glass-card p-6 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Today's Class Schedule</h3>
              <p className="text-[11px] text-slate-500">{TODAY_NAME.charAt(0) + TODAY_NAME.slice(1).toLowerCase()}'s timetable</p>
            </div>
            <button
              onClick={() => navigate('/student/timetable')}
              className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
            >
              <span>Full Weekly Timetable</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {todaysClasses.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No classes scheduled for today.</p>
          ) : (
            <div className="space-y-3">
              {todaysClasses.map((cls) => (
                <div
                  key={cls.id}
                  className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:bg-slate-100/60 dark:hover:bg-slate-800/80 transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <div className="px-3 py-1.5 rounded-xl bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-black text-xs shrink-0">
                      P{cls.period}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100">{cls.subject?.name || cls.label || 'Free Period'}</h4>
                        {cls.subject?.code && <span className="font-mono text-[10px] text-indigo-600 font-bold">{cls.subject.code}</span>}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {cls.staff?.user?.email ? <>Teacher: <span className="font-semibold text-slate-700 dark:text-slate-300">{cls.staff.user.email}</span> • </> : ''}Room: {cls.roomNumber || '—'}
                      </p>
                      <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mt-0.5">
                        {cls.startTime} - {cls.endTime}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Quick Action Tiles */}
        <div className="space-y-6">
          {isPathAllowed('/student/fees') && feeTotals.total > 0 && (
            <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">Fee payment progress</h3>
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{paidPct}% paid</span>
              </div>
              <div className="flex h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="img" aria-label={`${paidPct}% of the fees paid`}>
                <span style={{ width: `${paidPct}%`, background: PALETTE.teal }} />
                <span style={{ width: `${duePct}%`, background: PALETTE.rose }} />
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400"><span className="h-2 w-2 rounded-full" style={{ background: PALETTE.teal }} /> Paid</p>
                  <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">₹{feeTotals.paid.toLocaleString('en-IN')}</p>
                </div>
                <div>
                  <p className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400"><span className="h-2 w-2 rounded-full" style={{ background: PALETTE.rose }} /> Pending</p>
                  <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">₹{feeTotals.due.toLocaleString('en-IN')}</p>
                </div>
              </div>
            </div>
          )}

          <div className="glass-card p-6 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-3">Quick Shortcuts</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              {[
                { label: 'Attendance', path: '/student/attendance', color: 'bg-emerald-500' },
                { label: 'Timetable', path: '/student/timetable', color: 'bg-indigo-500' },
                { label: 'View Results', path: '/student/results', color: 'bg-purple-500' },
                { label: 'Pay Fees', path: '/student/fees/pay', color: 'bg-rose-500' },
                { label: 'Exam Schedule', path: '/student/exams', color: 'bg-sky-500' },
                { label: 'AI Assistant', path: '/student/ai', color: 'bg-gradient-to-r from-indigo-600 to-purple-600' },
              ].filter((act) => isPathAllowed(act.path)).map((act, idx) => (
                <button
                  key={idx}
                  onClick={() => navigate(act.path)}
                  className="glass-card p-3 rounded-2xl border border-slate-200 dark:border-slate-800 hover:shadow-md hover:-translate-y-0.5 transition-all text-center flex flex-col items-center justify-center font-bold text-slate-800 dark:text-slate-200"
                >
                  <span className={`w-2.5 h-2.5 rounded-full ${act.color} mb-1.5`}></span>
                  <span className="truncate w-full text-[11px]">{act.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StudentDashboardPage;
