import React, { useCallback, useEffect, useState } from 'react';
import { Video, Plus, Loader2, Users, User, CalendarClock, Ban, X, ClipboardList, ExternalLink, Pencil } from 'lucide-react';
import { MeetingRoom } from './MeetingRoom';
import { MeetingRequestsPanel } from './MeetingRequestsPanel';

/**
 * Online Meetings board — shared by the Staff portal (a teacher's own meetings) and the Institute Admin
 * portal (every meeting of the school). Schedule a whole-class or one-parent meeting, Start / Join, change
 * the time, cancel, and see which families joined. The server (shared/meetings) checks every rule again.
 *
 * props:
 *   api       { list(before), options(), students(sectionId), create(body), update(id, body), cancel(id, reason), join(id), attendance(id) }
 *             — each resolves to the usual { data, message } envelope
 *   notify    { success(msg, title), error(msg, title) }
 *   showHost  show the teacher column (admin)
 *   ptmNotesPath  where "Write PTM notes" goes (staff), optional
 *   (when api has requests() — the "Parent requests" tab: MeetingRequestsPanel.jsx)
 */
const fmt = (d) => new Date(d).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const localInput = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
const startOpen = (m, now = Date.now()) => m.state !== 'CANCELLED' && now >= new Date(m.scheduledAt).getTime() - 30 * 60_000 && now <= new Date(m.endsAt).getTime() + 30 * 60_000;
const field = 'w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl';
const STATE = {
  LIVE: ['Happening now', 'bg-success-50 text-success-700 dark:bg-success-950 dark:text-success-300'],
  UPCOMING: ['Upcoming', 'bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300'],
  CANCELLED: ['Cancelled', 'bg-danger-50 text-danger-700 dark:bg-danger-950 dark:text-danger-300'],
  ENDED: ['Ended', 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'],
};

const emptyForm = () => {
  const t = new Date(Date.now() + 24 * 3600_000);
  t.setHours(16, 0, 0, 0);
  return { kind: 'CLASS', sectionId: '', studentId: '', title: '', agenda: '', when: localInput(t), durationMins: 30, provider: 'JITSI', externalUrl: '', sendSms: false };
};

function Modal({ title, onClose, children, wide }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60" role="dialog" aria-modal="true">
      <div className={`bg-white dark:bg-slate-900 rounded-2xl w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-slate-200 dark:border-slate-800`}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">{title}</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function MeetingsBoard({ api, notify, showHost = false, ptmNotesPath }) {
  const [data, setData] = useState(null);
  const [classes, setClasses] = useState([]);
  const [students, setStudents] = useState([]);
  const [form, setForm] = useState(null); // schedule / edit
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(null);
  const [att, setAtt] = useState(null);
  const [room, setRoom] = useState(null); // { embed, url, title } — the call inside the page (own Jitsi server)
  const [, setTick] = useState(0);
  const [tab, setTab] = useState('meetings'); // meetings | requests
  const [waiting, setWaiting] = useState(0); // the "Parent requests" badge
  const hasRequests = typeof api.requests === 'function';
  const loadCount = useCallback(() => {
    if (hasRequests) api.requestCount().then((r) => setWaiting(r.data.waiting || 0)).catch(() => {});
  }, [api, hasRequests]);
  useEffect(() => { loadCount(); }, [loadCount]);

  const load = useCallback(() => {
    api.list().then((r) => setData(r.data)).catch((e) => { notify.error(e.message || 'Could not load meetings', 'Load Failed'); setData({ upcoming: [], past: [] }); });
  }, [api, notify]);
  useEffect(() => { load(); api.options().then((r) => setClasses(r.data.classes || [])).catch(() => {}); }, [load, api]);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  // a one-parent meeting: the chosen class's students
  useEffect(() => {
    if (!form || form.kind !== 'PARENT' || !form.sectionId) { setStudents([]); return; }
    api.students(form.sectionId).then((r) => setStudents(r.data || [])).catch(() => setStudents([]));
  }, [form?.kind, form?.sectionId]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.update(editing.id, { title: form.title, agenda: form.agenda, scheduledAt: new Date(form.when).toISOString(), durationMins: Number(form.durationMins) });
        notify.success('Meeting updated — parents are told if the time changed', 'Saved');
      } else {
        const res = await api.create({
          kind: form.kind, sectionId: form.sectionId, studentId: form.kind === 'PARENT' ? form.studentId : undefined,
          title: form.title, agenda: form.agenda, scheduledAt: new Date(form.when).toISOString(), durationMins: Number(form.durationMins),
          provider: form.provider, externalUrl: form.provider === 'LINK' ? form.externalUrl : undefined, sendSms: form.sendSms,
        });
        notify.success(res.message || 'Meeting scheduled', 'Scheduled');
      }
      setForm(null);
      setEditing(null);
      load();
    } catch (err) {
      notify.error(err.message || 'Could not save', 'Not saved');
    } finally {
      setSaving(false);
    }
  };

  const start = async (m) => {
    if (data.videoInside && m.provider !== 'LINK') {
      // own Jitsi server: the call opens inside this page
      setBusy(m.id);
      try {
        const r = await api.join(m.id);
        if (r.data.mode === 'EMBED') setRoom({ embed: r.data.embed, url: r.data.url, title: m.title });
        else window.open(r.data.url, '_blank', 'noopener');
      } catch (err) { notify.error(err.message || 'Could not open the meeting', 'Not yet'); } finally { setBusy(null); }
      return;
    }
    const tab = window.open('', '_blank'); // opened now, so it is not blocked as a pop-up
    setBusy(m.id);
    try {
      const r = await api.join(m.id);
      if (tab) { tab.opener = null; tab.location.href = r.data.url; } else window.location.href = r.data.url;
    } catch (err) {
      if (tab) tab.close();
      notify.error(err.message || 'Could not open the meeting', 'Not yet');
    } finally {
      setBusy(null);
    }
  };

  const cancel = async (m) => {
    const reason = window.prompt(`Cancel "${m.title}"? Everyone invited will be told.\n\nReason (optional):`, '');
    if (reason === null) return;
    setBusy(m.id);
    try { await api.cancel(m.id, reason); notify.success('Meeting cancelled — everyone invited has been told', 'Cancelled'); load(); } catch (err) { notify.error(err.message || 'Could not cancel', 'Error'); } finally { setBusy(null); }
  };

  const openAttendance = async (m) => {
    setAtt({ loading: true, meeting: m });
    try { const r = await api.attendance(m.id); setAtt(r.data); } catch (err) { setAtt(null); notify.error(err.message || 'Could not load attendance', 'Error'); }
  };

  if (!data) return <div className="flex justify-center py-16"><Loader2 className="w-7 h-7 animate-spin text-brand-600" /></div>;

  const Row = ({ m, past }) => (
    <tr className="border-b border-slate-100 dark:border-slate-800 last:border-0 align-top">
      <td className="py-3 pr-3">
        <div className="flex items-start gap-2">
          <span className={`mt-0.5 w-7 h-7 shrink-0 rounded-lg flex items-center justify-center ${m.kind === 'CLASS' ? 'bg-brand-50 text-brand-600 dark:bg-brand-950' : 'bg-purple-50 text-purple-600 dark:bg-purple-950'}`}>{m.kind === 'CLASS' ? <Users className="w-4 h-4" /> : <User className="w-4 h-4" />}</span>
          <div>
            <p className="font-bold text-slate-900 dark:text-slate-100">{m.title}</p>
            <p className="text-slate-500">{m.kind === 'CLASS' ? `Whole class · ${m.class.name}` : `${m.student?.name} · ${m.class.name}`}</p>
            {m.state === 'CANCELLED' && <p className="text-danger-600 font-semibold flex items-center gap-1"><Ban className="w-3 h-3" /> {m.cancelReason || 'Cancelled'}</p>}
          </div>
        </div>
      </td>
      <td className="py-3 pr-3 whitespace-nowrap"><span className="flex items-center gap-1"><CalendarClock className="w-3.5 h-3.5 text-slate-400" /> {fmt(m.scheduledAt)}</span><span className="text-slate-400">{m.durationMins} min · {m.provider === 'LINK' ? 'own link' : 'Jitsi'}</span></td>
      {showHost && <td className="py-3 pr-3">{m.host?.name || 'School office'}</td>}
      <td className="py-3 pr-3"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATE[m.state][1]}`}>{STATE[m.state][0]}</span></td>
      <td className="py-3 pr-3 whitespace-nowrap">{m.joinedParents} / {m.invitedFamilies} families</td>
      <td className="py-3">
        <div className="flex flex-wrap gap-1.5 justify-end">
          {!past && m.state !== 'CANCELLED' && (
            <button type="button" onClick={() => start(m)} disabled={!startOpen(m) || busy === m.id} title={startOpen(m) ? 'Opens the meeting in a new tab' : 'Opens 30 minutes before the start'} className="flex items-center gap-1 px-2.5 py-1.5 font-bold text-white bg-success-600 hover:bg-success-700 rounded-lg disabled:bg-slate-300 dark:disabled:bg-slate-700">
              {busy === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Video className="w-3.5 h-3.5" />} Start <ExternalLink className="w-3 h-3" />
            </button>
          )}
          {!past && m.state === 'UPCOMING' && (
            <button type="button" onClick={() => { setEditing(m); setForm({ ...emptyForm(), kind: m.kind, title: m.title, agenda: m.agenda || '', when: localInput(m.scheduledAt), durationMins: m.durationMins }); }} className="flex items-center gap-1 px-2.5 py-1.5 font-semibold bg-slate-100 dark:bg-slate-800 rounded-lg"><Pencil className="w-3.5 h-3.5" /> Change</button>
          )}
          {!past && m.state !== 'CANCELLED' && <button type="button" onClick={() => cancel(m)} disabled={busy === m.id} className="px-2.5 py-1.5 font-semibold text-danger-600 bg-danger-50 dark:bg-danger-950 rounded-lg">Cancel</button>}
          <button type="button" onClick={() => openAttendance(m)} className="flex items-center gap-1 px-2.5 py-1.5 font-semibold text-brand-700 dark:text-brand-300 bg-brand-50 dark:bg-brand-950 rounded-lg"><ClipboardList className="w-3.5 h-3.5" /> Who joined</button>
        </div>
      </td>
    </tr>
  );

  const Table = ({ list, past }) => (
    <div className="glass-card rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-[10px] uppercase tracking-wider text-slate-500 bg-slate-50 dark:bg-slate-800/60">
          <tr><th className="p-3">Meeting</th><th className="p-3">When</th>{showHost && <th className="p-3">Teacher</th>}<th className="p-3">Status</th><th className="p-3">Joined</th><th className="p-3 text-right">Actions</th></tr>
        </thead>
        <tbody className="[&_td]:px-3">{list.map((m) => <Row key={m.id} m={m} past={past} />)}</tbody>
      </table>
    </div>
  );

  const tabs = hasRequests && (
    <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit text-xs font-semibold">
      {[['meetings', 'Meetings'], ['requests', 'Parent requests']].map(([k, l]) => (
        <button key={k} type="button" onClick={() => setTab(k)} className={`flex items-center gap-1.5 px-4 py-2 rounded-lg ${tab === k ? 'bg-white dark:bg-slate-900 shadow text-slate-900 dark:text-white' : 'text-slate-500'}`}>
          {l}
          {k === 'requests' && waiting > 0 && <span className="min-w-[18px] px-1.5 py-0.5 rounded-full bg-danger-600 text-white text-[10px] leading-none">{waiting}</span>}
        </button>
      ))}
    </div>
  );

  if (hasRequests && tab === 'requests') {
    return (
      <div className="space-y-5">
        {tabs}
        <MeetingRequestsPanel api={api} notify={notify} showTeacher={showHost} onChanged={() => { load(); loadCount(); }} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {tabs}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500 max-w-2xl">Video parent-teacher meetings — a whole class or one student's parents. Parents get a notification and join from the app or portal (10 minutes before the start). {data.videoInside ? 'Meetings open right here, and you are the host.' : 'Free Jitsi rooms open in their own tab'}; you can use your own Google Meet / Zoom link instead.</p>
        {classes.length > 0 && (
          <button type="button" onClick={() => { setEditing(null); setForm(emptyForm()); }} className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-brand-600 hover:bg-brand-700 rounded-xl"><Plus className="w-4 h-4" /> Schedule meeting</button>
        )}
      </div>
      {classes.length === 0 && <div className="glass-card p-6 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs text-slate-500">You have no classes to hold meetings for yet.</div>}

      <section className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Upcoming</h2>
        {data.upcoming.length ? <Table list={data.upcoming} /> : <div className="glass-card p-6 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">No meetings planned.</div>}
      </section>
      {data.past.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Past</h2>
          <Table list={data.past} past />
        </section>
      )}

      {form && (
        <Modal title={editing ? 'Change meeting' : 'Schedule a meeting'} onClose={() => { setForm(null); setEditing(null); }}>
          <form onSubmit={save} className="space-y-3 text-xs">
            {!editing && (
              <div className="grid grid-cols-2 gap-2">
                {[['CLASS', 'Whole class', Users], ['PARENT', 'One parent', User]].map(([k, l, Icon]) => (
                  <button key={k} type="button" onClick={() => set('kind', k)} className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border font-semibold ${form.kind === k ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300' : 'border-slate-200 dark:border-slate-700'}`}><Icon className="w-4 h-4" /> {l}</button>
                ))}
              </div>
            )}
            {!editing && (
              <label className="block"><span className="font-semibold">Class</span>
                <select required value={form.sectionId} onChange={(e) => setForm((f) => ({ ...f, sectionId: e.target.value, studentId: '' }))} className={`${field} mt-1`}>
                  <option value="">Choose a class…</option>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.students} students)</option>)}
                </select>
              </label>
            )}
            {!editing && form.kind === 'PARENT' && (
              <label className="block"><span className="font-semibold">Student</span>
                <select required value={form.studentId} onChange={(e) => set('studentId', e.target.value)} className={`${field} mt-1`} disabled={!form.sectionId}>
                  <option value="">{form.sectionId ? 'Choose a student…' : 'Choose the class first'}</option>
                  {students.map((s) => <option key={s.id} value={s.id}>{s.rollNumber ? `${s.rollNumber} · ` : ''}{s.name}{s.hasParentLogin ? '' : ' (no parent login)'}</option>)}
                </select>
              </label>
            )}
            <label className="block"><span className="font-semibold">Title</span>
              <input required maxLength={150} value={form.title} onChange={(e) => set('title', e.target.value)} placeholder={form.kind === 'CLASS' ? 'e.g. Term 1 progress meeting' : 'e.g. About homework and reading'} className={`${field} mt-1`} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><span className="font-semibold">Date & time</span><input required type="datetime-local" value={form.when} onChange={(e) => set('when', e.target.value)} className={`${field} mt-1`} /></label>
              <label className="block"><span className="font-semibold">Length</span>
                <select value={form.durationMins} onChange={(e) => set('durationMins', e.target.value)} className={`${field} mt-1`}>{[15, 20, 30, 45, 60, 90, 120].map((n) => <option key={n} value={n}>{n} minutes</option>)}</select>
              </label>
            </div>
            <label className="block"><span className="font-semibold">Agenda (optional)</span><textarea rows={2} maxLength={1000} value={form.agenda} onChange={(e) => set('agenda', e.target.value)} className={`${field} mt-1`} /></label>
            {!editing && (
              <>
                <div className="space-y-1.5">
                  <span className="font-semibold">Video</span>
                  <label className="flex items-center gap-2"><input type="radio" checked={form.provider === 'JITSI'} onChange={() => set('provider', 'JITSI')} /> Free Jitsi room (made for you — no account needed)</label>
                  <label className="flex items-center gap-2"><input type="radio" checked={form.provider === 'LINK'} onChange={() => set('provider', 'LINK')} /> My own Google Meet / Zoom / Teams link</label>
                  {form.provider === 'LINK' && <input required type="url" value={form.externalUrl} onChange={(e) => set('externalUrl', e.target.value)} placeholder="https://meet.google.com/…" className={field} />}
                </div>
                <label className="flex items-center gap-2"><input type="checkbox" checked={form.sendSms} onChange={(e) => set('sendSms', e.target.checked)} /> Also send an SMS to the parents (uses SMS credits)</label>
              </>
            )}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => { setForm(null); setEditing(null); }} className="px-4 py-2 font-semibold bg-slate-100 dark:bg-slate-800 rounded-xl">Close</button>
              <button type="submit" disabled={saving} className="flex items-center gap-1.5 px-4 py-2 font-bold text-white bg-brand-600 hover:bg-brand-700 rounded-xl disabled:opacity-50">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {editing ? 'Save changes' : 'Schedule & tell parents'}</button>
            </div>
          </form>
        </Modal>
      )}

      {room && <MeetingRoom embed={room.embed} url={room.url} title={room.title} onLeave={() => { setRoom(null); load(); }} />}

      {att && (
        <Modal title={att.meeting ? `Who joined — ${att.meeting.title}` : 'Who joined'} onClose={() => setAtt(null)} wide>
          {att.loading ? <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-brand-600" /></div> : (
            <div className="space-y-3 text-xs">
              <p className="text-slate-600 dark:text-slate-300"><b>{att.joinedFamilies}</b> of {att.families.length} families joined{att.staffJoined ? ` · ${att.staffJoined} staff` : ''}.</p>
              <div className="max-h-[50vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {att.families.map((f) => (
                  <div key={f.studentId} className="flex items-center justify-between py-2">
                    <span>{f.rollNumber ? `${f.rollNumber} · ` : ''}{f.name}{!f.hasParentLogin && <span className="text-slate-400"> (no parent login)</span>}</span>
                    <span className={f.joined ? 'font-semibold text-success-600' : 'text-slate-400'}>{f.joined ? `Joined ${new Date(f.joinedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : 'Not joined'}</span>
                  </div>
                ))}
              </div>
              {ptmNotesPath && <a href={ptmNotesPath} className="inline-flex items-center gap-1 font-semibold text-brand-600">Write PTM notes →</a>}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}

export default MeetingsBoard;
