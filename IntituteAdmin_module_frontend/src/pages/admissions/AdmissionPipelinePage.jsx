import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, Search, Phone, CalendarClock, UserCheck, Send, ClipboardList, BarChart3, Armchair, X, History, CheckSquare, AlertTriangle } from 'lucide-react';
import apiCall from '../../services/api';
import DataTable from '../../components/common/DataTable';
import { useNotification } from '../../context/NotificationContext';
import { AdmitModal } from './PreAdmissionListPage';

const field = 'p-2 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg';
const date = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
const dateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const toInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const TONE = {
  ENQUIRY: 'border-t-slate-400', APPLIED: 'border-t-brand-400', DOCUMENTS: 'border-t-accent-400', TEST: 'border-t-warning-400',
  OFFER: 'border-t-brand-400', ENROLLED: 'border-t-success-400', ADMITTED: 'border-t-success-600', LOST: 'border-t-danger-400',
};
const NEXT = { ENQUIRY: 'APPLIED', APPLIED: 'DOCUMENTS', DOCUMENTS: 'TEST', TEST: 'OFFER', OFFER: 'ENROLLED' };

const Overlay = ({ title, onClose, children, wide }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" onClick={onClose}>
    <div className={`max-h-[90vh] w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-2xl dark:border-slate-800 dark:bg-slate-900`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
      <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3><button type="button" onClick={onClose} className="text-slate-400"><X className="h-5 w-5" /></button></div>
      {children}
    </div>
  </div>
);

/** One family on the board: details, follow-up, counsellor, note, move, history, test result. */
const CardDialog = ({ card, stages, counsellors, onClose, onChanged, onAdmit }) => {
  const { notifySuccess, notifyError } = useNotification();
  const [form, setForm] = useState({ followUpDate: toInput(card.followUpDate), counsellorId: card.counsellorId || '', note: '' });
  const [move, setMove] = useState({ toStage: NEXT[card.stage] || '', lostReason: '', lostType: 'WITHDRAWN' });
  const [seatWarning, setSeatWarning] = useState('');
  const [hist, setHist] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState({ result: card.testResult || '', score: '' });

  useEffect(() => {
    apiCall(`/admissions/history/${card.kind === 'ENQUIRY' ? 'enquiry' : 'application'}/${card.id}`).then((r) => setHist(r.data)).catch(() => setHist([]));
  }, [card]);

  const save = async () => {
    setBusy(true);
    try {
      await apiCall('/admissions/pipeline/card', { method: 'PATCH', body: { kind: card.kind, id: card.id, followUpDate: form.followUpDate || null, counsellorId: form.counsellorId || null, note: form.note || undefined } });
      notifySuccess('Saved'); onChanged();
    } catch (e) { notifyError(e.message); } finally { setBusy(false); }
  };
  const doMove = async (overrideSeats = false) => {
    setBusy(true);
    try {
      const r = await apiCall('/admissions/pipeline/move', { method: 'POST', body: { kind: card.kind, id: card.id, ...move, overrideSeats } });
      notifySuccess(r.message); setSeatWarning(''); onChanged(true);
    } catch (e) {
      if (/is full/.test(e.message)) setSeatWarning(e.message); else notifyError(e.message);
    } finally { setBusy(false); }
  };
  const saveResult = async () => {
    setBusy(true);
    try { await apiCall(`/admissions/applications/${card.id}/test-result`, { method: 'PATCH', body: result }); notifySuccess('Result saved'); onChanged(); } catch (e) { notifyError(e.message); } finally { setBusy(false); }
  };

  const targets = stages.filter((s) => s.key !== card.stage && s.key !== 'ADMITTED' && (card.kind === 'ENQUIRY' ? ['APPLIED', 'LOST', 'ENQUIRY'].includes(s.key) : s.key !== 'ENQUIRY'));
  return (
    <Overlay title={`${card.name}${card.number ? ` · ${card.number}` : ''}`} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
          <p><span className="text-slate-500">Stage:</span> <b>{stages.find((s) => s.key === card.stage)?.label}</b></p>
          <p><span className="text-slate-500">Class:</span> <b>{card.className || '—'}</b></p>
          <p><span className="text-slate-500">Parent:</span> {card.parentName || '—'}</p>
          <p><span className="text-slate-500">Phone:</span> <a href={`tel:${card.phone}`} className="font-semibold text-brand-600">{card.phone}</a></p>
          <p><span className="text-slate-500">Source:</span> {card.source}</p>
          {card.testAt && <p><span className="text-slate-500">Test:</span> {dateTime(card.testAt)}, {card.testVenue}{card.testResult ? ` — ${card.testResult}` : ''}</p>}
          {card.lostReason && <p className="col-span-2 text-danger-700"><span className="text-slate-500">Lost:</span> {card.lostReason}</p>}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="font-semibold text-slate-600 dark:text-slate-300">Follow up on<input type="date" value={form.followUpDate} onChange={(e) => setForm({ ...form, followUpDate: e.target.value })} className={`${field} mt-1 block w-full`} /></label>
          <label className="font-semibold text-slate-600 dark:text-slate-300 sm:col-span-2">Counsellor
            <select value={form.counsellorId} onChange={(e) => setForm({ ...form, counsellorId: e.target.value })} className={`${field} mt-1 block w-full`}>
              <option value="">Not assigned</option>
              {counsellors.map((c) => <option key={c.id} value={c.id}>{c.name}{c.designation ? ` — ${c.designation}` : ''}</option>)}
            </select>
          </label>
          <label className="font-semibold text-slate-600 dark:text-slate-300 sm:col-span-3">Note (kept with the family)<input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="e.g. Called — visiting on Saturday" className={`${field} mt-1 block w-full`} /></label>
        </div>
        <div className="flex justify-end"><button type="button" onClick={save} disabled={busy} className="rounded-lg bg-slate-800 px-3 py-1.5 font-bold text-white disabled:opacity-50 dark:bg-slate-700">Save</button></div>

        {card.stage !== 'ADMITTED' && (
          <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <p className="font-bold text-slate-800 dark:text-slate-100">Move to</p>
            <div className="flex flex-wrap gap-1.5">
              {targets.map((s) => (
                <button key={s.key} type="button" onClick={() => { setMove({ ...move, toStage: s.key }); setSeatWarning(''); }} className={`rounded-lg border px-2.5 py-1 font-semibold ${move.toStage === s.key ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950/40' : 'border-slate-200 dark:border-slate-700'}`}>{s.label}</button>
              ))}
            </div>
            {move.toStage === 'LOST' && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {card.kind === 'APPLICATION' && (
                  <select value={move.lostType} onChange={(e) => setMove({ ...move, lostType: e.target.value })} className={field}>
                    <option value="WITHDRAWN">Family withdrew</option><option value="REJECTED">We rejected</option>
                  </select>
                )}
                <input value={move.lostReason} onChange={(e) => setMove({ ...move, lostReason: e.target.value })} placeholder="Why? e.g. Chose another school" className={`${field} sm:col-span-2`} />
              </div>
            )}
            {card.kind === 'ENQUIRY' && move.toStage === 'APPLIED' && <p className="text-slate-500">Creates the application with these details — nothing to type again.</p>}
            {seatWarning && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warning-50 p-2 text-warning-800 dark:bg-warning-950/40 dark:text-warning-300">
                <span className="flex items-center gap-1"><AlertTriangle className="h-4 w-4" />{seatWarning}</span>
                <button type="button" onClick={() => doMove(true)} disabled={busy} className="rounded-md bg-warning-600 px-2.5 py-1 font-bold text-white">Offer anyway</button>
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {card.kind === 'APPLICATION' && ['OFFER', 'ENROLLED', 'TEST', 'DOCUMENTS', 'APPLIED'].includes(card.stage) && (
                <button type="button" onClick={() => onAdmit(card)} className="inline-flex items-center gap-1 rounded-lg border border-success-300 px-3 py-1.5 font-bold text-success-700 dark:border-success-800 dark:text-success-300"><UserCheck className="h-3.5 w-3.5" /> Admit as student</button>
              )}
              <button type="button" onClick={() => doMove(false)} disabled={busy || !move.toStage} className="rounded-lg bg-brand-600 px-3 py-1.5 font-bold text-white disabled:opacity-50">{busy ? 'Moving…' : 'Move'}</button>
            </div>
          </div>
        )}

        {card.kind === 'APPLICATION' && card.testAt && (
          <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <p className="w-full font-bold text-slate-800 dark:text-slate-100">Test / interview result</p>
            <select value={result.result} onChange={(e) => setResult({ ...result, result: e.target.value })} className={field}><option value="">Choose…</option><option value="PASS">Pass</option><option value="FAIL">Fail</option><option value="ABSENT">Absent</option></select>
            <input type="number" value={result.score} onChange={(e) => setResult({ ...result, score: e.target.value })} placeholder="Score (optional)" className={`${field} w-32`} />
            <button type="button" onClick={saveResult} disabled={busy || !result.result} className="rounded-lg bg-slate-800 px-3 py-1.5 font-bold text-white disabled:opacity-50 dark:bg-slate-700">Save result</button>
          </div>
        )}

        <div>
          <p className="mb-1 flex items-center gap-1 font-bold text-slate-800 dark:text-slate-100"><History className="h-4 w-4" /> History</p>
          {!hist ? <Loader2 className="h-4 w-4 animate-spin" /> : hist.length === 0 ? <p className="text-slate-500">Nothing yet.</p> : (
            <ul className="max-h-40 space-y-1 overflow-y-auto">
              {hist.map((h) => <li key={h.id} className="text-slate-600 dark:text-slate-300"><span className="text-slate-400">{dateTime(h.createdAt)}</span> — {h.fromLabel ? `${h.fromLabel} → ` : ''}<b>{h.toLabel}</b>{h.note ? `: ${h.note}` : ''}{h.by ? <span className="text-slate-400"> ({h.by})</span> : ''}</li>)}
            </ul>
          )}
        </div>
      </div>
    </Overlay>
  );
};

const ScheduleTestDialog = ({ ids, onClose, onDone }) => {
  const { notifySuccess, notifyError } = useNotification();
  const [f, setF] = useState({ testAt: '', venue: '', kind: 'test', sms: true, email: true });
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { const r = await apiCall('/admissions/tests', { method: 'POST', body: { applicationIds: ids, ...f, testAt: new Date(f.testAt).toISOString() } }); notifySuccess(r.message, 'Scheduled'); onDone(); } catch (e) { notifyError(e.message); } finally { setBusy(false); }
  };
  return (
    <Overlay title={`Schedule a test / interview — ${ids.length} famil${ids.length === 1 ? 'y' : 'ies'}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="flex gap-3">{['test', 'interview'].map((k) => <label key={k} className="flex items-center gap-1.5"><input type="radio" checked={f.kind === k} onChange={() => setF({ ...f, kind: k })} />{k === 'test' ? 'Entrance test' : 'Interview'}</label>)}</div>
        <label className="block font-semibold">Date and time<input type="datetime-local" value={f.testAt} onChange={(e) => setF({ ...f, testAt: e.target.value })} className={`${field} mt-1 block w-full`} /></label>
        <label className="block font-semibold">Venue<input value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} placeholder="e.g. Main block, Hall B" className={`${field} mt-1 block w-full`} /></label>
        <div className="flex gap-4"><label className="flex items-center gap-1.5"><input type="checkbox" checked={f.sms} onChange={(e) => setF({ ...f, sms: e.target.checked })} /> SMS the parents</label><label className="flex items-center gap-1.5"><input type="checkbox" checked={f.email} onChange={(e) => setF({ ...f, email: e.target.checked })} /> Email the parents</label></div>
        <p className="text-slate-500">Only families before the offer stage are scheduled; anyone already offered, enrolled or lost is skipped.</p>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-lg bg-slate-100 px-3 py-1.5 font-semibold dark:bg-slate-800">Cancel</button><button type="button" onClick={go} disabled={busy || !f.testAt || !f.venue} className="rounded-lg bg-brand-600 px-3 py-1.5 font-bold text-white disabled:opacity-50">{busy ? 'Scheduling…' : 'Schedule'}</button></div>
      </div>
    </Overlay>
  );
};

const MessageDialog = ({ stage, stages, filters, onClose }) => {
  const { notifySuccess, notifyError } = useNotification();
  const [f, setF] = useState({ channel: 'SMS', message: '', subject: '' });
  const [busy, setBusy] = useState(false);
  const label = stages.find((s) => s.key === stage)?.label;
  const go = async () => {
    setBusy(true);
    try { const r = await apiCall('/admissions/message', { method: 'POST', body: { stage, ...f, className: filters.className || undefined, academicYear: filters.academicYear || undefined } }); notifySuccess(r.message, 'Message sent'); onClose(); } catch (e) { notifyError(e.message); } finally { setBusy(false); }
  };
  return (
    <Overlay title={`Message everyone in "${label}"${filters.className ? ` — ${filters.className}` : ''}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="flex gap-3">{['SMS', 'EMAIL'].map((c) => <label key={c} className="flex items-center gap-1.5"><input type="radio" checked={f.channel === c} onChange={() => setF({ ...f, channel: c })} />{c === 'SMS' ? 'SMS' : 'Email'}</label>)}</div>
        {f.channel === 'EMAIL' && <input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="Subject" className={`${field} w-full`} />}
        <textarea rows={4} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} placeholder="Dear {name}, please pay the admission fee by Friday to confirm the seat. — {institution}" className={`${field} w-full`} />
        <p className="text-slate-500">{'{name}'} and {'{institution}'} are filled in for each family. {f.channel === 'SMS' ? `${f.message.length}/300 characters · uses SMS credits.` : ''}</p>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-lg bg-slate-100 px-3 py-1.5 font-semibold dark:bg-slate-800">Cancel</button><button type="button" onClick={go} disabled={busy || !f.message.trim()} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 font-bold text-white disabled:opacity-50"><Send className="h-3.5 w-3.5" />{busy ? 'Sending…' : 'Send'}</button></div>
      </div>
    </Overlay>
  );
};

const Board = ({ filters, counsellors, refreshKey, onOpen, onRefresh }) => {
  const { notifyError } = useNotification();
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState([]);
  const [testFor, setTestFor] = useState(null);
  const [messageStage, setMessageStage] = useState(null);
  useEffect(() => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(filters).filter(([, v]) => v))).toString();
    apiCall(`/admissions/pipeline?${qs}`).then((r) => setData(r.data)).catch((e) => notifyError(e.message));
  }, [filters, refreshKey, notifyError]);
  if (!data) return <div className="flex justify-center py-16"><Loader2 className="h-7 w-7 animate-spin text-brand-600" /></div>;
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  return (
    <div className="space-y-3">
      {data.seats.length > 0 && (
        <div className="flex flex-wrap gap-2 text-[11px]">
          {data.seats.map((s) => <span key={s.id} className={`rounded-lg px-2 py-1 font-semibold ${s.remaining <= 0 ? 'bg-danger-100 text-danger-700' : s.remaining <= 3 ? 'bg-warning-100 text-warning-800' : 'bg-success-50 text-success-700'}`}><Armchair className="mr-1 inline h-3 w-3" />{s.className}{s.academicYear ? ` (${s.academicYear})` : ''}: {s.filled}/{s.seats} offered</span>)}
        </div>
      )}
      {selected.length > 0 && (
        <div className="flex items-center justify-between rounded-xl bg-brand-50 p-2 text-xs dark:bg-brand-950/30">
          <span><b>{selected.length}</b> application(s) selected</span>
          <span className="flex gap-2"><button type="button" onClick={() => setSelected([])} className="font-semibold text-slate-500">Clear</button><button type="button" onClick={() => setTestFor(selected)} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 font-bold text-white"><CalendarClock className="h-3.5 w-3.5" /> Schedule test / interview</button></span>
        </div>
      )}
      <div className="flex gap-3 overflow-x-auto pb-3">
        {data.columns.map((c) => (
          <div key={c.stage} className={`flex w-64 shrink-0 flex-col rounded-2xl border border-t-4 border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/60 ${TONE[c.stage]}`}>
            <div className="flex items-center justify-between px-3 py-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">{c.label} <span className="font-semibold text-slate-400">{c.count}</span></span>
              {c.count > 0 && c.stage !== 'ADMITTED' && <button type="button" onClick={() => setMessageStage(c.stage)} title="Message everyone in this stage" className="text-slate-400 hover:text-brand-600"><Send className="h-3.5 w-3.5" /></button>}
            </div>
            <div className="max-h-[60vh] flex-1 space-y-2 overflow-y-auto px-2 pb-2">
              {c.cards.length === 0 && <p className="px-1 py-4 text-center text-[11px] text-slate-400">Nobody here</p>}
              {c.cards.map((card) => (
                <div key={`${card.kind}-${card.id}`} className={`cursor-pointer rounded-xl border bg-white p-2.5 text-[11px] shadow-sm hover:border-brand-300 dark:bg-slate-900 ${card.overdue ? 'border-danger-300 dark:border-danger-800' : 'border-slate-200 dark:border-slate-800'}`} onClick={() => onOpen(card)}>
                  <div className="flex items-start justify-between gap-1">
                    <p className="font-bold text-slate-900 dark:text-white">{card.name}</p>
                    {card.kind === 'APPLICATION' && ['APPLIED', 'DOCUMENTS', 'TEST'].includes(card.stage) && (
                      <input type="checkbox" checked={selected.includes(card.id)} onChange={() => toggle(card.id)} onClick={(e) => e.stopPropagation()} aria-label={`Select ${card.name}`} />
                    )}
                  </div>
                  <p className="text-slate-500">{card.className || '—'}{card.number ? ` · ${card.number}` : ''}</p>
                  <p className="mt-1 flex items-center gap-1 text-slate-500"><Phone className="h-3 w-3" />{card.phone}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {card.followUpDate && <span className={`rounded px-1.5 py-0.5 ${card.overdue ? 'bg-danger-100 text-danger-700' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>Follow up {date(card.followUpDate)}</span>}
                    {card.testAt && card.stage === 'TEST' && <span className="rounded bg-warning-100 px-1.5 py-0.5 text-warning-800">{card.testResult || dateTime(card.testAt)}</span>}
                    {card.counsellor && <span className="rounded bg-brand-50 px-1.5 py-0.5 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">{card.counsellor}</span>}
                    {card.daysInStage >= 7 && !['ADMITTED', 'LOST'].includes(card.stage) && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-500 dark:bg-slate-800">{card.daysInStage}d here</span>}
                  </div>
                </div>
              ))}
              {c.count > c.cards.length && <p className="text-center text-[10px] text-slate-400">+{c.count - c.cards.length} more — narrow with the filters</p>}
            </div>
          </div>
        ))}
      </div>
      {testFor && <ScheduleTestDialog ids={testFor} onClose={() => setTestFor(null)} onDone={() => { setTestFor(null); setSelected([]); onRefresh(); }} />}
      {messageStage && <MessageDialog stage={messageStage} stages={data.stages} filters={filters} onClose={() => setMessageStage(null)} />}
      {counsellors.length === 0 && <span className="hidden" />}
    </div>
  );
};

const FollowUps = ({ refreshKey, onOpen, counsellors }) => {
  const [counsellorId, setCounsellorId] = useState('');
  const [data, setData] = useState(null);
  useEffect(() => { apiCall(`/admissions/follow-ups${counsellorId ? `?counsellorId=${counsellorId}` : ''}`).then((r) => setData(r.data)).catch(() => setData({ rows: [] })); }, [counsellorId, refreshKey]);
  const cols = [
    { header: 'When', key: 'followUpDate', render: (v, r) => <span className={r.due === 'OVERDUE' ? 'font-bold text-danger-600' : 'font-semibold text-warning-700'}>{r.due === 'OVERDUE' ? `${r.daysOverdue}d overdue` : 'Today'}</span>, exportValue: (r) => (r.due === 'OVERDUE' ? `${r.daysOverdue} days overdue` : 'Today') },
    { header: 'Family', key: 'name', render: (v, r) => <button type="button" onClick={() => onOpen(r)} className="font-semibold text-brand-600">{v}</button>, exportValue: (r) => r.name },
    { header: 'Class', key: 'className' },
    { header: 'Phone', key: 'phone' },
    { header: 'Stage', key: 'stage' },
    { header: 'Counsellor', key: 'counsellor', render: (v) => v || '—' },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select value={counsellorId} onChange={(e) => setCounsellorId(e.target.value)} className={field}><option value="">Everyone</option>{counsellors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        {data && <span className="text-slate-500"><b className="text-danger-600">{data.overdue}</b> overdue · <b className="text-warning-700">{data.today}</b> due today</span>}
      </div>
      {!data ? <Loader2 className="h-5 w-5 animate-spin" /> : data.rows.length === 0 ? <p className="rounded-xl border border-dashed border-success-200 bg-success-50/50 p-4 text-xs text-success-700">No follow-ups due. Set a follow-up date on a family to see it here.</p> : <DataTable columns={cols} data={data.rows} keyField="id" exportName="Admission Follow-ups" pageSize={25} />}
    </div>
  );
};

const Reports = ({ filters }) => {
  const [range, setRange] = useState({ from: '', to: '' });
  const [r, setR] = useState(null);
  useEffect(() => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries({ academicYear: filters.academicYear, ...range }).filter(([, v]) => v))).toString();
    apiCall(`/admissions/report?${qs}`).then((x) => setR(x.data)).catch(() => setR(null));
  }, [filters.academicYear, range]);
  if (!r) return <Loader2 className="h-5 w-5 animate-spin" />;
  const max = Math.max(1, r.funnel[0]?.count || 1);
  const groupCols = (first) => [
    { header: first, key: first === 'Source' ? 'key' : 'name' }, { header: 'Leads', key: 'leads' }, { header: 'Admitted', key: 'admitted' }, { header: 'Lost', key: 'lost' },
    { header: 'Conversion', key: 'conversion', render: (v) => `${v}%`, exportValue: (x) => x.conversion },
  ];
  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-end gap-2">
        <label className="font-semibold">From<input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} className={`${field} ml-1`} /></label>
        <label className="font-semibold">To<input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} className={`${field} ml-1`} /></label>
        <span className="text-slate-500">{r.total} leads · {r.admitted} admitted · {r.lost} lost</span>
      </div>
      <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <p className="mb-2 text-sm font-bold text-slate-900 dark:text-white">Admission funnel</p>
        {r.funnel.map((f) => (
          <div key={f.stage} className="flex items-center gap-3">
            <span className="w-36 shrink-0 text-slate-600 dark:text-slate-300">{f.label}</span>
            <div className="h-6 flex-1 overflow-hidden rounded-md bg-slate-100 dark:bg-slate-800"><div className="flex h-full items-center bg-brand-500 px-2 font-bold text-white" style={{ width: `${Math.max(3, (f.count / max) * 100)}%` }}>{f.count}</div></div>
            <span className="w-14 text-right font-semibold tabular-nums">{f.percent}%</span>
          </div>
        ))}
        <p className="pt-1 text-[11px] text-slate-400">How many families reached (or passed) each stage, as a share of all leads.</p>
      </div>
      <div><p className="mb-1 font-bold">By source</p><DataTable columns={groupCols('Source')} data={r.bySource} keyField="key" exportName="Admissions by Source" /></div>
      <div><p className="mb-1 font-bold">By counsellor</p><DataTable columns={groupCols('Counsellor')} data={r.byCounsellor} keyField="key" exportName="Admissions by Counsellor" /></div>
      {r.lostReasons.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="mb-1 font-bold">Why families were lost</p>
          <ul className="space-y-0.5">{r.lostReasons.map((x) => <li key={x.reason}>{x.reason} — <b>{x.count}</b></li>)}</ul>
        </div>
      )}
    </div>
  );
};

const Seats = ({ onSaved }) => {
  const { notifySuccess, notifyError } = useNotification();
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { apiCall('/admissions/seats').then((r) => setRows(r.data.map((s) => ({ ...s })))).catch(() => setRows([])); }, []);
  const save = async () => {
    setBusy(true);
    try { const r = await apiCall('/admissions/seats', { method: 'PUT', body: { seats: rows.map((x) => ({ className: x.className, academicYear: x.academicYear || '', seats: x.seats, remove: x.remove })) } }); setRows(r.data); notifySuccess('Seats saved'); onSaved(); } catch (e) { notifyError(e.message); } finally { setBusy(false); }
  };
  if (!rows) return <Loader2 className="h-5 w-5 animate-spin" />;
  return (
    <div className="max-w-2xl space-y-3 text-xs">
      <p className="text-slate-500">Seats per class for the admission season. Offers, enrolments and admissions count against them; offering beyond the limit asks for confirmation. Use the class name exactly as families apply for it (e.g. "Class 5").</p>
      {rows.filter((r) => !r.remove).length > 0 && (
        <table className="w-full"><thead className="text-left text-[11px] uppercase text-slate-500"><tr><th className="py-1">Class</th><th>Season</th><th>Seats</th><th>Offered</th><th /></tr></thead>
          <tbody>{rows.map((r, i) => (r.remove ? null : (
            // stable key: keyed by the class name, the row was rebuilt on every keystroke (focus lost)
            <tr key={r.id || `new-${i}`}>
              <td className="py-1 pr-2"><input value={r.className} disabled={Boolean(r.id)} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, className: e.target.value } : x)))} className={`${field} w-full`} /></td>
              <td className="pr-2"><input value={r.academicYear || ''} disabled={Boolean(r.id)} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, academicYear: e.target.value } : x)))} placeholder="any" className={`${field} w-28`} /></td>
              <td className="pr-2"><input type="number" min="0" value={r.seats} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, seats: e.target.value } : x)))} className={`${field} w-20`} /></td>
              <td className="pr-2 tabular-nums">{r.filled ?? '—'}</td>
              <td><button type="button" onClick={() => setRows(rows.map((x, j) => (j === i ? { ...x, remove: true } : x)))} className="text-danger-600">Remove</button></td>
            </tr>
          )))}</tbody></table>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={() => setRows([...rows, { className: '', academicYear: '', seats: 40 }])} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold dark:border-slate-700">+ Add class</button>
        <button type="button" onClick={save} disabled={busy} className="rounded-lg bg-brand-600 px-3 py-1.5 font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save seats'}</button>
      </div>
    </div>
  );
};

/**
 * Admissions → Pipeline: the whole admission season on one screen — the board, follow-ups due,
 * reports (funnel, by source / counsellor, lost reasons) and seats per class.
 */
export const AdmissionPipelinePage = () => {
  const initialTab = new URLSearchParams(window.location.search).get('tab') === 'followups' ? 'followups' : 'board';
  const [tab, setTab] = useState(initialTab);
  const [filters, setFilters] = useState({ search: '', className: '', academicYear: '', counsellorId: '' });
  const [typed, setTyped] = useState('');
  const [counsellors, setCounsellors] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [open, setOpen] = useState(null);
  const [admitting, setAdmitting] = useState(null);
  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  useEffect(() => { apiCall('/admissions/counsellors').then((r) => setCounsellors(r.data || [])).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(() => setFilters((f) => ({ ...f, search: typed.trim() })), 400); return () => clearTimeout(t); }, [typed]);

  const STAGES_FALLBACK = [
    { key: 'ENQUIRY', label: 'Enquiry' }, { key: 'APPLIED', label: 'Applied' }, { key: 'DOCUMENTS', label: 'Documents verified' }, { key: 'TEST', label: 'Test / interview' },
    { key: 'OFFER', label: 'Offer made' }, { key: 'ENROLLED', label: 'Fee paid / enrolled' }, { key: 'ADMITTED', label: 'Admitted' }, { key: 'LOST', label: 'Lost / withdrawn' },
  ];
  const openAdmit = async (card) => {
    try { const r = await apiCall(`/pre-admission/applications/${card.id}`); setOpen(null); setAdmitting(r.data); } catch { /* shown by the API layer */ }
  };
  const TABS = [['board', 'Board', ClipboardList], ['followups', 'Follow-ups', CheckSquare], ['reports', 'Reports', BarChart3], ['seats', 'Seats', Armchair]];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Admission Pipeline</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Every family from first enquiry to admission — click a card to follow up, move it on, or admit.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
        {TABS.map(([k, l, Icon]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === k ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}><Icon className="h-3.5 w-3.5" />{l}</button>
        ))}
        {tab === 'board' && (
          <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
            <div className="relative"><Search className="pointer-events-none absolute left-2 top-2.5 h-3.5 w-3.5 text-slate-400" /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name, phone, application no…" className={`${field} w-56 pl-7`} /></div>
            <input value={filters.className} onChange={(e) => setFilters({ ...filters, className: e.target.value })} placeholder="Class (exact)" className={`${field} w-28`} />
            <input value={filters.academicYear} onChange={(e) => setFilters({ ...filters, academicYear: e.target.value })} placeholder="Season e.g. 2027-2028" className={`${field} w-40`} />
            <select value={filters.counsellorId} onChange={(e) => setFilters({ ...filters, counsellorId: e.target.value })} className={field}><option value="">All counsellors</option>{counsellors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          </div>
        )}
      </div>

      {tab === 'board' && <Board filters={filters} counsellors={counsellors} refreshKey={refreshKey} onOpen={setOpen} onRefresh={refresh} />}
      {tab === 'followups' && <FollowUps refreshKey={refreshKey} onOpen={setOpen} counsellors={counsellors} />}
      {tab === 'reports' && <Reports filters={filters} />}
      {tab === 'seats' && <Seats onSaved={refresh} />}

      {open && <CardDialog key={`${open.kind}-${open.id}`} card={open} stages={STAGES_FALLBACK} counsellors={counsellors} onClose={() => setOpen(null)} onChanged={(close) => { refresh(); if (close) setOpen(null); }} onAdmit={openAdmit} />}
      {admitting && <AdmitModal isOpen application={admitting} onClose={() => setAdmitting(null)} onAdmitted={() => { setAdmitting(null); refresh(); }} />}
    </div>
  );
};

export default AdmissionPipelinePage;
