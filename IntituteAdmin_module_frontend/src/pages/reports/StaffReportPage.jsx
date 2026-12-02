import { useCallback, useEffect, useState } from 'react';
import { Briefcase, CalendarCheck, CalendarOff, ClipboardList, Loader2, Printer, UserPlus, Users } from 'lucide-react';
import DataTable from '../../components/common/DataTable';
import ErrorState from '../../components/common/ErrorState';
import FormSection from '../../components/common/FormSection';
import SummaryCard from '../../components/common/SummaryCard';
import { useNotification } from '../../context/NotificationContext';
import staffService from '../../services/staffService';

/**
 * Reports → Staff Report (teaching and non-teaching): headcount, one month's attendance (below 90 % flagged) and
 * leave, pending leave requests, and staff whose details are incomplete. No salaries — those stay in Payroll.
 */

const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
const monthLabel = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const fmtDate = (key) => new Date(`${key}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const typeLabel = (t) => (t === 'NON_TEACHING' ? 'Non-teaching' : 'Teaching');

const Pill = ({ tone, children }) => {
  const tones = {
    danger: 'bg-danger-100 text-danger-800 dark:bg-danger-950/60 dark:text-danger-300',
    warning: 'bg-warning-100 text-warning-800 dark:bg-warning-950/60 dark:text-warning-300',
    success: 'bg-success-100 text-success-800 dark:bg-success-950/60 dark:text-success-300',
    muted: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  };
  return <span className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${tones[tone]}`}>{children}</span>;
};

const nameCell = (v, r) => <span><span className="font-bold text-slate-900 dark:text-white">{v}</span><span className="block text-[11px] text-slate-400">{r.employeeCode}</span></span>;
const nameExport = (r) => `${r.name} (${r.employeeCode})`;

export const StaffReportPage = () => {
  const { notifyError } = useNotification();
  const [month, setMonth] = useState(thisMonth());
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    staffService.getReport(month)
      .then((r) => { setReport(r.data); setError(false); })
      .catch((err) => { notifyError(`Could not load the staff report: ${err.message}`); setError(true); })
      .finally(() => setLoading(false));
  }, [month, notifyError]);

  useEffect(() => { load(); }, [load]);

  if (error && !report) return <ErrorState onRetry={() => { setLoading(true); load(); }} />;
  if (!report) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;

  const { headcount, attendance, leave, missing } = report;
  const a = attendance.summary;

  const groupColumns = (label) => [
    { header: label, key: 'name', render: (v) => <span className="font-bold text-slate-900 dark:text-white">{v}</span> },
    { header: 'Teaching', key: 'teaching' },
    { header: 'Non-teaching', key: 'nonTeaching' },
    { header: 'Total', key: 'total', render: (v) => <span className="font-bold">{v}</span>, exportValue: (r) => r.total },
  ];

  const attendanceColumns = [
    { header: 'Staff', key: 'name', render: nameCell, exportValue: nameExport },
    { header: 'Department', key: 'department', render: (v) => v || '—', exportValue: (r) => r.department || '' },
    { header: 'Type', key: 'staffType', render: (v) => typeLabel(v), exportValue: (r) => typeLabel(r.staffType) },
    { header: 'Present', key: 'present' },
    { header: 'Late', key: 'late' },
    { header: 'Half-day', key: 'halfDay' },
    { header: 'Absent', key: 'absent', render: (v) => (v ? <span className="font-bold text-danger-600">{v}</span> : 0), exportValue: (r) => r.absent },
    { header: 'Leave', key: 'leave' },
    {
      header: 'Attendance %',
      key: 'percent',
      render: (v, r) => (v == null ? <Pill tone="muted">Not marked</Pill> : <Pill tone={r.low ? 'danger' : 'success'}>{v}%</Pill>),
      exportValue: (r) => (r.percent == null ? 'Not marked' : r.percent),
    },
  ];

  const leaveColumns = [
    { header: 'Staff', key: 'name', render: nameCell, exportValue: nameExport },
    { header: 'Casual', key: 'casual' },
    { header: 'Medical', key: 'medical' },
    { header: 'Earned', key: 'earned' },
    { header: 'Duty', key: 'duty' },
    { header: 'Other', key: 'other' },
    { header: 'Total days', key: 'total', render: (v) => <span className="font-bold">{v}</span>, exportValue: (r) => r.total },
  ];

  const pendingColumns = [
    { header: 'Staff', key: 'name', render: nameCell, exportValue: nameExport },
    { header: 'Type', key: 'type' },
    { header: 'Dates', key: 'from', render: (v, r) => (v === r.to ? fmtDate(v) : `${fmtDate(v)} – ${fmtDate(r.to)}`), exportValue: (r) => `${r.from} to ${r.to}` },
    { header: 'Days', key: 'days' },
    { header: 'Reason', key: 'reason', render: (v) => <span className="text-slate-500">{v}</span> },
  ];

  const missingColumns = [
    { header: 'Staff', key: 'name', render: nameCell, exportValue: nameExport },
    { header: 'Designation', key: 'designation' },
    {
      header: 'Missing',
      key: 'missing',
      sortable: false,
      render: (v) => v.map((m) => <span key={m} className="inline-block mr-1 mb-1"><Pill tone="warning">{m}</Pill></span>),
      exportValue: (r) => r.missing.join(', '),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Staff Report</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Teaching and non-teaching staff: headcount, attendance and leave for a month, and details still to collect. Salaries are in Payroll.</p>
        </div>
        <button type="button" onClick={() => window.print()} className="no-print inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">
          <Printer className="w-4 h-4" /> Print
        </button>
      </div>

      <div className="no-print flex flex-wrap items-end gap-3 text-xs">
        <label className="flex flex-col gap-1 font-semibold">Month (attendance and leave)
          <input type="month" value={month} max={thisMonth()} onChange={(e) => { if (e.target.value) { setLoading(true); setMonth(e.target.value); } }} className="p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold" />
        </label>
        {loading && <Loader2 className="w-4 h-4 mb-2 animate-spin text-brand-600" />}
      </div>

      {!headcount.total ? (
        <div className="py-16 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
          <Users className="w-10 h-10 mx-auto mb-3 text-slate-300" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">No active staff yet</p>
          <p className="text-xs text-slate-500 mt-1">Add staff in the Staff module; they appear here.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <SummaryCard title="Active staff" value={headcount.total} subtitle={`${headcount.teaching} teaching · ${headcount.nonTeaching} non-teaching`} icon={Users} color="indigo" />
            <SummaryCard title="Joined this year" value={headcount.joinedThisYear} subtitle="By joining date" icon={UserPlus} color="sky" />
            <SummaryCard title="Average attendance" value={a.averagePercent == null ? '—' : `${a.averagePercent}%`} subtitle={a.staffMarked ? `${a.below90} below 90% · ${monthLabel(report.month)}` : `Not marked in ${monthLabel(report.month)}`} icon={CalendarCheck} color={a.below90 ? 'rose' : 'emerald'} />
            <SummaryCard title="Leave days taken" value={leave.totals.total} subtitle={`${leave.pending.length} request(s) waiting for approval`} icon={CalendarOff} color="amber" />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <FormSection title="By department" icon={Briefcase}>
              <DataTable columns={groupColumns('Department')} data={headcount.byDepartment} keyField="name" pageSize={8} exportName="Staff - By department" />
            </FormSection>
            <FormSection title="By designation" icon={Briefcase}>
              <DataTable columns={groupColumns('Designation')} data={headcount.byDesignation} keyField="name" pageSize={8} exportName="Staff - By designation" />
            </FormSection>
          </div>

          <FormSection title={`Attendance — ${monthLabel(report.month)}`} subtitle={`(Present + late + ½ half-day) ÷ days marked, leave not counted. Below 90% is red.${a.notMarked ? ` ${a.notMarked} staff not marked this month.` : ''}`} icon={CalendarCheck}>
            <DataTable columns={attendanceColumns} data={attendance.rows} keyField="staffId" exportName={`Staff attendance - ${monthLabel(report.month)}`} rowClassName={(r) => (r.low ? 'bg-danger-50/50 dark:bg-danger-950/20' : '')} />
          </FormSection>

          <FormSection title={`Leave taken — ${monthLabel(report.month)}`} subtitle="Approved leave days falling in this month" icon={CalendarOff}>
            {leave.rows.length
              ? <DataTable columns={leaveColumns} data={leave.rows} keyField="staffId" exportName={`Staff leave - ${monthLabel(report.month)}`} />
              : <p className="text-xs text-slate-500">No approved leave in this month.</p>}
          </FormSection>

          <FormSection title="Leave requests waiting for approval" icon={ClipboardList}>
            {leave.pending.length
              ? <DataTable columns={pendingColumns} data={leave.pending} keyField="id" exportName="Staff leave - pending" />
              : <p className="text-xs text-slate-500">No leave request is waiting.</p>}
          </FormSection>

          <FormSection title="Details still to collect" subtitle={missing.counts.filter((c) => c.staff).map((c) => `${c.field}: ${c.staff}`).join(' · ') || 'Every staff record is complete'} icon={ClipboardList}>
            {missing.rows.length
              ? <DataTable columns={missingColumns} data={missing.rows} keyField="staffId" exportName="Staff - Missing details" />
              : <p className="text-xs text-slate-500">Every active staff member has a department, qualification, bank account, PAN and emergency contact.</p>}
          </FormSection>
        </>
      )}
    </div>
  );
};

export default StaffReportPage;
