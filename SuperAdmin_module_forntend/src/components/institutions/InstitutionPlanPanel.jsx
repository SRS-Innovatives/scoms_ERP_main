import React, { useEffect, useState, useCallback } from 'react';
import { Loader2, ArrowRightLeft, RotateCcw, FileText, CalendarClock, AlertTriangle } from 'lucide-react';
import Modal from '../modals/Modal';
import { useNotification } from '../../context/NotificationContext';
import subscriptionService from '../../services/subscriptionService';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const date = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const field = 'mt-1 w-full p-2.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl';

/**
 * Super Admin → Institution → Subscription: which plan it is on (and add-ons, customised or not, the
 * renewal date, a change waiting for renewal), "Change plan" with a preview of what switches on/off and
 * the price, "Reset to plan", and "Invoice from plan".
 */
export const InstitutionPlanPanel = ({ institutionId, onChanged }) => {
  const { success, error: showError } = useNotification();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [change, setChange] = useState(null); // { planId, addOns, when, createDifferenceInvoice }
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [invoice, setInvoice] = useState(null); // invoice preview

  const load = useCallback(() => {
    setLoading(true);
    subscriptionService.getInstitutionPlan(institutionId)
      .then((r) => setData(r.data))
      .catch((e) => showError(e.message))
      .finally(() => setLoading(false));
  }, [institutionId, showError]);
  useEffect(() => { load(); }, [load]);

  // preview whenever the choice changes
  useEffect(() => {
    if (!change?.planId) { setPreview(null); return undefined; }
    let alive = true;
    setPreviewing(true);
    subscriptionService.previewInstitutionPlan(institutionId, { planId: change.planId, addOns: change.addOns, when: change.when || undefined })
      .then((r) => { if (alive) setPreview(r.data); })
      .catch((e) => { if (alive) { setPreview(null); showError(e.message); } })
      .finally(() => { if (alive) setPreviewing(false); });
    return () => { alive = false; };
  }, [change, institutionId, showError]);

  const done = (msg) => { success(msg, 'Plan'); load(); if (onChanged) onChanged(); };

  const apply = async () => {
    setBusy(true);
    try {
      const r = await subscriptionService.changeInstitutionPlan(institutionId, { planId: change.planId, addOns: change.addOns, when: preview.effective, createDifferenceInvoice: change.createDifferenceInvoice });
      setChange(null);
      done(r.message);
    } catch (e) { showError(e.message); } finally { setBusy(false); }
  };
  const reset = async () => {
    setBusy(true);
    try { const r = await subscriptionService.resetInstitutionPlan(institutionId); done(r.message); } catch (e) { showError(e.message); } finally { setBusy(false); }
  };
  const cancelPending = async () => {
    setBusy(true);
    try { const r = await subscriptionService.cancelPendingPlan(institutionId); done(r.message); } catch (e) { showError(e.message); } finally { setBusy(false); }
  };
  const openInvoice = async () => {
    setBusy(true);
    try { const r = await subscriptionService.previewPlanInvoice({ institutionId }); setInvoice(r.data); } catch (e) { showError(e.message); } finally { setBusy(false); }
  };
  const createInvoice = async () => {
    setBusy(true);
    try {
      const r = await subscriptionService.generatePlanInvoice({ institutionId, includeSetupFee: invoice.includeSetupFee });
      setInvoice(null);
      done(r.message);
    } catch (e) { showError(e.message); } finally { setBusy(false); }
  };

  if (loading && !data) return <div className="flex items-center gap-2 p-4 text-xs text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading plan…</div>;
  if (!data) return null;
  const s = data.status;
  const current = data.plans.find((p) => p.id === data.institution.planId);

  return (
    <div className="glass-card space-y-4 rounded-2xl border border-slate-200 p-5 text-xs dark:border-slate-800">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase text-slate-500">Plan</p>
          {s.onPlan ? (
            <p className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {s.plan.name}{s.addOns.length > 0 && <span className="text-sm font-semibold text-slate-500"> + {s.addOns.map((a) => a.name).join(', ')}</span>}
              {s.customised && <span className="ml-2 rounded-full bg-warning-100 px-2 py-0.5 text-[11px] font-bold text-warning-800 dark:bg-warning-950/50 dark:text-warning-300">customised</span>}
              {s.plan.kind === 'CUSTOM' && <span className="ml-2 rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-bold text-brand-700 dark:bg-brand-950/50 dark:text-brand-300">custom plan</span>}
            </p>
          ) : <p className="text-lg font-bold text-slate-500">No plan — modules set by hand</p>}
          <p className="text-slate-500">{s.students} active students{s.studentLimit ? ` of ${s.studentLimit}` : ''} · renews {date(s.renewalDate)}</p>
          {s.nearLimit && <p className="mt-1 flex items-center gap-1 font-semibold text-warning-700"><AlertTriangle className="h-3.5 w-3.5" />{s.overLimit ? 'Over' : 'Near'} the student limit ({s.usagePercent}%)</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setChange({ planId: data.institution.planId || '', addOns: data.institution.planAddOns || [], when: '', createDifferenceInvoice: true })} className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 font-bold text-white hover:bg-brand-700">
            <ArrowRightLeft className="h-4 w-4" /> {s.onPlan ? 'Change plan' : 'Choose a plan'}
          </button>
          {s.customised && (
            <button type="button" onClick={reset} disabled={busy} className="inline-flex items-center gap-1.5 rounded-xl border border-warning-300 px-3.5 py-2 font-semibold text-warning-800 disabled:opacity-50 dark:border-warning-800 dark:text-warning-300">
              <RotateCcw className="h-4 w-4" /> Reset to plan
            </button>
          )}
          {s.onPlan && (
            <button type="button" onClick={openInvoice} disabled={busy} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 font-semibold text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200">
              <FileText className="h-4 w-4" /> Invoice from plan
            </button>
          )}
        </div>
      </div>

      {data.pending && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200 bg-brand-50 p-3 dark:border-brand-900 dark:bg-brand-950/30">
          <span className="flex items-center gap-1.5 text-brand-900 dark:text-brand-200"><CalendarClock className="h-4 w-4" /> Moves to <b>{data.pending.planName}</b> on {date(data.pending.effectiveDate)} (renewal).</span>
          <button type="button" onClick={cancelPending} disabled={busy} className="font-semibold text-brand-700 underline dark:text-brand-300">Cancel this change</button>
        </div>
      )}

      {data.currentQuote && current && (
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
          <p className="mb-1 font-semibold text-slate-700 dark:text-slate-200">Yearly amount now: {inr(data.currentQuote.annual)} + GST{data.currentQuote.minimumApplied ? ' (the yearly minimum)' : ''}</p>
          <ul className="space-y-0.5 text-slate-600 dark:text-slate-300">
            {data.currentQuote.lines.map((l) => <li key={l.label}>{l.label}: {l.qty > 1 ? `${l.qty} × ${inr(l.rate)} = ` : ''}{inr(l.amount)}</li>)}
          </ul>
        </div>
      )}

      <Modal isOpen={Boolean(change)} onClose={() => setChange(null)} title="Change plan" maxWidth="max-w-2xl">
        {change && (
          <div className="space-y-3 text-xs">
            <label className="block font-semibold">Plan
              <select value={change.planId} onChange={(e) => setChange({ ...change, planId: e.target.value })} className={field}>
                <option value="">Choose a plan…</option>
                {data.plans.map((p) => <option key={p.id} value={p.id}>{p.name}{p.kind === 'CUSTOM' ? ' (custom)' : ''} — {inr(p.price.perStudent)}/student, min {inr(p.price.minAnnual)}</option>)}
              </select>
            </label>
            {data.addOns.length > 0 && (
              <div>
                <p className="mb-1 font-semibold">Add-ons</p>
                <div className="flex flex-wrap gap-2">
                  {data.addOns.map((a) => (
                    <label key={a.code} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2 py-1 dark:border-slate-700">
                      <input type="checkbox" checked={change.addOns.includes(a.code)} onChange={() => setChange({ ...change, addOns: change.addOns.includes(a.code) ? change.addOns.filter((c) => c !== a.code) : [...change.addOns, a.code] })} />
                      {a.name} <span className="text-slate-500">{a.pricePerStudent ? `+${inr(a.pricePerStudent)}` : inr(a.flatPrice)}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {previewing && <p className="flex items-center gap-2 text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Working out the change…</p>}
            {preview && !previewing && (
              <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                {preview.unchanged ? <p className="text-slate-600">No modules change.</p> : (
                  <>
                    {preview.changes.modulesOn.length > 0 && <p className="text-success-700"><b>Will switch on:</b> {preview.changes.modulesOn.map((m) => m.label).join(', ')}</p>}
                    {preview.changes.modulesOff.length > 0 && <p className="text-danger-700"><b>Will switch off:</b> {preview.changes.modulesOff.map((m) => m.label).join(', ')} — the data is kept, only hidden</p>}
                    {(preview.changes.featuresOn.length + preview.changes.featuresOff.length) > 0 && <p className="text-slate-600">Sub-modules: {preview.changes.featuresOn.length} on, {preview.changes.featuresOff.length} off</p>}
                  </>
                )}
                {preview.lostExtras.length > 0 && <p className="text-warning-700">Extras ticked by hand that go away: {preview.lostExtras.map((m) => m.label).join(', ')}</p>}
                <p className="text-slate-700 dark:text-slate-200"><b>New yearly amount:</b> {inr(preview.quote.annual)} + GST{preview.quote.minimumApplied ? ' (the yearly minimum)' : ''}{preview.currentQuote ? ` (now ${inr(preview.currentQuote.annual)})` : ''} · {preview.quote.studentCount} students</p>
                {preview.studentLimit?.over && <p className="text-warning-700">This plan's limit is {preview.studentLimit.limit} students — they have {preview.studentLimit.students} (a warning only).</p>}
                <div className="flex flex-wrap gap-3">
                  <label className="flex items-center gap-1.5"><input type="radio" name="when" checked={preview.effective === 'NOW'} onChange={() => setChange({ ...change, when: 'NOW' })} /> Apply now</label>
                  <label className={`flex items-center gap-1.5 ${preview.renewalDate ? '' : 'opacity-40'}`}><input type="radio" name="when" disabled={!preview.renewalDate} checked={preview.effective === 'RENEWAL'} onChange={() => setChange({ ...change, when: 'RENEWAL' })} /> At renewal ({date(preview.renewalDate)})</label>
                </div>
                {preview.effective === 'NOW' && preview.difference > 0 && (
                  <label className="flex items-center gap-1.5"><input type="checkbox" checked={change.createDifferenceInvoice} onChange={(e) => setChange({ ...change, createDifferenceInvoice: e.target.checked })} /> Invoice the difference for the rest of this term: <b>{inr(preview.difference)}</b> + GST</label>
                )}
                {preview.effective === 'RENEWAL' && <p className="text-slate-500">Nothing changes until {date(preview.renewalDate)}; it applies by itself then. You can cancel it before.</p>}
              </div>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button type="button" onClick={() => setChange(null)} className="rounded-lg bg-slate-100 px-4 py-2 font-semibold dark:bg-slate-800">Cancel</button>
              <button type="button" onClick={apply} disabled={!preview || previewing || busy} className="rounded-lg bg-brand-600 px-4 py-2 font-bold text-white disabled:opacity-50">
                {busy ? 'Saving…' : preview?.effective === 'RENEWAL' ? 'Schedule for renewal' : 'Apply plan'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal isOpen={Boolean(invoice)} onClose={() => setInvoice(null)} title={`Invoice from plan — ${invoice?.plan || ''}`} maxWidth="max-w-xl">
        {invoice && (
          <div className="space-y-3 text-xs">
            <table className="w-full">
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {invoice.lines.map((l) => <tr key={l.label}><td className="py-1.5 pr-2">{l.label}{l.qty > 1 ? ` — ${l.qty} × ${inr(l.rate)}` : ''}</td><td className="py-1.5 text-right tabular-nums">{inr(l.amount)}</td></tr>)}
                <tr><td className="py-1.5 font-semibold">Subtotal</td><td className="py-1.5 text-right font-semibold tabular-nums">{inr(invoice.baseAmount)}</td></tr>
                <tr><td className="py-1.5">GST 18% ({invoice.gst.igst ? 'IGST' : 'CGST + SGST'})</td><td className="py-1.5 text-right tabular-nums">{inr(invoice.gst.taxAmount)}</td></tr>
                <tr><td className="py-1.5 font-bold">Total</td><td className="py-1.5 text-right font-bold tabular-nums">{inr(invoice.totalAmount)}</td></tr>
              </tbody>
            </table>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={invoice.includeSetupFee} onChange={async (e) => { try { const r = await subscriptionService.previewPlanInvoice({ institutionId, includeSetupFee: e.target.checked }); setInvoice(r.data); } catch (err) { showError(err.message); } }} /> Include the one-time setup fee</label>
            <p className="text-slate-500">Counted on {invoice.studentCount} active students today. The invoice is created as Pending — review it under Billing before sending.</p>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button type="button" onClick={() => setInvoice(null)} className="rounded-lg bg-slate-100 px-4 py-2 font-semibold dark:bg-slate-800">Cancel</button>
              <button type="button" onClick={createInvoice} disabled={busy} className="rounded-lg bg-brand-600 px-4 py-2 font-bold text-white disabled:opacity-50">{busy ? 'Creating…' : 'Create invoice'}</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default InstitutionPlanPanel;
