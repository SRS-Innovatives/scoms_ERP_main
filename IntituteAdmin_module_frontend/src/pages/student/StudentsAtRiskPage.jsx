import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Eye, Loader2, MessageSquare, RefreshCw, Settings, X, CalendarClock, UserRound } from 'lucide-react';
import DataTable from '../../components/common/DataTable';
import ErrorState from '../../components/common/ErrorState';
import apiCall from '../../services/api';
import { useNotification } from '../../context/NotificationContext';

const LEVEL = {
  AT_RISK: { label: 'At risk', cls: 'bg-danger-100 text-danger-700 dark:bg-danger-900/40 dark:text-danger-300', dot: 'bg-danger-500' },
  WATCH: { label: 'Watch', cls: 'bg-warning-100 text-warning-800 dark:bg-warning-900/40 dark:text-warning-300', dot: 'bg-warning-500' },
  OK: { label: 'OK', cls: 'bg-success-100 text-success-700 dark:bg-success-900/40 dark:text-success-300', dot: 'bg-success-500' },
};
const SIGNAL = { ATTENDANCE: 'Attendance', MARKS: 'Marks', HOMEWORK: 'Homework', DISCIPLINE: 'Discipline', FEES: 'Fees' };
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const fmtTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'never');
const Level = ({ level, score }) => (
  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${LEVEL[level]?.cls || ''}`}>
    <span className={`h-1.5 w-1.5 rounded-full ${LEVEL[level]?.dot || ''}`} />{LEVEL[level]?.label || level}{score != null ? ` · ${score}` : ''}
  </span>
);
const sel = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900';
const input = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900';

/** "Students at risk" — the daily early-warning list (shared/students/earlyWarning.js). */
export const StudentsAtRiskPage = () => {
  const { notifySuccess, notifyError } = useNotification();
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [level, setLevel] = useState('FLAGGED');
  const [cls, setCls] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [followUpDue, setFollowUpDue] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null);
  const [showSettings, setShowSettings] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    const p = new URLSearchParams();
    if (level !== 'FLAGGED') p.set('level', level);
    if (search) p.set('q', search);
    if (followUpDue) p.set('followUpDue', 'true');
    apiCall(`/students/early-warning?${p}`)
      .then((r) => { setData(r.data); setError(false); })
      .catch((e) => { setError(true); notifyError(e.message); })
      .finally(() => setLoading(false));
  }, [level, search, followUpDue, notifyError]);
  useEffect(() => { load(); }, [load]);

  const classes = useMemo(() => [...new Set((data?.items || []).map((i) => i.className))].sort(), [data]);
  const rows = useMemo(() => (data?.items || []).filter((i) => !cls || i.className === cls), [data, cls]);
  const dueCount = (data?.items || []).filter((i) => i.followUpAt && new Date(i.followUpAt) <= new Date()).length;

  const recalc = async () => {
    setBusy(true);
    try { const r = await apiCall('/students/early-warning/recalculate', { method: 'POST' }); notifySuccess(r.message); load(); }
    catch (e) { notifyError(e.message); }
    finally { setBusy(false); }
  };

  const columns = [
    { header: 'Student', key: 'name', render: (_v, r) => (<div><p className="font-semibold text-slate-800 dark:text-slate-100">{r.name}</p><p className="text-[11px] text-slate-400">{r.admissionNumber}</p></div>), exportValue: (r) => `${r.name} (${r.admissionNumber})` },
    { header: 'Class', key: 'className' },
    { header: 'Level', key: 'level', render: (_v, r) => <Level level={r.level} score={r.score} />, exportValue: (r) => `${LEVEL[r.level]?.label} (${r.score})` },
    {
      header: 'Why', key: 'reasons',
      render: (_v, r) => (<ul className="max-w-md space-y-0.5 text-xs text-slate-600 dark:text-slate-300">{r.reasons.slice(0, 3).map((x) => <li key={x.text}>• {x.text}</li>)}{r.reasons.length > 3 && <li className="text-slate-400">+{r.reasons.length - 3} more</li>}</ul>),
      exportValue: (r) => r.reasons.map((x) => x.text).join('; '),
    },
    { header: 'Last action', key: 'lastAction', render: (_v, r) => (r.lastAction ? <div className="text-xs"><p className="font-medium">{r.lastAction.label}</p><p className="text-slate-400">{fmtDate(r.lastAction.at)} · {r.lastAction.by}</p></div> : <span className="text-xs text-slate-400">None yet</span>), exportValue: (r) => (r.lastAction ? `${r.lastAction.label} ${fmtDate(r.lastAction.at)}` : '') },
    { header: 'Follow-up', key: 'followUpAt', render: (v) => (v ? <span className={`text-xs font-medium ${new Date(v) <= new Date() ? 'text-danger-600' : 'text-slate-600'}`}>{fmtDate(v)}</span> : <span className="text-xs text-slate-400">—</span>), exportValue: (r) => fmtDate(r.followUpAt) },
    { header: '', key: 'open', exportable: false, render: (_v, r) => <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(r.studentId); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-brand-600 hover:bg-brand-50 dark:border-slate-700"><Eye className="h-3.5 w-3.5" /> Open</button> },
  ];

  if (error && !data) return <ErrorState onRetry={load} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900 dark:text-white"><AlertTriangle className="h-6 w-6 text-danger-500" /> Students at Risk</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">Checked every night from attendance, marks, homework, discipline and overdue fees. Teachers see their own class without fee information. Parents are never told automatically — open a student to record what was done or send a message.</p>
          <p className="mt-1 text-xs text-slate-400">Last calculated: {fmtTime(data?.lastRunAt)}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setShowSettings(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"><Settings className="h-4 w-4" /> Settings</button>
          <button type="button" onClick={recalc} disabled={busy} className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Recalculate now</button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <button type="button" onClick={() => { setLevel('AT_RISK'); setFollowUpDue(false); }} className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-left text-danger-800 dark:border-danger-900 dark:bg-danger-950/30 dark:text-danger-200"><p className="text-xs font-bold uppercase">At risk</p><p className="mt-1 text-3xl font-bold tabular-nums">{data?.summary?.AT_RISK ?? '…'}</p></button>
        <button type="button" onClick={() => { setLevel('WATCH'); setFollowUpDue(false); }} className="rounded-xl border border-warning-200 bg-warning-50 p-4 text-left text-warning-800 dark:border-warning-900 dark:bg-warning-950/30 dark:text-warning-200"><p className="text-xs font-bold uppercase">Watch</p><p className="mt-1 text-3xl font-bold tabular-nums">{data?.summary?.WATCH ?? '…'}</p></button>
        <button type="button" onClick={() => setFollowUpDue(true)} className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-left text-brand-800 dark:border-brand-900 dark:bg-brand-950/30 dark:text-brand-200"><p className="text-xs font-bold uppercase">Follow-up due</p><p className="mt-1 text-3xl font-bold tabular-nums">{followUpDue ? rows.length : dueCount}</p></button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {[['FLAGGED', 'All flagged'], ['AT_RISK', 'At risk'], ['WATCH', 'Watch']].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setLevel(k)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${level === k ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'}`}>{l}</button>
        ))}
        <label className="ml-1 inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300"><input type="checkbox" checked={followUpDue} onChange={(e) => setFollowUpDue(e.target.checked)} /> Follow-up due</label>
        <select aria-label="Class" value={cls} onChange={(e) => setCls(e.target.value)} className={sel}><option value="">All classes</option>{classes.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        <form onSubmit={(e) => { e.preventDefault(); setSearch(q.trim()); }} className="flex gap-1">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or admission no." className={`${sel} w-56`} />
          <button type="submit" className="rounded-lg border border-slate-200 px-3 text-xs font-semibold dark:border-slate-700">Search</button>
        </form>
      </div>

      <DataTable columns={columns} data={rows} loading={loading} keyField="studentId" onRowClick={(r) => setOpen(r.studentId)} exportName="Students at Risk" pageSize={25} />
      {!loading && !rows.length && <p className="text-center text-sm text-slate-500">{data?.lastRunAt ? 'No students flagged with these filters.' : 'Not calculated yet — press "Recalculate now".'}</p>}

      {open && <StudentPanel studentId={open} onClose={() => setOpen(null)} onChanged={load} />}
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  );
};

const StudentPanel = ({ studentId, onClose, onChanged }) => {
  const { notifySuccess, notifyError } = useNotification();
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [note, setNote] = useState({ action: 'CALLED_PARENT', note: '', followUpAt: '' });
  const [msg, setMsg] = useState({ message: '', sms: false });
  const [saving, setSaving] = useState('');
  const load = useCallback(() => apiCall(`/students/early-warning/${studentId}`).then((r) => setD(r.data)).catch((e) => notifyError(e.message)), [studentId, notifyError]);
  useEffect(() => { load(); }, [load]);

  const saveNote = async (e) => {
    e.preventDefault();
    setSaving('note');
    try {
      await apiCall(`/students/early-warning/${studentId}/notes`, { method: 'POST', body: { ...note, followUpAt: note.followUpAt || null } });
      notifySuccess('Saved'); setNote({ action: 'CALLED_PARENT', note: '', followUpAt: '' }); load(); onChanged();
    } catch (err) { notifyError(err.message); } finally { setSaving(''); }
  };
  const send = async (e) => {
    e.preventDefault();
    setSaving('msg');
    try {
      const r = await apiCall(`/students/early-warning/${studentId}/message`, { method: 'POST', body: msg });
      notifySuccess(r.message); setMsg({ message: '', sms: false }); load(); onChanged();
    } catch (err) { notifyError(err.message); } finally { setSaving(''); }
  };

  const r = d?.risk;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" onClick={onClose} role="presentation">
      <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-2xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Student early warning">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{r?.name || 'Student'}</h2>
            <p className="text-xs text-slate-500">{r ? `${r.admissionNumber} · ${r.className}` : ''}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-5 w-5" /></button>
        </div>
        {!d ? <Loader2 className="mx-auto mt-10 h-6 w-6 animate-spin text-brand-600" /> : (
          <div className="mt-5 space-y-6">
            {r ? (
              <section>
                <div className="flex items-center gap-2"><Level level={r.level} score={r.score} /><span className="text-xs text-slate-400">since {fmtDate(r.levelSince)}</span></div>
                <ul className="mt-3 space-y-1.5">{r.reasons.map((x) => <li key={x.text} className="flex gap-2 text-sm"><span className="w-24 shrink-0 text-xs font-semibold uppercase text-slate-400">{SIGNAL[x.signal] || x.signal}</span><span className="text-slate-700 dark:text-slate-200">{x.text} <span className="text-xs text-slate-400">+{x.points}</span></span></li>)}</ul>
                {r.history?.length > 1 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">{r.history.map((h) => <span key={h.d} title={`${h.d}: ${h.s}`} className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${LEVEL[h.l]?.cls}`}>{h.d.slice(5)} · {h.s}</span>)}</div>
                )}
              </section>
            ) : <p className="text-sm text-slate-500">This student is not flagged.</p>}

            <button type="button" onClick={() => navigate(`/admin/student/profile?id=${studentId}`)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600"><UserRound className="h-4 w-4" /> Open student profile</button>

            <section>
              <h3 className="mb-2 text-sm font-bold text-slate-800 dark:text-slate-100">What was done</h3>
              <form onSubmit={saveNote} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="grid gap-2 sm:grid-cols-2">
                  <select aria-label="Action" value={note.action} onChange={(e) => setNote({ ...note, action: e.target.value })} className={input}>{d.actions.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</select>
                  <label className="flex items-center gap-2 text-xs text-slate-500"><CalendarClock className="h-4 w-4" /> Follow up on<input type="date" aria-label="Follow-up date" value={note.followUpAt} onChange={(e) => setNote({ ...note, followUpAt: e.target.value })} className={`${input} py-1.5`} /></label>
                </div>
                <textarea aria-label="Note" rows={2} value={note.note} onChange={(e) => setNote({ ...note, note: e.target.value })} placeholder="What happened / what was agreed" className={input} />
                <button type="submit" disabled={saving === 'note'} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60 dark:bg-white dark:text-slate-900">Save</button>
              </form>
            </section>

            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-slate-800 dark:text-slate-100"><MessageSquare className="h-4 w-4" /> Message the parents</h3>
              {d.parents.length ? (
                <form onSubmit={send} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <p className="text-xs text-slate-500">To: {d.parents.map((p) => p.name).join(', ')}</p>
                  <textarea aria-label="Message" rows={3} maxLength={500} value={msg.message} onChange={(e) => setMsg({ ...msg, message: e.target.value })} placeholder="e.g. Please meet the class teacher on Monday at 10 AM." className={input} />
                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300"><input type="checkbox" checked={msg.sms} onChange={(e) => setMsg({ ...msg, sms: e.target.checked })} disabled={!d.parents.some((p) => p.hasPhone)} /> Also send by SMS (uses SMS credits; first 300 characters)</label>
                  <button type="submit" disabled={saving === 'msg'} className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60">Send</button>
                </form>
              ) : <p className="text-xs text-slate-500">No parent is linked to this student.</p>}
            </section>

            <section>
              <h3 className="mb-2 text-sm font-bold text-slate-800 dark:text-slate-100">History</h3>
              {d.notes.length ? (
                <ol className="space-y-2">{d.notes.map((n) => <li key={n.id} className="rounded-lg bg-slate-50 p-2.5 text-sm dark:bg-slate-800/60"><p className="font-semibold">{n.label}{n.followUpAt ? <span className="ml-2 text-xs font-normal text-slate-500">follow up {fmtDate(n.followUpAt)}</span> : null}</p>{n.note && <p className="mt-0.5 whitespace-pre-line text-slate-600 dark:text-slate-300">{n.note}</p>}<p className="mt-1 text-[11px] text-slate-400">{fmtTime(n.at)} · {n.by}</p></li>)}</ol>
              ) : <p className="text-xs text-slate-500">Nothing recorded yet.</p>}
            </section>
          </div>
        )}
      </div>
    </div>
  );
};

const SettingsModal = ({ onClose }) => {
  const { notifySuccess, notifyError } = useNotification();
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { apiCall('/students/early-warning/settings').then((r) => setS(r.data)).catch((e) => notifyError(e.message)); }, [notifyError]);
  const set = (sig, key, v) => setS((cur) => ({ ...cur, [sig]: { ...cur[sig], [key]: v } }));
  const num = (sig, key, label, suffix) => (
    <label className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">{label}
      <span className="flex items-center gap-1"><input type="number" aria-label={label} value={sig ? s[sig][key] : s[key]} onChange={(e) => (sig ? set(sig, key, e.target.value) : setS({ ...s, [key]: e.target.value }))} className={`${input} w-20 py-1`} />{suffix}</span>
    </label>
  );
  const save = async () => {
    setSaving(true);
    try { const r = await apiCall('/students/early-warning/settings', { method: 'PUT', body: s }); notifySuccess(r.message); onClose(); }
    catch (e) { notifyError(e.message); } finally { setSaving(false); }
  };
  const block = (sig, title, children) => (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={s[sig].on} onChange={(e) => set(sig, 'on', e.target.checked)} /> {title}</label>
      {s[sig].on && <div className="mt-2 space-y-1.5">{children}</div>}
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" role="presentation" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900" role="dialog" aria-label="Early-warning settings" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold">Early-warning settings</h2><button type="button" onClick={onClose} aria-label="Close"><X className="h-5 w-5" /></button></div>
        {!s ? <Loader2 className="mx-auto h-6 w-6 animate-spin" /> : (
          <div className="space-y-3">
            <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              {num(null, 'watchScore', '"Watch" from', 'points')}
              {num(null, 'riskScore', '"At risk" from', 'points')}
            </div>
            {block('attendance', 'Attendance', <>
              {num('attendance', 'days', 'Look at the last', 'days')}
              {num('attendance', 'watchPct', 'Watch below (+20)', '%')}
              {num('attendance', 'riskPct', 'At risk below (+40)', '%')}
              {num('attendance', 'dropPct', 'Fall of (+10)', 'points')}
            </>)}
            {block('marks', 'Marks (latest exam)', <>
              <p className="text-[11px] text-slate-500">1 failed subject +15 · 2 or more +40</p>
              {num('marks', 'lowAvgPct', 'Average below (+15)', '%')}
              {num('marks', 'dropPct', 'Average fall of (+15)', 'points')}
            </>)}
            {block('homework', 'Homework', <>
              {num('homework', 'days', 'Look at the last', 'days')}
              {num('homework', 'missing', 'Not submitted (+15)', 'or more')}
            </>)}
            {block('discipline', 'Discipline', <>
              <p className="text-[11px] text-slate-500">A major / severe incident +20 · 2 minor ones +10</p>
              {num('discipline', 'days', 'Look at the last', 'days')}
            </>)}
            {block('fees', 'Overdue fees (Institute Admin only)', <>
              {num('fees', 'overdueDays', 'Overdue for (+10)', 'days')}
            </>)}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700">Cancel</button>
              <button type="button" onClick={save} disabled={saving} className="rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">Save</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default StudentsAtRiskPage;
