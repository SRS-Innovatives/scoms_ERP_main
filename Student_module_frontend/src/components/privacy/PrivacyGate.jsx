import React, { useEffect, useState } from 'react';
import { ShieldCheck, Loader2 } from 'lucide-react';
import apiCall from '../../services/api';

/**
 * DPDP Act: before using the portal, a student / parent reads and accepts the school's privacy notice (once per
 * notice version; a parent accepts for their children). Shows the page normally when already accepted, or when
 * the server is older (no notice endpoint) — the portal never locks people out over this.
 */
export const PrivacyGate = ({ children }) => {
  const [state, setState] = useState({ loading: true, required: false, notice: null });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [agreed, setAgreed] = useState(false);

  useEffect(() => {
    apiCall('/privacy/notice')
      .then((r) => setState({ loading: false, required: Boolean(r.data?.required), notice: r.data?.notice }))
      .catch(() => setState({ loading: false, required: false, notice: null }));
  }, []);

  if (state.loading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-indigo-600" /></div>;
  if (!state.required || !state.notice) return children;

  const accept = async () => {
    setSaving(true);
    setError('');
    try {
      await apiCall('/privacy/consent', { method: 'POST' });
      setState((s) => ({ ...s, required: false }));
    } catch (e) {
      setError(e.message || 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };
  const n = state.notice;
  return (
    <div className="mx-auto max-w-3xl">
      <div className="glass-card space-y-5 rounded-3xl border border-slate-200 p-6 dark:border-slate-800">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600 dark:bg-indigo-950"><ShieldCheck className="h-6 w-6" /></div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{n.title}</h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{n.intro}</p>
          </div>
        </div>
        <div className="max-h-[55vh] space-y-4 overflow-y-auto rounded-2xl bg-slate-50 p-4 text-sm dark:bg-slate-900/60">
          {n.sections.map((s) => (
            <section key={s.heading}>
              <h2 className="font-bold text-slate-800 dark:text-slate-100">{s.heading}</h2>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-slate-600 dark:text-slate-300">{s.points.map((p) => <li key={p}>{p}</li>)}</ul>
            </section>
          ))}
          <p className="text-[11px] text-slate-400">Notice version {n.version}</p>
        </div>
        <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1" />
          <span>I have read this notice and agree to my school using my (my child&apos;s) personal data as described. A parent agrees for their child.</span>
        </label>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <button type="button" onClick={accept} disabled={!agreed || saving} className="w-full rounded-2xl bg-indigo-600 py-3 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
          {saving ? 'Saving…' : 'I agree — continue'}
        </button>
      </div>
    </div>
  );
};

export default PrivacyGate;
