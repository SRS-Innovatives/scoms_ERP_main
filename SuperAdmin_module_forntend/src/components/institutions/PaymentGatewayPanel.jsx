import React, { useCallback, useEffect, useState } from 'react';
import { CreditCard, Loader2, ShieldCheck, CheckCircle2, XCircle, Power, Trash2, Copy, PlugZap, AlertTriangle } from 'lucide-react';
import { apiCall } from '../../services/api';
import { useNotification } from '../../context/NotificationContext';
import ErrorState from '../common/ErrorState';

/**
 * Super Admin → Institution → Payment Gateway. Each institution collects fees into its OWN merchant
 * account (Razorpay / PhonePe / Paytm). Keys are saved encrypted and never shown again; saving tests
 * them at once, and only a gateway whose test passed can be switched on. The Institute Admin only
 * sees the status. Backend: shared/payments/gateways.js.
 */
const PROVIDERS = [
  {
    key: 'RAZORPAY', label: 'Razorpay', hint: 'Razorpay Dashboard → Account & Settings → API Keys',
    fields: [
      { name: 'merchantId', label: 'Key ID', placeholder: 'rzp_live_… or rzp_test_…' },
      { name: 'secret', label: 'Key Secret', secret: true },
    ],
  },
  {
    key: 'PHONEPE', label: 'PhonePe', hint: 'PhonePe Business Dashboard → Developer Settings',
    variants: {
      v2: [
        { name: 'merchantId', label: 'Client ID' },
        { name: 'secret', label: 'Client Secret', secret: true },
        { name: 'clientVersion', label: 'Client Version', config: true, placeholder: '1' },
      ],
      v1: [
        { name: 'merchantId', label: 'Merchant ID (MID)' },
        { name: 'secret', label: 'Salt Key', secret: true },
        { name: 'saltIndex', label: 'Salt Index', config: true, placeholder: '1' },
      ],
    },
  },
  {
    key: 'PAYTM', label: 'Paytm', hint: 'Paytm for Business → Developer Settings → API Keys',
    fields: [
      { name: 'merchantId', label: 'MID' },
      { name: 'secret', label: 'Merchant Key (16 characters)', secret: true },
      { name: 'websiteName', label: 'Website name (optional)', config: true, placeholder: 'WEBSTAGING for Test, DEFAULT for Live' },
      { name: 'host', label: 'Gateway host (only for older MIDs)', config: true, placeholder: 'https://secure.paytmpayments.com' },
    ],
  },
];

const inputCls = 'w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs';
const fmt = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

const ProviderCard = ({ provider, saved, canEdit, busy, onSave, onTest, onActivate, onRemove }) => {
  const [apiVersion, setApiVersion] = useState(saved?.config?.apiVersion || 'v2');
  const [form, setForm] = useState({});
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setForm({
      environment: saved?.environment || 'TEST',
      merchantId: saved?.merchantId || '',
      secret: '',
      clientVersion: saved?.config?.clientVersion || '1',
      saltIndex: saved?.config?.saltIndex || '1',
      websiteName: saved?.config?.websiteName || '',
      host: saved?.config?.host || '',
    });
    setApiVersion(saved?.config?.apiVersion || 'v2');
  }, [saved]);

  const fields = provider.variants ? provider.variants[apiVersion] : provider.fields;
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const submit = (e) => {
    e.preventDefault();
    const config = {};
    fields.filter((f) => f.config).forEach((f) => { if (form[f.name] !== '') config[f.name] = form[f.name]; });
    if (provider.key === 'PHONEPE') config.apiVersion = apiVersion;
    onSave(provider.key, { environment: form.environment, merchantId: form.merchantId, secret: form.secret, config });
  };

  return (
    <div className={`rounded-2xl border p-4 space-y-3 ${saved?.isActive ? 'border-success-300 dark:border-success-800 bg-success-50/50 dark:bg-success-950/20' : 'border-slate-200 dark:border-slate-700'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-brand-600" />
          <span className="font-bold text-sm text-slate-900 dark:text-white">{provider.label}</span>
          {saved?.isActive && <span className="px-2 py-0.5 rounded-full bg-success-600 text-white text-[10px] font-bold">IN USE</span>}
          {saved && <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${saved.environment === 'LIVE' ? 'bg-danger-100 text-danger-700 dark:bg-danger-950 dark:text-danger-300' : 'bg-warning-100 text-warning-800 dark:bg-warning-950 dark:text-warning-300'}`}>{saved.environment === 'LIVE' ? 'LIVE — real money' : 'TEST — sandbox'}</span>}
        </div>
        {!saved && <span className="text-[11px] text-slate-400">Not set up</span>}
      </div>

      {saved && (
        <div className="text-[11px] space-y-1">
          <p className="text-slate-500">ID: <span className="font-mono text-slate-800 dark:text-slate-200">{saved.merchantId}</span> · Secret: {saved.secretSaved ? 'saved (hidden)' : '—'}</p>
          {saved.lastTestAt ? (
            <p className={`flex items-start gap-1 ${saved.lastTestOk ? 'text-success-700 dark:text-success-400' : 'text-danger-700 dark:text-danger-400'}`}>
              {saved.lastTestOk ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-px" /> : <XCircle className="w-3.5 h-3.5 shrink-0 mt-px" />}
              <span>{saved.lastTestMessage} <span className="text-slate-400">({new Date(saved.lastTestAt).toLocaleString('en-IN')})</span></span>
            </p>
          ) : <p className="text-warning-700">Not tested yet.</p>}
        </div>
      )}

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setOpen((o) => !o)} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold">{saved ? (open ? 'Close' : 'Change keys') : (open ? 'Close' : 'Set up')}</button>
          {saved && <button type="button" disabled={busy} onClick={() => onTest(provider.key)} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"><PlugZap className="w-3.5 h-3.5" /> Test connection</button>}
          {saved && !saved.isActive && <button type="button" disabled={busy || !saved.lastTestOk} title={saved.lastTestOk ? '' : 'Test connection must pass first'} onClick={() => onActivate(provider.key)} className="px-3 py-1.5 rounded-lg bg-success-600 hover:bg-success-700 text-white text-[11px] font-bold flex items-center gap-1 disabled:opacity-40"><Power className="w-3.5 h-3.5" /> Use for payments</button>}
          {saved && !saved.isActive && <button type="button" disabled={busy} onClick={() => onRemove(provider.key)} className="px-3 py-1.5 rounded-lg text-danger-600 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"><Trash2 className="w-3.5 h-3.5" /> Remove</button>}
        </div>
      )}

      {canEdit && open && (
        <form onSubmit={submit} className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700">
          <p className="text-[11px] text-slate-500">Where to find them: {provider.hint}</p>
          {provider.variants && (
            <div className="flex gap-2 text-[11px]">
              {[['v2', 'Client ID + Secret (new accounts)'], ['v1', 'Merchant ID + Salt Key (older accounts)']].map(([v, l]) => (
                <button key={v} type="button" onClick={() => setApiVersion(v)} className={`px-3 py-1.5 rounded-lg border font-bold ${apiVersion === v ? 'bg-brand-600 border-brand-600 text-white' : 'border-slate-200 dark:border-slate-700'}`}>{l}</button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="block font-semibold mb-1">Mode</span>
              <select value={form.environment} onChange={(e) => set('environment', e.target.value)} className={inputCls}>
                <option value="TEST">Test (sandbox — no real money)</option>
                <option value="LIVE">Live (real payments)</option>
              </select>
            </label>
            {fields.map((f) => (
              <label key={f.name} className="block">
                <span className="block font-semibold mb-1">{f.label}</span>
                <input
                  type={f.secret ? 'password' : 'text'}
                  autoComplete={f.secret ? 'new-password' : 'off'}
                  value={form[f.name] ?? ''}
                  placeholder={f.secret && saved?.secretSaved ? 'Saved — leave blank to keep it' : f.placeholder || ''}
                  onChange={(e) => set(f.name, e.target.value)}
                  className={`${inputCls} ${f.secret ? '' : 'font-mono'}`}
                />
              </label>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-slate-400 flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" /> Saved encrypted. Tested straight away — no money is taken.</p>
            <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold disabled:opacity-50">{busy ? 'Saving…' : 'Save and test'}</button>
          </div>
        </form>
      )}
    </div>
  );
};

const PaymentGatewayPanel = ({ institutionId }) => {
  const { success, error: showError, warning } = useNotification();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const base = `/api/v1/super-admin/institutions/${institutionId}`;

  const load = useCallback(() => {
    setLoading(true);
    setFailed(false);
    apiCall(`${base}/payment-gateways`)
      .then((r) => setData(r.data))
      .catch((err) => { showError(err.message || 'Could not load the payment gateway', 'Load Failed'); setFailed(true); })
      .finally(() => setLoading(false));
  }, [base, showError]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn, okTitle) => {
    setBusy(true);
    try {
      const r = await fn();
      setData((d) => ({ ...d, ...r.data }));
      const res = r.data?.result;
      if (res && res.ok === false) warning(r.message, 'Test failed');
      else success(r.message, okTitle);
    } catch (err) {
      showError(err.message || 'Something went wrong', 'Not saved');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-brand-600" /></div>;
  if (failed || !data) return <ErrorState onRetry={load} />;

  const saved = Object.fromEntries((data.gateways || []).map((g) => [g.provider, g]));
  const active = (data.gateways || []).find((g) => g.isActive);
  const s = data.last30Days || {};

  return (
    <div className="space-y-5 text-xs">
      <div>
        <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">Online payment gateway</h3>
        <p className="text-[11px] text-slate-500 mt-0.5">Fees paid online go straight into this institution&apos;s own merchant account. Only the Super Admin can enter or change the keys; the Institute Admin sees the status.</p>
      </div>

      <div className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${active ? 'border-success-200 dark:border-success-900 bg-success-50 dark:bg-success-950/30' : 'border-warning-200 dark:border-warning-900 bg-warning-50 dark:bg-warning-950/30'}`}>
        <div>
          {active ? (
            <p className="font-bold text-success-800 dark:text-success-200">Online payments use {active.label} ({active.environment === 'LIVE' ? 'Live' : 'Test mode — no real money'})</p>
          ) : (
            <p className="font-bold text-warning-800 dark:text-warning-200 flex items-center gap-1"><AlertTriangle className="w-4 h-4" /> No gateway switched on — {data.readiness?.simulated ? 'only test payments work on this server' : 'students are asked to pay at the fee office'}</p>
          )}
          <p className="text-[11px] text-slate-500 mt-1">Last 30 days: {s.PAID?.count || 0} paid ({fmt(s.PAID?.amount)}) · {s.CREATED?.count || 0} waiting · {s.FAILED?.count || 0} failed</p>
        </div>
        {active && data.canEdit && (
          <button type="button" disabled={busy} onClick={() => window.confirm('Switch online payments off for this institution? Payments already started still complete.') && run(() => apiCall(`${base}/payment-gateways-active`, { method: 'POST', body: { provider: null } }), 'Switched off')} className="px-3 py-1.5 rounded-lg border border-danger-300 text-danger-700 dark:text-danger-300 font-bold disabled:opacity-50">Switch off</button>
        )}
      </div>

      {!data.canEdit && <p className="text-[11px] text-slate-500">You can look at this page; only a Super Admin can change payment keys.</p>}

      <div className="grid grid-cols-1 gap-3">
        {PROVIDERS.map((p) => (
          <ProviderCard
            key={p.key}
            provider={p}
            saved={saved[p.key]}
            canEdit={data.canEdit}
            busy={busy}
            onSave={(prov, body) => run(() => apiCall(`${base}/payment-gateways/${prov.toLowerCase()}`, { method: 'PUT', body }), 'Saved')}
            onTest={(prov) => run(() => apiCall(`${base}/payment-gateways/${prov.toLowerCase()}/test`, { method: 'POST' }), 'Connection works')}
            onActivate={(prov) => window.confirm(`Use ${p.label} for all new online payments of this institution?`) && run(() => apiCall(`${base}/payment-gateways-active`, { method: 'POST', body: { provider: prov } }), 'Switched on')}
            onRemove={(prov) => window.confirm(`Remove the saved ${p.label} keys?`) && run(() => apiCall(`${base}/payment-gateways/${prov.toLowerCase()}`, { method: 'DELETE' }), 'Removed')}
          />
        ))}
      </div>

      <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
        <p className="font-bold text-slate-800 dark:text-slate-200">Webhook address (paste in the gateway&apos;s dashboard)</p>
        <p className="text-[11px] text-slate-500">Optional but recommended — the gateway tells SCOMS about a payment even if the payer closes the page. Payments are also re-checked automatically every few minutes.</p>
        {Object.entries(data.webhookUrls || {}).map(([prov, url]) => (
          <div key={prov} className="flex items-center gap-2">
            <span className="w-20 font-semibold">{PROVIDERS.find((p) => p.key === prov)?.label}</span>
            <code className="flex-1 min-w-0 truncate font-mono text-[11px] bg-slate-50 dark:bg-slate-800 px-2 py-1 rounded">{url}</code>
            <button type="button" onClick={() => navigator.clipboard?.writeText(url).then(() => success('Copied', 'Webhook'))} className="p-1.5 rounded border border-slate-200 dark:border-slate-700" aria-label={`Copy ${prov} webhook`}><Copy className="w-3.5 h-3.5" /></button>
          </div>
        ))}
      </div>
    </div>
  );
};

export default PaymentGatewayPanel;
