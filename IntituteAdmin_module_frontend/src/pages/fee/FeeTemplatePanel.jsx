import React, { useEffect, useState, useCallback } from 'react';
import { Loader2, Check, Plus } from 'lucide-react';
import apiCall from '../../services/api';
import { useNotification } from '../../context/NotificationContext';

const field = 'p-2.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl';
const Pill = ({ exists, children }) => (
  <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] ${exists ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400' : 'bg-emerald-50 font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'}`}>
    {exists ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}{children}
  </span>
);

/**
 * Fee Policy → "Start from a template": the ready-made set-up for a School / College / Autonomous
 * college / University. Shows what would be ADDED (green) and what is already there (grey) — nothing
 * existing is ever changed — and, optionally, which policy settings would change. `onApplied` reloads
 * the policy on the page after an apply that included the policy.
 */
export const FeeTemplatePanel = ({ onApplied }) => {
  const { notifySuccess, notifyError, notifyInfo } = useNotification();
  const [type, setType] = useState('');
  const [data, setData] = useState(null);
  const [includePolicy, setIncludePolicy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback((t) => {
    setLoading(true);
    apiCall(`/fees/templates${t ? `?type=${t}` : ''}`)
      .then((r) => { setData(r.data); setType(r.data.preview.type); })
      .catch((e) => notifyError(e.message))
      .finally(() => setLoading(false));
  }, [notifyError]);
  useEffect(() => { load(''); }, [load]);

  const apply = async () => {
    setBusy(true);
    try {
      const r = await apiCall('/fees/templates/apply', { method: 'POST', body: { type, includePolicy } });
      const changed = r.data.created.categories + r.data.created.heads + r.data.created.schemes + r.data.policyChanged.length;
      (changed ? notifySuccess : notifyInfo)(r.message, 'Fee Template');
      if (r.data.policyChanged.length && onApplied) onApplied();
      load(type);
    } catch (e) { notifyError(e.message); } finally { setBusy(false); }
  };

  if (loading && !data) return <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading templates…</div>;
  if (!data) return null;
  const p = data.preview;
  const toAdd = p.categories.filter((x) => !x.exists).length + p.heads.filter((x) => !x.exists).length + p.schemes.filter((x) => !x.exists).length;

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Template
          <select value={type} onChange={(e) => load(e.target.value)} className={`${field} mt-1 block`}>
            {data.templates.map((t) => <option key={t.type} value={t.type}>{t.label}{t.type === data.institutionType ? ' (your type)' : ''}</option>)}
          </select>
        </label>
        {loading && <Loader2 className="mb-3 h-4 w-4 animate-spin text-indigo-600" />}
      </div>
      <p className="text-slate-600 dark:text-slate-300">{p.description}</p>

      <div className="space-y-2">
        <p className="font-semibold text-slate-700 dark:text-slate-200">Fee heads</p>
        <div className="flex flex-wrap gap-1.5">{p.heads.map((h) => <Pill key={h.code} exists={h.exists}>{h.name}{h.mandatory ? '' : ' (optional)'}</Pill>)}</div>
        <p className="font-semibold text-slate-700 dark:text-slate-200">Fee categories</p>
        <div className="flex flex-wrap gap-1.5">{p.categories.map((c) => <Pill key={c.code} exists={c.exists}>{c.name}</Pill>)}</div>
        <p className="font-semibold text-slate-700 dark:text-slate-200">Concession schemes</p>
        <div className="flex flex-wrap gap-1.5">{p.schemes.map((s) => <Pill key={s.code} exists={s.exists}>{s.name} · {s.valueType === 'PERCENT' ? `${s.value}%` : `₹${s.value}`}</Pill>)}</div>
        <p className="text-[11px] text-slate-500"><span className="font-semibold text-emerald-700 dark:text-emerald-300">Green</span> will be added; grey is already set up and is left exactly as it is. Amounts per class are set in the Fee Structure Builder.</p>
      </div>

      <label className="flex items-start gap-2.5 cursor-pointer">
        <input type="checkbox" checked={includePolicy} onChange={(e) => setIncludePolicy(e.target.checked)} className="mt-0.5 h-4 w-4 rounded text-indigo-600" />
        <span>
          <span className="font-semibold text-slate-800 dark:text-slate-200">Also use this template's Fee Policy settings</span>
          <span className="block text-[11px] text-slate-500">{p.policyChanges.length ? `${p.policyChanges.length} setting(s) would change:` : 'Your policy already matches this template.'}</span>
        </span>
      </label>
      {includePolicy && p.policyChanges.length > 0 && (
        <ul className="ml-6 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
          {p.policyChanges.map((c) => <li key={c.key}><b>{c.label}:</b> {c.from} → <span className="font-semibold text-indigo-700 dark:text-indigo-300">{c.to}</span></li>)}
        </ul>
      )}

      <button type="button" onClick={apply} disabled={busy || (!toAdd && !(includePolicy && p.policyChanges.length))} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 font-bold text-white hover:bg-indigo-700 disabled:opacity-40">
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {toAdd || (includePolicy && p.policyChanges.length) ? `Apply ${p.label} template${toAdd ? ` — add ${toAdd} item(s)` : ''}` : 'Everything is already set up'}
      </button>
    </div>
  );
};

export default FeeTemplatePanel;
