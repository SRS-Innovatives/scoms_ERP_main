import React, { useCallback, useEffect, useState } from 'react';
import { Video, Loader2, CalendarClock, Users, User, ExternalLink, Ban, CheckCircle2, Plus, X, Send, MessageSquare } from 'lucide-react';
import { useStudentAuth } from '../../context/StudentAuthContext';
import PageHeader from '../../components/common/PageHeader';
import { useNotification } from '../../context/NotificationContext';
import meetingService from '../../services/meetingService';
import { MeetingRoom } from '../../../../shared/components/meetings/MeetingRoom';

/**
 * A parent's online meetings with teachers (module `online_meetings`) — every child together: whole-class
 * meetings of their classes and one-parent meetings about them. Join opens the meeting in a new tab; it works
 * from 10 minutes before the start (the server checks the same).
 *
 * "Ask for a meeting": the parent asks the class teacher or a teacher of the child's class, with up to 3 times
 * that suit them (not Sundays / holidays); the teacher accepts (→ a meeting appears above) or declines.
 * shared/meetings/meetingRequestService.js
 */
const REQ_STATUS = {
  WAITING: ['Waiting for the teacher', 'bg-warning-50 text-warning-700 dark:bg-warning-950 dark:text-warning-300'],
  ACCEPTED: ['Accepted', 'bg-success-50 text-success-700 dark:bg-success-950 dark:text-success-300'],
  DECLINED: ['Declined', 'bg-danger-50 text-danger-700 dark:bg-danger-950 dark:text-danger-300'],
  CANCELLED: ['Cancelled', 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'],
  EXPIRED: ['Expired — no answer in time', 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'],
};
const field = 'w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl';
const ymdLocal = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };

/** the request form — teacher, topic, message, 1–3 times (off days refused before sending) */
const RequestForm = ({ onClose, onSent, studentId }) => {
  const { error: showError, success } = useNotification();
  const [form, setForm] = useState(null);
  const [v, setV] = useState({ staffId: '', topic: 'STUDIES', message: '', slots: [{ date: '', time: '16:00' }] });
  const [sending, setSending] = useState(false);
  useEffect(() => {
    meetingService.requestForm(studentId)
      .then((r) => { setForm(r.data); setV((x) => ({ ...x, staffId: r.data.teachers?.[0]?.id || '' })); })
      .catch((err) => { showError(err.message || 'Could not open the form', 'Error'); onClose(); });
  }, [studentId]); // eslint-disable-line react-hooks/exhaustive-deps
  const off = new Map((form?.offDays || []).map((o) => [o.date, o.label]));
  const setSlot = (i, k, val) => setV((x) => ({ ...x, slots: x.slots.map((s, j) => (j === i ? { ...s, [k]: val } : s)) }));
  const minDay = ymdLocal(Date.now());
  const maxDay = ymdLocal(Date.now() + (form?.maxDaysAhead || 60) * 86_400_000);

  const send = async (e) => {
    e.preventDefault();
    const closed = v.slots.find((s) => off.has(s.date));
    if (closed) { showError(`${closed.date} is ${off.get(closed.date)} — choose a school day`, 'Choose another day'); return; }
    setSending(true);
    try {
      const res = await meetingService.sendRequest({
        studentId, staffId: v.staffId, topic: v.topic, message: v.message,
        preferredTimes: v.slots.filter((s) => s.date && s.time).map((s) => new Date(`${s.date}T${s.time}`).toISOString()),
      });
      success(res.message || 'Request sent', 'Sent');
      onSent();
    } catch (err) { showError(err.message || 'Could not send', 'Not sent'); } finally { setSending(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60" role="dialog" aria-modal="true">
      <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Ask for a meeting{form?.child ? ` about ${form.child.name}` : ''}</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>
        {!form ? <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-brand-600" /></div> : !form.enabled ? (
          <p className="text-xs text-slate-500">Your school has turned off meeting requests. Please contact the school office.</p>
        ) : form.teachers.length === 0 ? (
          <p className="text-xs text-slate-500">No teachers are linked to your child's class yet. Please contact the school office.</p>
        ) : (
          <form onSubmit={send} className="space-y-3 text-xs">
            <label className="block"><span className="font-semibold">Teacher</span>
              <select required value={v.staffId} onChange={(e) => setV((x) => ({ ...x, staffId: e.target.value }))} className={`${field} mt-1`}>
                {form.teachers.map((t) => <option key={t.id} value={t.id}>{t.name}{t.classTeacher ? ' — Class teacher' : ''}{t.subjects.length ? ` (${t.subjects.join(', ')})` : ''}</option>)}
              </select>
            </label>
            <div><span className="font-semibold">About</span>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {Object.entries(form.topics).map(([k, l]) => (
                  <button key={k} type="button" onClick={() => setV((x) => ({ ...x, topic: k }))} className={`px-3 py-1.5 rounded-full border font-semibold ${v.topic === k ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300' : 'border-slate-200 dark:border-slate-700'}`}>{l}</button>
                ))}
              </div>
            </div>
            <label className="block"><span className="font-semibold">Message (optional)</span>
              <textarea rows={3} maxLength={500} value={v.message} onChange={(e) => setV((x) => ({ ...x, message: e.target.value }))} placeholder="What would you like to talk about?" className={`${field} mt-1`} />
              <span className="text-[10px] text-slate-400">{v.message.length}/500</span>
            </label>
            <div className="space-y-1.5">
              <span className="font-semibold">Times that suit you (up to 3)</span>
              {v.slots.map((s, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input required type="date" min={minDay} max={maxDay} value={s.date} onChange={(e) => setSlot(i, 'date', e.target.value)} className={field} />
                  <input required type="time" value={s.time} onChange={(e) => setSlot(i, 'time', e.target.value)} className={`${field} max-w-[120px]`} />
                  {v.slots.length > 1 && <button type="button" onClick={() => setV((x) => ({ ...x, slots: x.slots.filter((_, j) => j !== i) }))} className="text-slate-400 hover:text-danger-600" aria-label="Remove time"><X className="w-4 h-4" /></button>}
                </div>
              ))}
              {v.slots.some((s) => off.has(s.date)) && <p className="text-danger-600 font-semibold">{v.slots.filter((s) => off.has(s.date)).map((s) => `${s.date}: ${off.get(s.date)}`).join(' · ')} — the school is closed, choose another day.</p>}
              {v.slots.length < 3 && <button type="button" onClick={() => setV((x) => ({ ...x, slots: [...x.slots, { date: '', time: '16:00' }] }))} className="flex items-center gap-1 font-semibold text-brand-600"><Plus className="w-3.5 h-3.5" /> Add another time</button>}
              <p className="text-[10px] text-slate-400">Sundays and school holidays can't be chosen.</p>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={onClose} className="px-4 py-2 font-semibold bg-slate-100 dark:bg-slate-800 rounded-xl">Close</button>
              <button type="submit" disabled={sending} className="flex items-center gap-1.5 px-4 py-2 font-bold text-white bg-brand-600 hover:bg-brand-700 rounded-xl disabled:opacity-50">{sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Send request</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
const fmt = (d) => new Date(d).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const joinOpen = (m, now = Date.now()) => m.state !== 'CANCELLED'
  && now >= new Date(m.scheduledAt).getTime() - 10 * 60_000
  && now <= new Date(m.endsAt).getTime() + 30 * 60_000;

const StateBadge = ({ m }) => {
  const map = {
    LIVE: 'bg-success-50 text-success-700 dark:bg-success-950 dark:text-success-300',
    UPCOMING: 'bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300',
    CANCELLED: 'bg-danger-50 text-danger-700 dark:bg-danger-950 dark:text-danger-300',
    ENDED: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
  };
  const label = { LIVE: 'Happening now', UPCOMING: 'Upcoming', CANCELLED: 'Cancelled', ENDED: 'Ended' }[m.state];
  return <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${map[m.state]}`}>{label}</span>;
};

export const ParentMeetingsPage = () => {
  const { error: showError, success } = useNotification();
  const { activeChildId } = useStudentAuth();
  const [data, setData] = useState(null);
  const [reqs, setReqs] = useState(null); // { enabled, requests }
  const [asking, setAsking] = useState(false);
  const [joining, setJoining] = useState(null);
  const [room, setRoom] = useState(null); // the call inside the page (own Jitsi server)
  const [, setTick] = useState(0);

  const load = useCallback(() => {
    meetingService.getMine()
      .then((res) => setData(res.data))
      .catch((err) => { showError(err.message || 'Could not load meetings', 'Load Failed'); setData({ upcoming: [], past: [] }); });
  }, [showError]);

  const loadRequests = useCallback(() => {
    meetingService.requests().then((res) => setReqs(res.data)).catch(() => setReqs({ enabled: false, requests: [] }));
  }, []);

  useEffect(() => { load(); loadRequests(); }, [load, loadRequests]);

  const cancelRequest = async (r) => {
    if (!window.confirm('Cancel this request?')) return;
    try { await meetingService.cancelRequest(r.id); success('Request cancelled', 'Cancelled'); loadRequests(); } catch (err) { showError(err.message || 'Could not cancel', 'Error'); }
  };
  // the Join buttons switch on by themselves as the time comes
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);

  const join = async (m) => {
    if (data.videoInside && m.provider !== 'LINK') {
      // own Jitsi server: the call opens inside this page
      setJoining(m.id);
      try {
        const res = await meetingService.join(m.id);
        if (res.data.mode === 'EMBED') setRoom({ embed: res.data.embed, url: res.data.url, title: m.title });
        else window.open(res.data.url, '_blank', 'noopener');
      } catch (err) { showError(err.message || 'Could not join', 'Not yet'); } finally { setJoining(null); }
      return;
    }
    // open the tab first (a tab opened after an await is blocked as a pop-up), then point it at the meeting
    const tab = window.open('', '_blank');
    setJoining(m.id);
    try {
      const res = await meetingService.join(m.id);
      if (tab) { tab.opener = null; tab.location.href = res.data.url; } else window.location.href = res.data.url;
    } catch (err) {
      if (tab) tab.close();
      showError(err.message || 'Could not join', 'Not yet');
    } finally {
      setJoining(null);
    }
  };

  if (!data) return <div className="flex justify-center py-16"><Loader2 className="w-7 h-7 animate-spin text-brand-600" /></div>;

  const Card = ({ m, past }) => (
    <div className={`glass-card p-5 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center gap-4 ${past ? 'opacity-80' : ''}`}>
      <div className={`w-11 h-11 shrink-0 rounded-xl flex items-center justify-center ${m.kind === 'CLASS' ? 'bg-brand-50 text-brand-600 dark:bg-brand-950' : 'bg-purple-50 text-purple-600 dark:bg-purple-950'}`}>
        {m.kind === 'CLASS' ? <Users className="w-5 h-5" /> : <User className="w-5 h-5" />}
      </div>
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">{m.title}</h3>
          <StateBadge m={m} />
          {m.youJoined && <span className="flex items-center gap-1 text-[10px] font-semibold text-success-600"><CheckCircle2 className="w-3 h-3" /> You joined</span>}
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5"><CalendarClock className="w-3.5 h-3.5" /> {fmt(m.scheduledAt)} · {m.durationMins} min</p>
        <p className="text-xs text-slate-500">
          {m.kind === 'CLASS' ? `Class meeting · ${m.class.name}` : `About ${m.student?.name}`}
          {m.host ? ` · with ${m.host.name}` : ''}
          {m.forChildren?.length ? ` · for ${m.forChildren.join(' & ')}` : ''}
        </p>
        {m.agenda && <p className="text-xs text-slate-500 line-clamp-2">{m.agenda}</p>}
        {m.state === 'CANCELLED' && <p className="text-xs font-semibold text-danger-600 flex items-center gap-1"><Ban className="w-3 h-3" /> Cancelled{m.cancelReason ? ` — ${m.cancelReason}` : ''}</p>}
      </div>
      {!past && m.state !== 'CANCELLED' && (
        <button
          type="button"
          onClick={() => join(m)}
          disabled={!joinOpen(m) || joining === m.id}
          title={joinOpen(m) ? 'Opens the meeting in a new tab' : 'Join opens 10 minutes before the start'}
          className="flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-success-600 hover:bg-success-700 rounded-xl disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:cursor-not-allowed"
        >
          {joining === m.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Video className="w-4 h-4" />}
          {joinOpen(m) ? 'Join now' : 'Join (opens 10 min before)'}
          {joinOpen(m) && <ExternalLink className="w-3 h-3" />}
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Online Meetings" subtitle="Video meetings with your child's teachers — a whole class or just you. Join opens 10 minutes before the start." />
      {reqs?.enabled && (
        <div className="glass-card p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-600 dark:text-slate-300">Want to talk to a teacher? Ask for a video meeting and choose times that suit you.</p>
          <button type="button" onClick={() => setAsking(true)} className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-brand-600 hover:bg-brand-700 rounded-xl"><Plus className="w-4 h-4" /> Ask for a meeting</button>
        </div>
      )}
      {asking && <RequestForm studentId={activeChildId || undefined} onClose={() => setAsking(false)} onSent={() => { setAsking(false); loadRequests(); }} />}
      {room && <MeetingRoom embed={room.embed} url={room.url} title={room.title} onLeave={() => { setRoom(null); load(); }} />}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Upcoming</h2>
        {data.upcoming.length === 0
          ? <div className="glass-card p-8 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">No meetings planned. When a teacher schedules one you'll get a notification.</div>
          : data.upcoming.map((m) => <Card key={m.id} m={m} />)}
      </section>
      {reqs?.requests?.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">My requests</h2>
          {reqs.requests.map((r) => (
            <div key={r.id} className="glass-card p-4 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-sm text-slate-900 dark:text-slate-100">{r.teacher.name} <span className="font-normal text-slate-500">· {r.topicLabel} · about {r.student.name}</span></p>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${REQ_STATUS[r.status][1]}`}>{REQ_STATUS[r.status][0]}</span>
              </div>
              {r.message && <p className="flex gap-1.5 text-slate-600 dark:text-slate-300"><MessageSquare className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400" /> {r.message}</p>}
              {r.status === 'WAITING' && <p className="text-slate-500">Your times: {r.preferredTimes.map(fmt).join(' · ')}</p>}
              {r.status === 'ACCEPTED' && r.meeting && <p className="font-semibold text-success-700 dark:text-success-300">Meeting on {fmt(r.meeting.scheduledAt)} — see Upcoming above.</p>}
              {r.status === 'DECLINED' && r.reason && <p className="text-danger-600">Teacher's reply: {r.reason}</p>}
              {r.status === 'WAITING' && <div className="flex justify-end"><button type="button" onClick={() => cancelRequest(r)} className="px-3 py-1.5 font-semibold text-danger-600 bg-danger-50 dark:bg-danger-950 rounded-lg">Cancel request</button></div>}
            </div>
          ))}
        </section>
      )}
      {data.past.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Past</h2>
          {data.past.map((m) => <Card key={m.id} m={m} past />)}
        </section>
      )}
    </div>
  );
};

export default ParentMeetingsPage;
