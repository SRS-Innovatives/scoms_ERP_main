import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, Send, CalendarX, Wallet, TrendingDown } from 'lucide-react';
import DataTable from '../../components/common/DataTable';
import ErrorState from '../../components/common/ErrorState';
import apiCall from '../../services/api';
import { useNotification } from '../../context/NotificationContext';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const who = (row) => (
  <div>
    <p className="font-semibold text-slate-800 dark:text-slate-100">{row.name}</p>
    <p className="text-[11px] text-slate-400">{row.admissionNumber}</p>
  </div>
);
const studentCol = { header: 'Student', key: 'name', render: (_v, row) => who(row), exportValue: (r) => r.name };
const classCol = { header: 'Class', key: 'className' };

const Tile = ({ icon: Icon, tone, count, label, hint }) => (
  <div className={`rounded-xl border p-4 ${tone}`}>
    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide"><Icon className="h-4 w-4" /> {label}</div>
    <p className="mt-2 text-3xl font-bold tabular-nums">{count}</p>
    <p className="mt-0.5 text-[11px] opacity-80">{hint}</p>
  </div>
);

export const NeedsAttentionPage = () => {
  const { notifySuccess, notifyError, notifyInfo } = useNotification();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [sending, setSending] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    apiCall('/reports/needs-attention')
      .then((res) => setData(res.data))
      .catch((err) => { notifyError(`Failed to load: ${err.message}`); setError(true); })
      .finally(() => setLoading(false));
  }, [notifyError]);
  useEffect(() => { load(); }, [load]);

  const sendNow = async () => {
    setSending(true);
    try {
      const res = await apiCall('/reports/needs-attention/send', { method: 'POST' });
      (res.data.admins || res.data.teachers ? notifySuccess : notifyInfo)(res.message);
    } catch (err) { notifyError(err.message); } finally { setSending(false); }
  };

  const L = data?.limits || {};
  const attendanceCols = [studentCol, classCol,
    { header: 'Attendance', key: 'percent', render: (v, r) => <span className="font-bold text-danger-600">{v}% <span className="font-normal text-slate-400">({r.attended}/{r.total})</span></span>, exportValue: (r) => `${r.percent}%` }];
  const feeCols = [studentCol, classCol,
    { header: 'Overdue amount', key: 'overdue', render: (v) => <span className="font-bold text-danger-600">{inr(v)}</span>, exportValue: (r) => r.overdue },
    { header: 'Overdue for', key: 'overdueDays', render: (v) => `${v} day${v === 1 ? '' : 's'}`, exportValue: (r) => `${r.overdueDays} days` }];
  const marksCols = [studentCol, classCol,
    { header: 'Average', key: 'averagePercent', render: (v) => <span className="font-bold text-danger-600">{v}%</span>, exportValue: (r) => `${r.averagePercent}%` },
    { header: 'Failed subjects', key: 'failedSubjects', render: (v) => (v.length ? v.join(', ') : '—'), exportValue: (r) => r.failedSubjects.join(', ') }];

  const section = (title, count, list, cols, name, empty) => (
    <section className="space-y-2">
      <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">{title} <span className="font-normal text-slate-400">({count})</span></h2>
      {list.length === 0 ? (
        <p className="rounded-xl border border-dashed border-success-200 bg-success-50/50 p-4 text-xs text-success-700 dark:border-success-900 dark:bg-success-950/20 dark:text-success-300">{empty}</p>
      ) : (
        <>
          <DataTable columns={cols} data={list} keyField="studentId" exportName={name} pageSize={10} />
          {count > list.length && <p className="text-[11px] text-slate-400">Showing the {list.length} most serious of {count}.</p>}
        </>
      )}
    </section>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Needs Attention</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Students who need someone to act. A summary reaches admins and class teachers every Monday morning.
          </p>
        </div>
        <button onClick={sendNow} disabled={sending || loading} className="no-print inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50">
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send this week's summary now
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-7 w-7 animate-spin text-brand-600" /></div>
      ) : error || !data ? (
        <ErrorState onRetry={load} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Tile icon={CalendarX} tone="border-warning-200 bg-warning-50 text-warning-800 dark:border-warning-900 dark:bg-warning-950/30 dark:text-warning-300" count={data.counts.attendance} label="Low attendance" hint={`under ${L.attendancePercent}% in the last ${L.attendanceDays} days`} />
            <Tile icon={Wallet} tone="border-danger-200 bg-danger-50 text-danger-800 dark:border-danger-900 dark:bg-danger-950/30 dark:text-danger-300" count={data.counts.fees} label="Overdue fees" hint={`${inr(data.totalFeeOverdue)} past due date`} />
            <Tile icon={TrendingDown} tone="border-brand-200 bg-brand-50 text-brand-800 dark:border-brand-900 dark:bg-brand-950/30 dark:text-brand-300" count={data.counts.marks} label="Low marks" hint={`${L.marksFailedSubjects}+ subjects failed or under ${L.marksAveragePercent}%, last ${L.marksDays} days`} />
          </div>
          {section('Low attendance', data.counts.attendance, data.attendance, attendanceCols, 'Low Attendance', 'Nobody is below the attendance limit.')}
          {section('Overdue fees', data.counts.fees, data.fees, feeCols, 'Overdue Fees', 'No overdue fees.')}
          {section('Low marks', data.counts.marks, data.marks, marksCols, 'Low Marks', 'No one is struggling in recent exams.')}
        </>
      )}
    </div>
  );
};

export default NeedsAttentionPage;
