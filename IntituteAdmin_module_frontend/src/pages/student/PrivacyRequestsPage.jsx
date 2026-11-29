import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Loader2, AlertTriangle } from 'lucide-react';
import apiCall from '../../services/api';
import ErrorState from '../../components/common/ErrorState';
import { useNotification } from '../../context/NotificationContext';

const STATUS = { OPEN: { label: 'Open', cls: 'bg-warning-100 text-warning-800' }, IN_PROGRESS: { label: 'In progress', cls: 'bg-info-100 text-info-800' }, DONE: { label: 'Done', cls: 'bg-success-100 text-success-700' }, REJECTED: { label: 'Answered (not done)', cls: 'bg-slate-200 text-slate-700' } };
const date = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/**
 * DPDP Act: families' requests to correct or delete their data — answer within 30 days. Also how many students'
 * parents have accepted the current privacy notice.
 */
export const PrivacyRequestsPage = () => {
  const { notifySuccess, notifyError } = useNotification();
  const [rows, setRows] = useState(null);
  const [summary, setSummary] = useState(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState(null);
  const [answer, setAnswer] = useState({ status: 'DONE', response: '' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    apiCall(`/privacy/requests${filter ? `?status=${filter}` : ''}`).then((r) => { setRows(r.data); setFailed(false); }).catch((e) => { setFailed(true); notifyError(e.message); });
    apiCall('/privacy/consent-summary').then((r) => setSummary(r.data)).catch(() => {});
  }, [filter, notifyError]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      await apiCall(`/privacy/requests/${open.id}`, { method: 'PATCH', body: answer });
      notifySuccess(['DONE', 'REJECTED'].includes(answer.status) ? 'Answered — the family has been told' : 'Saved');
      setOpen(null);
      load();
    } catch (e) { notifyError(e.message); } finally { setSaving(false); }
  };

  if (failed && !rows) return <ErrorState onRetry={load} />;
  if (!rows) return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-brand-600" /></div>;
  const overdue = rows.filter((r) => r.overdue).length;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-white"><ShieldCheck className="h-6 w-6 text-success-600" /> Privacy Requests</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">Students and parents can ask to correct or delete their personal data (Digital Personal Data Protection Act). Answer each request within 30 days — the family is told when you close it.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><p className="text-xs font-bold uppercase text-slate-500">Open requests</p><p className="mt-1 text-3xl font-bold">{rows.filter((r) => ['OPEN', 'IN_PROGRESS'].includes(r.status)).length}</p></div>
        <div className={`rounded-xl border p-4 ${overdue ? 'border-danger-200 bg-danger-50 text-danger-800' : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'}`}><p className="text-xs font-bold uppercase">Past 30 days</p><p className="mt-1 text-3xl font-bold">{overdue}</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-bold uppercase text-slate-500">Privacy notice accepted</p>
          <p className="mt-1 text-3xl font-bold">{summary ? `${summary.studentsWithParentConsent} / ${summary.students}` : '…'}</p>
          <p className="text-[11px] text-slate-400">students whose parent accepted (version {summary?.noticeVersion || '—'})</p>
        </div>
      </div>

      <div className="flex gap-2">
        {[['', 'All'], ['OPEN', 'Open'], ['IN_PROGRESS', 'In progress'], ['DONE', 'Done']].map(([k, l]) => (
          <button key={k || 'all'} type="button" onClick={() => setFilter(k)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${filter === k ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'}`}>{l}</button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500 dark:border-slate-800">No requests.</p>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.id} className={`rounded-2xl border bg-white p-4 dark:bg-slate-900 ${r.overdue ? 'border-danger-300' : 'border-slate-200 dark:border-slate-800'}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{r.type === 'DELETION' ? 'Delete information' : 'Correct information'}{r.student ? ` — ${r.student}` : ''}</p>
                  <p className="text-xs text-slate-500">{r.requester} · received {date(r.createdAt)} · answer by <span className={r.overdue ? 'font-bold text-danger-600' : ''}>{date(r.dueAt)}</span>{r.overdue && <AlertTriangle className="ml-1 inline h-3.5 w-3.5 text-danger-600" />}</p>
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS[r.status]?.cls}`}>{STATUS[r.status]?.label}</span>
              </div>
              <p className="mt-2 whitespace-pre-line text-sm text-slate-700 dark:text-slate-200">{r.details}</p>
              {r.response && <p className="mt-2 text-sm text-success-700 dark:text-success-400">Answer: {r.response}</p>}
              {['OPEN', 'IN_PROGRESS'].includes(r.status) && (open?.id === r.id ? (
                <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                  <select aria-label="Status" value={answer.status} onChange={(e) => setAnswer({ ...answer, status: e.target.value })} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900">
                    <option value="IN_PROGRESS">In progress</option><option value="DONE">Done</option><option value="REJECTED">Cannot be done (explain)</option>
                  </select>
                  <textarea aria-label="Answer" rows={2} value={answer.response} onChange={(e) => setAnswer({ ...answer, response: e.target.value })} placeholder="What was done — or why it cannot be done (e.g. the law requires keeping the admission register)" className="w-full rounded-lg border border-slate-200 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900" />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setOpen(null)} className="px-3 py-1.5 text-sm">Cancel</button>
                    <button type="button" onClick={save} disabled={saving} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-60">Save</button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => { setOpen(r); setAnswer({ status: 'DONE', response: '' }); }} className="mt-3 text-sm font-semibold text-brand-600 hover:underline">Answer</button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default PrivacyRequestsPage;
