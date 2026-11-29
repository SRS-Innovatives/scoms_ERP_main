import React, { useEffect, useState } from 'react';
import { Loader2, Archive, Save, Play } from 'lucide-react';
import { apiCall } from '../../services/api';
import { useNotification } from '../../context/NotificationContext';

const ROWS = [
  ['formerStudents', 'Former students (sensitive details cleared)'],
  ['auditLogs', 'Activity / login records'],
  ['smsLogs', 'SMS records'],
  ['emailLogs', 'Email records'],
  ['whatsappLogs', 'WhatsApp records'],
  ['expiredCodes', 'Expired login / reset codes'],
];

/**
 * Security Center → "Data retention" (DPDP Act): how long personal data is kept, what a run would remove now, and
 * whether the daily run really deletes (off = preview only). Former students keep their admission register entry,
 * marks and fee records — only sensitive details, documents and logins are removed.
 */
export const RetentionCard = () => {
  const { success, error: showError } = useNotification();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState('');
  const base = '/api/v1/super-admin/privacy/retention';
  const load = () => apiCall(base).then((r) => { setData(r.data); setForm(r.data.settings); }).catch((e) => showError(e.message));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy('save');
    try { await apiCall(base, { method: 'PUT', body: form }); success('Retention settings saved', 'Privacy'); load(); } catch (e) { showError(e.message); } finally { setBusy(''); }
  };
  const runNow = async (apply) => {
    if (apply && !window.confirm('Permanently remove the data listed under "Would remove now"? This cannot be undone. Take a database backup first.')) return;
    setBusy(apply ? 'apply' : 'preview');
    try { const r = await apiCall(`${base}/run`, { method: 'POST', body: { apply } }); success(r.message, 'Privacy'); load(); } catch (e) { showError(e.message); } finally { setBusy(''); }
  };

  if (!data || !form) return <div className="glass-card rounded-2xl border border-slate-200 p-6 dark:border-slate-800"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  const num = (k, label, min, max) => (
    <label className="flex items-center justify-between gap-2 text-xs">{label}
      <span className="flex items-center gap-1"><input type="number" min={min} max={max} aria-label={label} value={form[k]} onChange={(e) => setForm({ ...form, [k]: Number(e.target.value) })} className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900" /> years</span>
    </label>
  );
  const last = data.settings.lastRun;
  return (
    <div className="glass-card space-y-4 rounded-2xl border border-slate-200 p-6 text-xs dark:border-slate-800">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"><Archive className="h-4 w-4 text-brand-500" /> Data Retention (DPDP Act)</h3>
        <p className="mt-1 text-[11px] text-slate-500">Personal data is kept only as long as needed. Former students keep their admission register entry, marks and fee records (required by law); their documents, health / discipline / counselling notes, Aadhaar, bank, community, income, contact details and logins are removed. Bus positions are kept 30 days.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          {num('formerStudentYears', 'Former students — after leaving', 3, 30)}
          {num('auditLogYears', 'Activity / login records', 1, 10)}
          {num('messageLogYears', 'SMS / email / WhatsApp records', 1, 10)}
          <label className="flex items-start gap-2 pt-2">
            <input type="checkbox" checked={form.autoApply} onChange={(e) => setForm({ ...form, autoApply: e.target.checked })} className="mt-0.5" />
            <span><b>Apply automatically every night</b> — off = the nightly run only counts (preview). Turn on after checking the preview and taking a backup.</span>
          </label>
          <div className="flex justify-end"><button type="button" onClick={save} disabled={!!busy} className="flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 font-bold text-white disabled:opacity-50"><Save className="h-3.5 w-3.5" /> Save</button></div>
        </div>
        <div className="space-y-1.5 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <p className="font-bold text-slate-700 dark:text-slate-200">Would remove now</p>
          {ROWS.map(([k, l]) => <div key={k} className="flex justify-between"><span className="text-slate-500">{l}</span><span className="font-mono font-bold">{data.preview[k] ?? 0}</span></div>)}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => runNow(false)} disabled={!!busy} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold dark:border-slate-700">{busy === 'preview' ? '…' : 'Preview'}</button>
            <button type="button" onClick={() => runNow(true)} disabled={!!busy} className="flex items-center gap-1 rounded-lg bg-danger-600 px-3 py-1.5 font-bold text-white disabled:opacity-50"><Play className="h-3.5 w-3.5" /> Remove now</button>
          </div>
        </div>
      </div>
      <p className="text-[11px] text-slate-400">{last ? `Last run ${new Date(last.at).toLocaleString('en-IN')} — ${last.applied ? 'applied' : 'preview only'}.` : 'Not run yet — the nightly run starts after 2 AM.'}</p>
    </div>
  );
};

export default RetentionCard;
