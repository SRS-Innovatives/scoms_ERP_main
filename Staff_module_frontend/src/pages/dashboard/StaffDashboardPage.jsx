import React, { useEffect, useState, useCallback } from 'react';
import KpiTile from '../../../../shared/components/dashboard/KpiTile';
import ReportCard, { ReportBody } from '../../../../shared/components/dashboard/ReportCard';
import AreaLineChart from '../../../../shared/components/dashboard/AreaLineChart';
import HBarList from '../../../../shared/components/dashboard/HBarList';
import MiniTable from '../../../../shared/components/dashboard/MiniTable';
import { PALETTE, toneForPercent } from '../../../../shared/components/dashboard/palette';
import ErrorState from '../../components/common/ErrorState';
import QuickActionsPanel from '../../components/layout/QuickActionsPanel';
import ScheduleTimeline from '../../components/common/ScheduleTimeline';
import AssignmentCard from '../../components/common/AssignmentCard';
import {
  CalendarCheck,
  CheckCircle,
  Clock,
  FileCheck,
  CalendarClock,
  Loader2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useNotification } from '../../context/NotificationContext';
import { useAcademic, useInstitution } from '../../context/InstitutionContext';
import { useAuth } from '../../context/AuthContext';
import profileService from '../../services/profileService';
import attendanceService from '../../services/attendanceService';
import assignmentService from '../../services/assignmentService';
import timetableService from '../../services/timetableService';
import studentLeaveService from '../../services/studentLeaveService';

const DAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

const toCardShape = (a) => ({
  id: a.id,
  class: a.className,
  subject: a.subjectName,
  status: a.status,
  title: a.title,
  dueDate: a.dueDate ? new Date(a.dueDate).toLocaleDateString() : '—',
  maxMarks: a.totalMarks,
  totalSubmissions: a._count?.submissions || 0,
  totalStudents: a._count?.submissions || 0,
});

export const StaffDashboardPage = () => {
  const navigate = useNavigate();
  const { error: showError } = useNotification();
  const academic = useAcademic();
  const { isModuleEnabled, isFeatureEnabled } = useInstitution();
  // the signed-in profile is already loaded at login (AuthContext) — no second /profile/me
  const { profile: signedIn } = useAuth();
  const [profile, setProfile] = useState(null);
  const [myClasses, setMyClasses] = useState([]);
  const [attendanceHistory, setAttendanceHistory] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [timetable, setTimetable] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [pendingLeaves, setPendingLeaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const optional = (on, fn) => (on ? fn().catch(() => ({ data: null })) : Promise.resolve({ data: null }));
  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    Promise.all([
      signedIn ? Promise.resolve({ data: signedIn }) : profileService.getMyProfile(),
      optional(isModuleEnabled('attendance'), () => attendanceService.getMyClasses()),
      optional(isModuleEnabled('attendance'), () => attendanceService.getHistory()),
      // optional parts: skipped when their module / sub-module is off, and never allowed to
      // take the whole dashboard down if they fail
      optional(isModuleEnabled('homework'), () => assignmentService.getAssignments()),
      timetableService.getMyTimetable(),
      optional(isFeatureEnabled('staff.leave'), () => profileService.getMyLeaves()),
      optional(isFeatureEnabled('student.leave'), () => studentLeaveService.getStudentLeaves()),
    ])
      .then(([profileRes, classesRes, historyRes, assignmentsRes, timetableRes, leavesRes, studentLeavesRes]) => {
        setProfile(profileRes.data);
        setMyClasses(classesRes.data || []);
        setAttendanceHistory(Array.isArray(historyRes.data) ? historyRes.data : []);
        setAssignments(assignmentsRes.data || []);
        setTimetable(timetableRes.data || []);
        setLeaves(leavesRes.data?.leaves || []);
        setPendingLeaves((studentLeavesRes.data || []).filter((l) => l.status === 'PENDING'));
      })
      .catch((err) => { showError(err.message || 'Failed to load dashboard', 'Load Failed'); setError(true); })
      .finally(() => setLoading(false));
  }, [showError]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-[#6b5bd2]" /></div>;
  }

  if (error) {
    return <ErrorState onRetry={load} />;
  }

  const todayName = DAY_NAMES[new Date().getDay()];
  const todaysEntries = timetable.filter((e) => e.dayOfWeek === todayName);
  const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();

  const todaySchedule = todaysEntries.map((e) => {
    const [startH, startM] = e.startTime.split(':').map(Number);
    const [endH, endM] = e.endTime.split(':').map(Number);
    const startMin = startH * 60 + startM;
    const endMin = endH * 60 + endM;
    const status = nowMinutes >= endMin ? 'Completed' : nowMinutes >= startMin ? 'Ongoing' : 'Upcoming';
    return {
      time: `${e.startTime} - ${e.endTime}`,
      status,
      isCurrent: status === 'Ongoing',
      subject: e.subject?.name || e.label || 'Free Period',
      class: e.timetable?.section?.name || '—',
      period: `Period ${e.period}`,
      room: e.roomNumber || '—',
    };
  });

  const todayHistory = attendanceHistory.filter((h) => new Date(h.date).toDateString() === new Date().toDateString());
  const submissionsToReview = assignments.reduce((sum, a) => sum + (a._count?.submissions || 0), 0);
  const pendingLeaveCount = leaves.filter((l) => l.status === 'PENDING').length;
  const approvedLeaveCount = leaves.filter((l) => l.status === 'APPROVED').length;

  // ---- report card: the teacher's own attendance sessions (the last 30), shown as real numbers
  const dayKey = (d) => new Date(d).toLocaleDateString('en-CA');
  const pct1 = (present, total) => (total > 0 ? Math.round((present / total) * 1000) / 10 : 0);

  const attendanceTrend = (() => {
    const byDay = new Map();
    attendanceHistory.forEach((h) => {
      const k = dayKey(h.date);
      const d = byDay.get(k) || { date: new Date(h.date), present: 0, total: 0, sessions: 0 };
      d.present += h.presentCount || 0;
      d.total += h.totalStudents || 0;
      d.sessions += 1;
      byDay.set(k, d);
    });
    return [...byDay.values()]
      .filter((d) => d.total > 0)
      .sort((a, b) => a.date - b.date)
      .slice(-8)
      .map((d) => ({
        label: d.date.toLocaleDateString(undefined, { day: '2-digit', month: 'short' }),
        value: pct1(d.present, d.total),
        hint: `${d.present} of ${d.total} present · ${d.sessions} session${d.sessions === 1 ? '' : 's'}`,
      }));
  })();

  const attendanceByClass = (() => {
    const byClass = new Map();
    attendanceHistory.forEach((h) => {
      const k = h.sectionId || h.section || '—';
      const c = byClass.get(k) || { label: h.section || '—', present: 0, total: 0 };
      c.present += h.presentCount || 0;
      c.total += h.totalStudents || 0;
      byClass.set(k, c);
    });
    return [...byClass.values()]
      .filter((c) => c.total > 0)
      .map((c) => ({ label: c.label, value: pct1(c.present, c.total) }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5)
      .map((c) => ({ ...c, display: `${c.value}%`, color: toneForPercent(c.value) }));
  })();

  const recentSessions = attendanceHistory.slice(0, 4).map((h) => ({
    id: h.id,
    class: h.section || '—',
    date: new Date(h.date).toLocaleDateString(undefined, { day: '2-digit', month: 'short' }),
    present: `${h.presentCount}/${h.totalStudents}`,
  }));

  const averageAttendance = (() => {
    const present = attendanceHistory.reduce((t, h) => t + (h.presentCount || 0), 0);
    const total = attendanceHistory.reduce((t, h) => t + (h.totalStudents || 0), 0);
    return total > 0 ? pct1(present, total) : null;
  })();

  // sessions taken per day over the last 7 days (the small trend in the "today" tile)
  const sessionsLast7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const k = dayKey(d);
    return attendanceHistory.filter((h) => dayKey(h.date) === k).length;
  });
  const completedToday = todaySchedule.filter((x) => x.status === 'Completed').length;

  return (
    <div className="space-y-6">
      <div className="p-6 rounded-3xl bg-linear-to-br from-[#4a3bb0] via-[#6b5bd2] to-[#239e8e] text-white relative overflow-hidden shadow-xl shadow-[#6b5bd2]/25 border-none">
        <span className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full bg-white/10" />
        <span className="pointer-events-none absolute -bottom-20 right-24 h-48 w-48 rounded-full bg-white/10" />
        <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-white/20 border-2 border-white/40 shadow-md flex items-center justify-center text-xl font-bold">
              {profile?.firstName?.charAt(0)}{profile?.lastName?.charAt(0)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-black">Welcome back, {profile?.firstName} {profile?.lastName}! 👋</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/20 backdrop-blur-md">
                  {profile?.department?.name || `No ${academic.label('department')}`}
                </span>
              </div>
              <p className="text-xs text-white/80 mt-1">
                {profile?.designation} • Employee ID: <span className="font-mono">{profile?.employeeCode}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/staff/attendance/take')}
              className="px-4 py-2 text-xs font-bold text-[#4a3bb0] bg-white hover:bg-brand-50 rounded-xl shadow-md transition-all flex items-center gap-1.5"
            >
              <CheckCircle className="w-4 h-4 text-[#239e8e]" />
              <span>Take Class Attendance</span>
            </button>
          </div>
        </div>
      </div>

      <QuickActionsPanel onOpenCompose={() => {}} />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile
          title="Today's Classes"
          value={todaysEntries.length}
          subtitle={`${completedToday} Completed • ${todaySchedule.length - completedToday} Remaining`}
          tone="purple"
          ring={todaysEntries.length > 0 ? (completedToday / todaysEntries.length) * 100 : 0}
          ringLabel={`${completedToday}/${todaysEntries.length}`}
          onClick={() => navigate('/staff/timetable/daily')}
        />
        <KpiTile
          title="Attendance Sessions Today"
          value={todayHistory.length}
          subtitle={`Across ${new Set(todayHistory.map((h) => h.section)).size} section(s)`}
          icon={CheckCircle}
          tone="teal"
          spark={sessionsLast7Days}
          onClick={() => navigate('/staff/attendance/take')}
        />
        {isFeatureEnabled('homework.submissions') && isModuleEnabled('homework') && (
        <KpiTile
          title="Submissions to Review"
          value={submissionsToReview}
          subtitle={`Across ${assignments.length} assignment(s)`}
          icon={FileCheck}
          tone="amber"
          onClick={() => navigate('/staff/assignments/list')}
        />
        )}
        {isFeatureEnabled('staff.leave') && (
        <KpiTile
          title="My Leave Requests"
          value={pendingLeaveCount}
          subtitle={`Pending • ${approvedLeaveCount} Approved`}
          icon={Clock}
          tone="sky"
          onClick={() => navigate('/staff/leave/balance')}
        />
        )}
      </div>

      {/* Report card — attendance of the sessions this teacher took */}
      {isModuleEnabled('attendance') && (
      <ReportCard
        label="Attendance Overview"
        meta={attendanceTrend.length > 0 ? `Your sessions • last ${attendanceTrend.length} day${attendanceTrend.length === 1 ? '' : 's'} taken` : 'Your sessions'}
      >
        <ReportBody
          main={(
            <AreaLineChart
              title="Class attendance"
              subtitle={averageAttendance != null ? `Present % by day • average ${averageAttendance}%` : 'Present % by day'}
              data={attendanceTrend}
              max={100}
              color={PALETTE.purple}
              format={(v) => `${Math.round(v)}%`}
              emptyText="No attendance taken yet — take a class attendance to see the trend."
            />
          )}
          side={(
            <>
              <HBarList title="Attendance by class" items={attendanceByClass} max={100} emptyText="No class data yet" />
              <MiniTable
                columns={[{ key: 'class', label: 'Class' }, { key: 'date', label: 'Date' }, { key: 'present', label: 'Present', align: 'right' }]}
                rows={recentSessions}
                emptyText="No sessions yet"
              />
            </>
          )}
        />
      </ReportCard>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          {todaySchedule.length === 0 ? (
            <div className="glass-card p-8 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
              No classes scheduled for today.
            </div>
          ) : (
            <ScheduleTimeline schedules={todaySchedule} />
          )}
        </div>

        <div className="space-y-6">
          <div className="glass-card p-5 rounded-2xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-brand-500" />
                Student Leave Requests
              </h4>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-brand-100 dark:bg-brand-950 text-brand-700 dark:text-brand-300">
                {pendingLeaves.length} Pending
              </span>
            </div>

            {pendingLeaves.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4">No pending leave requests.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {pendingLeaves.slice(0, 3).map((l) => (
                  <div key={l.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <p className="font-semibold text-slate-800 dark:text-slate-200">{l.student?.firstName} {l.student?.lastName} ({l.student?.section?.name})</p>
                    <p className="text-slate-500 dark:text-slate-400 text-[11px] mt-0.5">{l.reason}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="glass-card p-5 rounded-2xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between mb-4">
          <h4 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Active Assignments & Submissions
          </h4>
          <button
            onClick={() => navigate('/staff/assignments/list')}
            className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline"
          >
            View All Assignments →
          </button>
        </div>

        {assignments.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-6">No assignments created yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {assignments.slice(0, 3).map((asn) => (
              <AssignmentCard
                key={asn.id}
                assignment={toCardShape(asn)}
                onEvaluateClick={(a) => navigate(`/staff/assignments/evaluate?id=${a.id}`)}
                onViewDetails={(a) => navigate(`/staff/assignments/details?id=${a.id}`)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default StaffDashboardPage;
