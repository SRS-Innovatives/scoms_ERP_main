import React, { useEffect, useState } from 'react';
import { Database, Download, Loader2, Send } from 'lucide-react';
import apiCall from '../../services/api';
import { useNotification } from '../../context/NotificationContext';

const STATUS = { OPEN: 'Sent', IN_PROGRESS: 'Being handled', DONE: 'Done', REJECTED: 'Answered' };

/**
 * DPDP rights (Settings): download everything the school holds about you / your child, and ask the school to
 * correct or delete information — the school answers within 30 days.
 */
export const YourDataCard = () => {
  const { success, error: showError } = useNotification();
  const [requests, setRequests] = useState([]);
  const [downloading, setDownloading] = useState(false);
  const [form, setForm] = useState({ type: 'CORRECTION', details: '' });
  const [sending, setSending] = useState(false);

  const loadRequests = () => apiCall('/privacy/requests').then((r) => setRequests(r.data || [])).catch(() => {});
  useEffect(() => { loadRequests(); }, []);

  const download = async () => {
    setDownloading(true);
    try {
      const r = await apiCall('/privacy/my-data');
      const blob = new Blob([JSON.stringify(r.data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `my-school-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      showError(e.message || 'Could not download your data');
    } finally {
      setDownloading(false);
    }
  };

  const send = async (e) => {
    e.preventDefault();
    setSending(true);
    try {
      await apiCall('/privacy/requests', { method: 'POST', body: form });
      success('Sent to the school — they will answer within 30 days');
      setForm({ type: 'CORRECTION', details: '' });
      loadRequests();
    } catch (err) {
      showError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="glass-card p-6 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-4 text-xs">
      <div>
        <h4 className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2"><Database className="w-4 h-4 text-indigo-500" /> Your Data</h4>
        <p className="text-[11px] text-slate-400 mt-0.5">Under India&apos;s Digital Personal Data Protection Act you can get a copy of your data and ask for corrections or deletion.</p>
      </div>
      <button type="button" onClick={download} disabled={downloading} className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold disabled:opacity-50">
        {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Download my data
      </button>

      <form onSubmit={send} className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <p className="font-semibold text-slate-700 dark:text-slate-200">Ask the school to change your information</p>
        <div className="flex gap-2">
          {[['CORRECTION', 'Correct something'], ['DELETION', 'Delete something']].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setForm({ ...form, type: k })} className={`rounded-full px-3 py-1.5 font-semibold ${form.type === k ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'border border-slate-200 dark:border-slate-700'}`}>{l}</button>
          ))}
        </div>
        <textarea aria-label="What should change" rows={3} maxLength={2000} value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} placeholder="Which information, and what should change? e.g. My father's mobile number changed to …" className="w-full rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900" />
        <div className="flex justify-end">
          <button type="submit" disabled={sending || form.details.trim().length < 10} className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-xl font-bold disabled:opacity-50 dark:bg-white dark:text-slate-900"><Send className="w-3.5 h-3.5" /> Send to school</button>
        </div>
      </form>

      {requests.length > 0 && (
        <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <p className="font-semibold text-slate-700 dark:text-slate-200">Your requests</p>
          {requests.map((r) => (
            <div key={r.id} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <div className="flex justify-between gap-2"><span className="font-semibold">{r.type === 'DELETION' ? 'Delete' : 'Correct'} — {STATUS[r.status] || r.status}</span><span className="text-slate-400">{new Date(r.createdAt).toLocaleDateString('en-IN')}</span></div>
              <p className="mt-1 text-slate-600 dark:text-slate-300">{r.details}</p>
              {r.response && <p className="mt-1 text-emerald-700 dark:text-emerald-400">School: {r.response}</p>}
              {!r.response && <p className="mt-1 text-slate-400">The school answers by {new Date(r.dueAt).toLocaleDateString('en-IN')}.</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default YourDataCard;
