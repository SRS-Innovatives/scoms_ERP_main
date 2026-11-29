import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, Loader2, MessageSquare, X } from 'lucide-react';
import apiCall from '../../services/api';
import ErrorState from '../../components/common/ErrorState';
import { useNotification } from '../../context/NotificationContext';

const LEVEL = {
  AT_RISK: { label: 'At risk', cls: 'bg-danger-100 text-danger-700 dark:bg-danger-900/40 dark:text-danger-300' },
  WATCH: { label: 'Watch', cls: 'bg-warning-100 text-warning-800 dark:bg-warning-900/40 dark:text-warning-300' },
  OK: { label: 'OK', cls: 'bg-success-100 text-success-700 dark:bg-success-900/40 dark:text-success-300' },
};
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—');
const fmtTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'not yet');
const sel = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900';
const input = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900';

/**
 * Students at risk (early warning) — class teachers see their own class, Principal / VP the whole school.
 * No fee information here (Institute Admin only). Record what was done; message the parents in the app.
 */
export const StudentsAtRiskPage = () => {
  const { error: showError } = useNotification();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [level, setLevel] = useState('');
  const [cls, setCls] = useState('');
  const [open, setOpen] = useState(null);

  const load = useCallback(() => {
    apiCall(`/early-warning${level ? `?level=${level}` : ''}`)
      .then((r) => { setData(r.data); setFailed(false); })
      .catch((e) => { setFailed(true); showError(e.message); });
  }, [level, showError]);
  useEffect(() => { load(); }, [load]);

  const classes = useMemo(() => [...new Set((data?.items || []).map((i) => i.className))].sort(), [data]);
  const rows = (data?.items || []).filter((i) => !cls || i.className === cls);

  if (failed && !data) return <ErrorState onRetry={load} />;
  if (!data) return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-brand-600" /></div>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-white"><AlertTriangle className="h-6 w-6 text-danger-500" /> Students at Risk</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          {data.wholeSchool ? 'The whole school' : 'Your class'} — checked every night from attendance, marks, homework and discipline. Parents are not told automatically: open a student to record what you did or send the parents a message.
        </p>
        <p className="mt-1 text-xs text-slate-400">Last calculated: {fmtTime(data.lastRunAt)}</p>
      </div>

      {data.notClassTeacher ? (
        <div className="rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500 dark:border-slate-800">This list is for class teachers. You are not the class teacher of any section.</div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {[['', `All flagged (${(data.summary.AT_RISK || 0) + (data.summary.WATCH || 0)})`], ['AT_RISK', `At risk (${data.summary.AT_RISK})`], ['WATCH', `Watch (${data.summary.WATCH})`]].map(([k, l]) => (
              <button key={k || 'all'} type="button" onClick={() => setLevel(k)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${level === k ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'}`}>{l}</button>
            ))}
            {classes.length > 1 && <select aria-label="Class" value={cls} onChange={(e) => setCls(e.target.value)} className={sel}><option value="">All classes</option>{classes.map((c) => <option key={c} value={c}>{c}</option>)}</select>}
          </div>

          {rows.length ? (
            <div className="grid gap-3 md:grid-cols-2">
              {rows.map((r) => (
                <button key={r.studentId} type="button" onClick={() => setOpen(r.studentId)} className="flex flex-col items-stretch justify-start rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-brand-300 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-start justify-between gap-2">
                    <div><p className="font-semibold text-slate-900 dark:text-white">{r.name}</p><p className="text-xs text-slate-500">{r.className}{r.rollNumber ? ` · Roll ${r.rollNumber}` : ''}</p></div>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${LEVEL[r.level]?.cls}`}>{LEVEL[r.level]?.label}</span>
                  </div>
                  <ul className="mt-2 space-y-0.5 text-xs text-slate-600 dark:text-slate-300">{r.reasons.map((x) => <li key={x.text}>• {x.text}</li>)}</ul>
                  <p className="mt-2 text-[11px] text-slate-400">
                    {r.lastAction ? `${r.lastAction.label} · ${fmtDate(r.lastAction.at)}` : 'Nothing recorded yet'}
                    {r.followUpAt ? ` · follow up ${fmtDate(r.followUpAt)}` : ''}
                  </p>
                </button>
              ))}
            </div>
          ) : <div className="rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500 dark:border-slate-800">No students flagged{level ? ' at this level' : ''}. 🎉</div>}
        </>
      )}
      {open && <StudentPanel studentId={open} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
};

const StudentPanel = ({ studentId, onClose, onChanged }) => {
  const { success, error: showError } = useNotification();
  const [d, setD] = useState(null);
  const [note, setNote] = useState({ action: 'CALLED_PARENT', note: '', followUpAt: '' });
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState('');
  const load = useCallback(() => apiCall(`/early-warning/${studentId}`).then((r) => setD(r.data)).catch((e) => showError(e.message)), [studentId, showError]);
  useEffect(() => { load(); }, [load]);

  const saveNote = async (e) => {
    e.preventDefault();
    setSaving('note');
    try { await apiCall(`/early-warning/${studentId}/notes`, { method: 'POST', body: { ...note, followUpAt: note.followUpAt || null } }); success('Saved'); setNote({ action: 'CALLED_PARENT', note: '', followUpAt: '' }); load(); onChanged(); }
    catch (err) { showError(err.message); } finally { setSaving(''); }
  };
  const send = async (e) => {
    e.preventDefault();
    setSaving('msg');
    try { const r = await apiCall(`/early-warning/${studentId}/message`, { method: 'POST', body: { message } }); success(r.message); setMessage(''); load(); onChanged(); }
    catch (err) { showError(err.message); } finally { setSaving(''); }
  };
  const r = d?.risk;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" role="presentation" onClick={onClose}>
      <div className="h-full w-full max-w-lg overflow-y-auto bg-white p-6 shadow-2xl dark:bg-slate-900" role="dialog" aria-label="Student at risk" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div><h2 className="text-lg font-bold text-slate-900 dark:text-white">{r?.name || 'Student'}</h2><p className="text-xs text-slate-500">{r ? `${r.admissionNumber} · ${r.className}` : ''}</p></div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-5 w-5" /></button>
        </div>
        {!d ? <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-brand-600" /> : (
          <div className="mt-5 space-y-6">
            {r && (
              <section>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${LEVEL[r.level]?.cls}`}>{LEVEL[r.level]?.label}</span>
                <span className="ml-2 text-xs text-slate-400">since {fmtDate(r.levelSince)}</span>
                <ul className="mt-3 space-y-1 text-sm text-slate-700 dark:text-slate-200">{r.reasons.map((x) => <li key={x.text}>• {x.text}</li>)}</ul>
              </section>
            )}
            <section>
              <h3 className="mb-2 text-sm font-bold">What I did</h3>
              <form onSubmit={saveNote} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <select aria-label="Action" value={note.action} onChange={(e) => setNote({ ...note, action: e.target.value })} className={input}>{d.actions.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</select>
                <textarea aria-label="Note" rows={2} value={note.note} onChange={(e) => setNote({ ...note, note: e.target.value })} placeholder="What happened / what was agreed" className={input} />
                <label className="flex items-center gap-2 text-xs text-slate-500"><CalendarClock className="h-4 w-4" /> Follow up on <input type="date" aria-label="Follow-up date" value={note.followUpAt} onChange={(e) => setNote({ ...note, followUpAt: e.target.value })} className={`${input} w-auto py-1.5`} /></label>
                <button type="submit" disabled={saving === 'note'} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60 dark:bg-white dark:text-slate-900">Save</button>
              </form>
            </section>
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold"><MessageSquare className="h-4 w-4" /> Message the parents (in the app)</h3>
              {d.parents.some((p) => p.hasApp) ? (
                <form onSubmit={send} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <p className="text-xs text-slate-500">To: {d.parents.map((p) => p.name).join(', ')}</p>
                  <textarea aria-label="Message" rows={3} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. Please meet me on Monday at 10 AM." className={input} />
                  <button type="submit" disabled={saving === 'msg'} className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60">Send</button>
                </form>
              ) : <p className="text-xs text-slate-500">No parent login is linked to this student — please ask the office to contact them.</p>}
            </section>
            <section>
              <h3 className="mb-2 text-sm font-bold">History</h3>
              {d.notes.length ? (
                <ol className="space-y-2">{d.notes.map((n) => <li key={n.id} className="rounded-lg bg-slate-50 p-2.5 text-sm dark:bg-slate-800/60"><p className="font-semibold">{n.label}</p>{n.note && <p className="mt-0.5 whitespace-pre-line text-slate-600 dark:text-slate-300">{n.note}</p>}<p className="mt-1 text-[11px] text-slate-400">{fmtTime(n.at)} · {n.by}</p></li>)}</ol>
              ) : <p className="text-xs text-slate-500">Nothing recorded yet.</p>}
            </section>
          </div>
        )}
      </div>
    </div>
  );
};

export default StudentsAtRiskPage;
