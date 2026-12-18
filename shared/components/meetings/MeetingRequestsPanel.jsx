import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, CalendarClock, Check, X, MessageSquare, Phone, User } from 'lucide-react';

/**
 * Parents' meeting requests — the "Requests" tab of the Online Meetings board (Staff portal: requests sent to
 * this teacher; Institute Admin: every request of the school). Accept one of the parent's times (or another
 * time) → a normal one-parent meeting is scheduled; or decline with a short reason. The parent is told either way.
 * The server (shared/meetings/meetingRequestService.js) checks every rule again.
 *
 * props:
 *   api       { requests(), acceptRequest(id, body), declineRequest(id, reason),
 *               requestSettings?(), saveRequestSettings?(on) }   — the settings pair only on the admin portal
 *   notify    { success(msg, title), error(msg, title) }
 *   showTeacher  show who the request was sent to (admin)
 *   onChanged    called after an accept / decline (the meetings list and the badge reload)
 */
const fmt = (d) => new Date(d).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const localInput = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
const field = 'w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl';
const STATUS = {
  WAITING: ['Waiting', 'bg-warning-50 text-warning-700 dark:bg-warning-950 dark:text-warning-300'],
  ACCEPTED: ['Accepted', 'bg-success-50 text-success-700 dark:bg-success-950 dark:text-success-300'],
  DECLINED: ['Declined', 'bg-danger-50 text-danger-700 dark:bg-danger-950 dark:text-danger-300'],
  CANCELLED: ['Cancelled by parent', 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'],
  EXPIRED: ['Expired', 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'],
};

export function MeetingRequestsPanel({ api, notify, showTeacher = false, onChanged }) {
  const [data, setData] = useState(null);
  const [enabled, setEnabled] = useState(null); // admin: the school switch
  const [accepting, setAccepting] = useState(null); // { r, slot, when, durationMins, provider, externalUrl }
  const [declining, setDeclining] = useState(null); // { r, reason }
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    api.requests().then((res) => setData(res.data)).catch((e) => { notify.error(e.message || 'Could not load requests', 'Load Failed'); setData({ waiting: [], answered: [] }); });
  }, [api, notify]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (api.requestSettings) api.requestSettings().then((r) => setEnabled(r.data.parentMeetingRequests)).catch(() => {});
  }, [api]);

  const toggle = async () => {
    const next = !enabled;
    setEnabled(next);
    try { await api.saveRequestSettings(next); notify.success(next ? 'Parents can now ask for meetings' : 'Parents can no longer ask for meetings', 'Saved'); } catch (err) { setEnabled(!next); notify.error(err.message || 'Could not save', 'Not saved'); }
  };

  const done = () => { setAccepting(null); setDeclining(null); load(); onChanged?.(); };

  const accept = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const a = accepting;
      const body = { durationMins: Number(a.durationMins), provider: a.provider, externalUrl: a.provider === 'LINK' ? a.externalUrl : undefined };
      if (a.slot === 'other') body.scheduledAt = new Date(a.when).toISOString(); else body.slot = a.slot;
      const res = await api.acceptRequest(a.r.id, body);
      notify.success(res.message || 'Accepted — the meeting is scheduled', 'Accepted');
      done();
    } catch (err) { notify.error(err.message || 'Could not accept', 'Not saved'); } finally { setSaving(false); }
  };

  const decline = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.declineRequest(declining.r.id, declining.reason);
      notify.success(res.message || 'Declined — the parent has been told', 'Declined');
      done();
    } catch (err) { notify.error(err.message || 'Could not decline', 'Not saved'); } finally { setSaving(false); }
  };

  if (!data) return <div className="flex justify-center py-16"><Loader2 className="w-7 h-7 animate-spin text-brand-600" /></div>;

  const Card = ({ r }) => (
    <div className="glass-card p-4 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-bold text-sm text-slate-900 dark:text-slate-100">{r.student.name} <span className="font-normal text-slate-500">· {r.student.className}{r.student.rollNumber ? ` · Roll ${r.student.rollNumber}` : ''}</span></p>
          <p className="text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex items-center gap-1"><User className="w-3 h-3" /> {r.parent?.name}</span>
            {r.parent?.phone && <span className="flex items-center gap-1"><Phone className="w-3 h-3" /> {r.parent.phone}</span>}
            {showTeacher && <span>To: <b>{r.teacher.name}</b></span>}
            <span>Asked {fmt(r.createdAt)}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 dark:bg-purple-950 dark:text-purple-300">{r.topicLabel}</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span>
        </div>
      </div>
      {r.message && <p className="flex gap-1.5 text-slate-700 dark:text-slate-300"><MessageSquare className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400" /> {r.message}</p>}
      {r.status === 'WAITING' && (
        <p className="flex flex-wrap items-center gap-1.5 text-slate-600 dark:text-slate-300"><CalendarClock className="w-3.5 h-3.5 text-slate-400" /> Times that suit the parent: {r.preferredTimes.map((t) => <span key={t} className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold">{fmt(t)}</span>)}</p>
      )}
      {r.status === 'ACCEPTED' && r.meeting && <p className="text-success-700 dark:text-success-300 font-semibold">Meeting on {fmt(r.meeting.scheduledAt)} · {r.meeting.durationMins} min{r.meeting.status === 'CANCELLED' ? ' (cancelled later)' : ''}</p>}
      {r.status === 'DECLINED' && r.reason && <p className="text-danger-600">Reason: {r.reason}</p>}
      {r.status === 'WAITING' && (
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={() => setDeclining({ r, reason: '' })} className="flex items-center gap-1 px-3 py-1.5 font-semibold text-danger-600 bg-danger-50 dark:bg-danger-950 rounded-lg"><X className="w-3.5 h-3.5" /> Decline</button>
          <button type="button" onClick={() => setAccepting({ r, slot: 1, when: localInput(r.preferredTimes[0]), durationMins: 20, provider: 'JITSI', externalUrl: '' })} className="flex items-center gap-1 px-3 py-1.5 font-bold text-white bg-success-600 hover:bg-success-700 rounded-lg"><Check className="w-3.5 h-3.5" /> Accept</button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      {enabled !== null && (
        <label className="glass-card p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs cursor-pointer">
          <span><b className="text-slate-900 dark:text-white">Parents can request meetings</b><br /><span className="text-slate-500">Parents ask a teacher of their child's class from the app or portal; the teacher accepts or declines.</span></span>
          <input type="checkbox" checked={enabled} onChange={toggle} className="w-5 h-5 accent-brand-600" />
        </label>
      )}
      <section className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Waiting for an answer ({data.waiting.length})</h2>
        {data.waiting.length ? data.waiting.map((r) => <Card key={r.id} r={r} />) : <div className="glass-card p-6 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">No requests waiting. When a parent asks for a meeting you'll get a notification.</div>}
      </section>
      {data.answered.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Recent</h2>
          {data.answered.map((r) => <Card key={r.id} r={r} />)}
        </section>
      )}

      {accepting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60" role="dialog" aria-modal="true">
          <form onSubmit={accept} className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Accept — meeting about {accepting.r.student.name}</h3>
            <div className="space-y-1.5">
              <span className="font-semibold">When</span>
              {accepting.r.preferredTimes.map((t, i) => (
                <label key={t} className="flex items-center gap-2"><input type="radio" checked={accepting.slot === i + 1} onChange={() => setAccepting((a) => ({ ...a, slot: i + 1 }))} /> {fmt(t)} <span className="text-slate-400">(parent's choice {i + 1})</span></label>
              ))}
              <label className="flex items-center gap-2"><input type="radio" checked={accepting.slot === 'other'} onChange={() => setAccepting((a) => ({ ...a, slot: 'other' }))} /> Another time</label>
              {accepting.slot === 'other' && <input required type="datetime-local" value={accepting.when} onChange={(e) => setAccepting((a) => ({ ...a, when: e.target.value }))} className={field} />}
            </div>
            <label className="block"><span className="font-semibold">Length</span>
              <select value={accepting.durationMins} onChange={(e) => setAccepting((a) => ({ ...a, durationMins: e.target.value }))} className={`${field} mt-1`}>{[10, 15, 20, 30, 45, 60].map((n) => <option key={n} value={n}>{n} minutes</option>)}</select>
            </label>
            <div className="space-y-1.5">
              <span className="font-semibold">Video</span>
              <label className="flex items-center gap-2"><input type="radio" checked={accepting.provider === 'JITSI'} onChange={() => setAccepting((a) => ({ ...a, provider: 'JITSI' }))} /> Free Jitsi room (made for you)</label>
              <label className="flex items-center gap-2"><input type="radio" checked={accepting.provider === 'LINK'} onChange={() => setAccepting((a) => ({ ...a, provider: 'LINK' }))} /> My own Google Meet / Zoom / Teams link</label>
              {accepting.provider === 'LINK' && <input required type="url" value={accepting.externalUrl} onChange={(e) => setAccepting((a) => ({ ...a, externalUrl: e.target.value }))} placeholder="https://meet.google.com/…" className={field} />}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setAccepting(null)} className="px-4 py-2 font-semibold bg-slate-100 dark:bg-slate-800 rounded-xl">Close</button>
              <button type="submit" disabled={saving} className="flex items-center gap-1.5 px-4 py-2 font-bold text-white bg-success-600 hover:bg-success-700 rounded-xl disabled:opacity-50">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Accept & tell the parent</button>
            </div>
          </form>
        </div>
      )}

      {declining && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60" role="dialog" aria-modal="true">
          <form onSubmit={decline} className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Decline — {declining.r.student.name}</h3>
            <label className="block"><span className="font-semibold">Reason (the parent will see it)</span>
              <textarea required minLength={3} maxLength={300} rows={3} value={declining.reason} onChange={(e) => setDeclining((d) => ({ ...d, reason: e.target.value }))} placeholder="e.g. Please meet me at school on Monday at 3 pm" className={`${field} mt-1`} />
            </label>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setDeclining(null)} className="px-4 py-2 font-semibold bg-slate-100 dark:bg-slate-800 rounded-xl">Close</button>
              <button type="submit" disabled={saving} className="flex items-center gap-1.5 px-4 py-2 font-bold text-white bg-danger-600 hover:bg-danger-700 rounded-xl disabled:opacity-50">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Decline & tell the parent</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default MeetingRequestsPanel;
