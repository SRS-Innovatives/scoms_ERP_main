import React, { useState, useEffect, useCallback } from 'react';
import { PlanCard } from '../../components/plan/PlanWidgets';
import KpiTile from '../../../../shared/components/dashboard/KpiTile';
import ReportCard, { ReportBody } from '../../../../shared/components/dashboard/ReportCard';
import AreaLineChart from '../../../../shared/components/dashboard/AreaLineChart';
import HBarList from '../../../../shared/components/dashboard/HBarList';
import { PALETTE } from '../../../../shared/components/dashboard/palette';
import DataTable from '../../components/common/DataTable';
import StatusBadge from '../../components/common/StatusBadge';
import SMSComposeModal from '../../components/modals/SMSComposeModal';
import dashboardService from '../../services/dashboardService';
import { useNotification } from '../../context/NotificationContext';
import { useAuth } from '../../context/AuthContext';
import { useInstitution } from '../../context/InstitutionContext';
import {
  Users,
  GraduationCap,
  CreditCard,
  ArrowRight,
  MessageSquare,
  UserPlus,
  CalendarDays,
  Building2,
  Award,
  MapPin,
  Phone,
  Mail,
  Globe,
  Plus,
  ImagePlus,
  Pencil
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAcademic } from '../../context/InstitutionContext';

// ₹ amounts on the chart: 12,500 → ₹12.5k, 2,40,000 → ₹2.4L
const formatMoney = (v) => {
  const n = Number(v) || 0;
  const trim = (x) => String(x).replace(/\.0$/, '');
  if (n >= 10000000) return `₹${trim((n / 10000000).toFixed(1))}Cr`;
  if (n >= 100000) return `₹${trim((n / 100000).toFixed(1))}L`;
  if (n >= 1000) return `₹${trim((n / 1000).toFixed(1))}k`;
  return `₹${Math.round(n)}`;
};

const TYPE_LABEL = { SCHOOL: 'School', COLLEGE: 'College', UNIVERSITY: 'University' };
const initialsOf = (name) => String(name || 'S').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const websiteHref = (w) => (/^https?:\/\//i.test(w) ? w : `https://${w}`);

/** The school's identity at the top of its dashboard: its logo (or initials), name and what it has filled in
 * under Institute Profile — code, type, board / affiliation, year founded, place, contacts — then an
 * "at a glance" strip (academic year, principal, students, staff) and, while details are missing, a short
 * "Complete your profile" line whose buttons open Institute Profile at that field (onComplete(key)); clicking the
 * logo opens the logo upload there. Nothing empty is shown. */
function InstitutionIdentity({ inst, students, staff, onComplete }) {
  if (!inst) return null;
  const place = [inst.city, inst.state].filter(Boolean).join(', ');
  const chips = [
    inst.code && { key: 'code', icon: Building2, text: inst.code, mono: true },
    TYPE_LABEL[inst.type] && { key: 'type', text: TYPE_LABEL[inst.type] },
    (inst.board || inst.affiliation) && { key: 'board', icon: Award, text: [inst.board, inst.affiliation].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ') },
    inst.establishedYear && { key: 'est', text: `Est. ${inst.establishedYear}` },
  ].filter(Boolean);
  const contacts = [
    place && { key: 'place', icon: MapPin, text: place },
    inst.phone && { key: 'phone', icon: Phone, text: inst.phone, href: `tel:${inst.phone}` },
    inst.email && { key: 'email', icon: Mail, text: inst.email, href: `mailto:${inst.email}` },
    inst.website && { key: 'web', icon: Globe, text: inst.website.replace(/^https?:\/\//i, '').replace(/\/$/, ''), href: websiteHref(inst.website), external: true },
  ].filter(Boolean);
  const glance = [
    { key: 'year', label: 'Academic year', value: inst.currentAcademicYear },
    { key: 'principal', label: 'Principal', value: inst.principalName },
    { key: 'students', label: 'Students', value: Number.isFinite(students) ? students.toLocaleString('en-IN') : null },
    { key: 'staff', label: 'Staff', value: Number.isFinite(staff) ? staff.toLocaleString('en-IN') : null },
  ].filter((g) => g.value !== null && g.value !== undefined && g.value !== '');
  const missing = [
    !inst.logo && { key: 'logo', icon: ImagePlus, text: 'Logo' },
    !(inst.city || inst.address) && { key: 'address', icon: MapPin, text: 'Address' },
    !inst.phone && { key: 'phone', icon: Phone, text: 'Phone' },
    !inst.email && { key: 'email', icon: Mail, text: 'Email' },
    !inst.website && { key: 'web', icon: Globe, text: 'Website' },
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 sm:gap-5">
        <button
          type="button"
          onClick={() => onComplete('logo')}
          title={inst.logo ? 'Change logo' : 'Add your logo'}
          aria-label={inst.logo ? 'Change logo' : 'Add your logo'}
          className="group relative w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white shadow-lg shadow-black/20 ring-4 ring-white/20 hover:ring-white/50 focus:outline-none focus-visible:ring-white flex items-center justify-center overflow-hidden shrink-0 transition"
        >
          {inst.logo ? (
            <img src={inst.logo} alt={`${inst.name} logo`} className="w-full h-full object-contain p-1.5" />
          ) : (
            <span className="text-2xl sm:text-3xl font-black text-[#4a3bb0]" aria-hidden="true">{initialsOf(inst.name)}</span>
          )}
          <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
            <Pencil className="w-5 h-5" />
          </span>
        </button>
        <div className="min-w-0 space-y-1.5">
          {chips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {chips.map((c) => (
                <span key={c.key} className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/15 border border-white/20 text-[11px] font-semibold text-white/95 ${c.mono ? 'font-mono' : ''}`}>
                  {c.icon ? <c.icon className="w-3 h-3" /> : null}{c.text}
                </span>
              ))}
            </div>
          )}
          <h1 className="font-sans text-2xl sm:text-3xl font-bold tracking-tight leading-tight text-balance break-words">{inst.name}</h1>
          {contacts.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-[13px] text-white/85">
              {contacts.map((c) => {
                const body = <><c.icon className="w-3.5 h-3.5 shrink-0" /><span className="truncate max-w-[240px]">{c.text}</span></>;
                return c.href ? (
                  <a key={c.key} href={c.href} {...(c.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="inline-flex items-center gap-1.5 hover:text-white hover:underline">{body}</a>
                ) : (
                  <span key={c.key} className="inline-flex items-center gap-1.5">{body}</span>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {glance.length > 0 && (
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-w-3xl">
          {glance.map((g) => (
            <div key={g.key} className="min-w-0 rounded-xl bg-white/10 border border-white/15 px-3 py-2">
              <dt className="text-[10px] font-semibold uppercase tracking-wider text-white/70">{g.label}</dt>
              <dd className="text-sm font-bold text-white truncate" title={String(g.value)}>{g.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {missing.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-semibold text-white/80 mr-1">Complete your profile:</span>
          {missing.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => onComplete(m.key === 'web' ? 'website' : m.key)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-dashed border-white/40 text-white/90 hover:bg-white/15 hover:border-white/60 transition-colors"
            >
              <Plus className="w-3 h-3" />{m.text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// "Dr. Rajesh Sharma" → "Rajesh": a leading title is not a first name
const greetingName = (full) => String(full || '').trim().split(/\s+/).find((w) => w && !/^(dr|mr|mrs|ms|miss|prof|shri|smt|sri)\.?$/i.test(w)) || '';

const TODAY_LABEL = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export const DashboardPage = () => {
  const academic = useAcademic();
  const navigate = useNavigate();
  const { error: showError } = useNotification();
  const { profile } = useAuth();
  const { isModuleEnabled, isFeatureEnabled, isPathAllowed } = useInstitution();
  const [showSmsModal, setShowSmsModal] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await dashboardService.getDashboard();
      setData(res.data);
    } catch (err) {
      showError(err.message || 'Failed to load dashboard data', 'Load Failed');
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const studentColumns = [
    {
      header: 'Student',
      key: 'name',
      render: (val, row) => (
        <div>
          <p className="font-bold text-slate-900 dark:text-white leading-tight">{val}</p>
          <p className="text-[10px] text-slate-400 font-mono">Roll: {row.rollNo || '—'}</p>
        </div>
      )
    },
    { header: academic.label('course'), key: 'course' },
    { header: academic.label('section'), key: 'section' },
    {
      header: 'Fee Status',
      key: 'feeStatus',
      render: (val) => <StatusBadge status={val} />
    },
    {
      header: 'Contact',
      key: 'phone',
      render: (val) => <span className="font-medium">{val || '—'}</span>
    }
  ];

  if (loading || !data) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3">
        <div className="w-9 h-9 border-4 border-[#6b5bd2]/20 border-t-[#6b5bd2] rounded-full animate-spin" />
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          {loading ? 'Loading dashboard...' : 'No dashboard data available.'}
        </p>
      </div>
    );
  }

  // ---- report card: real fee receipts (Jan → this month) and enrolment by department
  const feeTrend = data.monthlyCollection.map((m) => ({ label: m.month, value: m.amount, hint: `₹${Number(m.amount).toLocaleString('en-IN')} collected` }));
  const feeYearTotal = data.monthlyCollection.reduce((t, m) => t + m.amount, 0);
  const departmentBars = data.departmentDistribution
    .map((d) => ({ label: d.department || '—', value: d.count, display: String(d.count) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);
  const presentToday = data.todayAttendance.present;
  const notPresentToday = Math.max(0, data.todayAttendance.total - presentToday);
  const presentPct = data.todayAttendance.total > 0 ? Math.min(100, (presentToday / data.todayAttendance.total) * 100) : 0;

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Plan, usage and renewal (only when the institution is on a plan) */}
      <PlanCard />
      {/* Welcome Banner */}
      <div className="relative p-6 sm:p-8 rounded-3xl bg-linear-to-br from-[#3b2d96] via-[#5a49c2] to-[#6b5bd2] text-white shadow-xl shadow-[#4a3bb0]/30 overflow-hidden">
        {/* Decorative mesh: soft radial glows + a faint dot grid, subject-appropriate to a "control room" feel */}
        <div className="absolute right-0 top-0 bottom-0 w-1/2 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-white/20 via-transparent to-transparent pointer-events-none" />
        <div className="absolute -left-10 -bottom-16 w-56 h-56 rounded-full bg-[#239e8e]/30 blur-3xl pointer-events-none" />
        <div
          className="absolute inset-0 opacity-[0.07] pointer-events-none"
          style={{ backgroundImage: 'radial-gradient(circle, #fff 1px, transparent 1px)', backgroundSize: '18px 18px' }}
        />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-start justify-between gap-6">
          <div className="min-w-0 flex-1 space-y-5">
            {/* The school's own identity first — logo, name, board, place, contacts — so it feels like its own site */}
            <InstitutionIdentity inst={data.institution} students={data.totalStudents} staff={data.totalStaff} onComplete={(key) => navigate(`/admin/setup/profile?focus=${key}`)} />

            <div className="pt-4 border-t border-white/15 space-y-2 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-xl font-bold tracking-tight">
                  Welcome back{greetingName(profile?.institution?.principalName) ? `, ${greetingName(profile.institution.principalName)}` : ''} 👋
                </h2>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md text-[11px] font-medium text-white/90 border border-white/20">
                  <CalendarDays className="w-3.5 h-3.5" /> {TODAY_LABEL}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-white/85 leading-relaxed">
                Here is today&apos;s summary. You have{' '}
                <span className="font-bold text-warning-300">{data.totalStudents - data.todayAttendance.present} absent students</span> and{' '}
                <span className="font-bold text-white">₹{(data.pendingFees.amount / 100000).toFixed(2)} Lakhs</span> pending fees today.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* quick actions follow Super Admin's module / sub-module settings */}
            {isModuleEnabled('fee') && (
            <button
              onClick={() => navigate(isPathAllowed('/admin/fee/collect') ? '/admin/fee/collect' : '/admin/fee/collect-v2')}
              className="flex items-center gap-2 px-4 py-2.5 bg-white text-[#4a3bb0] hover:bg-brand-50 font-bold text-xs rounded-xl shadow-md transition-all active:scale-95"
            >
              <CreditCard className="w-4 h-4" />
              <span>Collect Fees</span>
            </button>
            )}
            {isModuleEnabled('student') && (
            <button
              onClick={() => navigate('/admin/student/admission')}
              className="flex items-center gap-2 px-4 py-2.5 bg-white/15 hover:bg-white/25 text-white border border-white/25 font-bold text-xs rounded-xl backdrop-blur-md transition-all"
            >
              <UserPlus className="w-4 h-4" />
              <span>New Admission</span>
            </button>
            )}
            {isModuleEnabled('attendance') && isFeatureEnabled('attendance.absentee_sms') && isFeatureEnabled('communication.sms') && (
            <button
              onClick={() => setShowSmsModal(true)}
              className="flex items-center gap-2 px-4 py-2.5 bg-[#239e8e] text-white hover:bg-[#1b8173] font-bold text-xs rounded-xl shadow-md transition-all"
            >
              <MessageSquare className="w-4 h-4" />
              <span>Send Absent SMS</span>
            </button>
            )}
          </div>
        </div>
      </div>

      {/* Quick Summary Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile
          title="Total Enrolled Students"
          value={data.totalStudents.toLocaleString()}
          subtitle={`Across ${data.totalDepartments} ${academic.label('department')}s`}
          icon={GraduationCap}
          tone="purple"
        />
        <KpiTile
          title="Teaching & Non-Teaching Staff"
          value={data.totalStaff}
          subtitle="Total registered staff"
          icon={Users}
          tone="sky"
        />
        <KpiTile
          title="Today's Attendance Rate"
          value={`${data.todayAttendance.rate}%`}
          subtitle={`${data.todayAttendance.present} / ${data.todayAttendance.total} Present`}
          tone={data.todayAttendance.rate < 75 ? 'rose' : 'teal'}
          ring={data.todayAttendance.rate}
        />
        <KpiTile
          title="Pending Fee Outstanding"
          value={`₹${(data.pendingFees.amount / 100000).toFixed(2)} L`}
          subtitle={`${data.pendingFees.studentsOverdue} Students Overdue`}
          icon={CreditCard}
          tone="rose"
        />
      </div>

      {/* Report card — fee collection and enrolment */}
      <ReportCard label="Institution Overview" meta={`Calendar year ${new Date().getFullYear()}`}>
        <ReportBody
          main={(
            <AreaLineChart
              title="Monthly fee collection"
              subtitle={`Fee receipts by month • total ${formatMoney(feeYearTotal)} this year`}
              data={feeTrend}
              color={PALETTE.purple}
              format={formatMoney}
              emptyText="No fee receipts recorded yet this year."
            />
          )}
          side={(
            <>
              <HBarList title={`Students by ${academic.label('department').toLowerCase()}`} items={departmentBars} emptyText="No enrolment data yet" />
              {data.todayAttendance.total > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">Today's attendance</h3>
                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">{data.todayAttendance.rate}% present</span>
                  </div>
                  <div className="flex h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="img" aria-label={`${data.todayAttendance.rate}% present today`}>
                    <span style={{ width: `${presentPct}%`, background: PALETTE.teal }} />
                    <span style={{ width: `${100 - presentPct}%`, background: PALETTE.rose }} />
                  </div>
                  <div className="mt-2 flex justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: PALETTE.teal }} /> Present <b className="text-slate-800 dark:text-slate-100">{presentToday}</b></span>
                    <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: PALETTE.rose }} /> Absent / not marked <b className="text-slate-800 dark:text-slate-100">{notPresentToday}</b></span>
                  </div>
                </div>
              )}
            </>
          )}
        />
      </ReportCard>

      {/* Middle Row: Recent Admissions & Announcements */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Recent Student Directory</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Newly registered students</p>
            </div>
            <button
              onClick={() => navigate('/admin/student/list')}
              className="text-xs font-semibold text-brand-600 hover:text-brand-700 flex items-center gap-1"
            >
              <span>View All Students</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <DataTable columns={studentColumns} data={data.recentStudents} pageSize={5} />
        </div>

        {/* Institutional Circulars & Notice Feed */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs glass-card space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Notice Board & Announcements</h3>
            <button
              onClick={() => navigate('/admin/communication/announcements')}
              className="text-[11px] font-semibold text-brand-600 hover:underline"
            >
              Post Notice
            </button>
          </div>

          <div className="space-y-3">
            {data.announcements.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">No announcements posted yet.</p>
            ) : (
              data.announcements.map((item) => (
                <div key={item.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between mb-1">
                    <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase bg-brand-100 dark:bg-brand-950 text-brand-700 dark:text-brand-300">
                      {item.targetRole}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">{new Date(item.createdAt).toLocaleDateString('en-IN')}</span>
                  </div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white leading-tight mb-1">{item.title}</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">{item.content}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* SMS Compose Modal */}
      <SMSComposeModal isOpen={showSmsModal} onClose={() => setShowSmsModal(false)} defaultRecipientType="absentees" />
    </div>
  );
};

export default DashboardPage;
