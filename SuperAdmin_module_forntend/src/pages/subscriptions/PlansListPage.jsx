import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Edit, Loader2, Sparkles, Users, Puzzle, Plus, Building2 } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import Modal from '../../components/modals/Modal';
import ErrorState from '../../components/common/ErrorState';
import { useNotification } from '../../context/NotificationContext';
import subscriptionService from '../../services/subscriptionService';
import institutionService from '../../services/institutionService';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const CYCLE = { YEARLY: 'yearly', HALF_YEARLY: 'half-yearly', MONTHLY: 'monthly' };
const field = 'mt-1 w-full p-2.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl';
const EMPTY_ADDON = { code: '', name: '', description: '', pricePerStudent: '', flatPrice: '', modules: [], isActive: true };

/**
 * Plans & packages: the three main plans (Basic / Standard / Premium), custom plans made for one
 * institution or a group, and add-ons (Hostel, Transport … priced on top of a plan).
 */
export const PlansListPage = () => {
  const navigate = useNavigate();
  const { success, error: showError } = useNotification();
  const [plans, setPlans] = useState([]);
  const [addOns, setAddOns] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [creating, setCreating] = useState(false);
  const [addOn, setAddOn] = useState(null); // the add-on being edited / created
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    Promise.all([subscriptionService.getPlans(), subscriptionService.getAddOns(), institutionService.getModuleCatalog()])
      .then(([p, a, c]) => { setPlans(p.data || []); setAddOns(a.data || []); setCatalog(c.data || []); })
      .catch((err) => { showError(err.message || 'Failed to load plans', 'Load Failed'); setError(true); })
      .finally(() => setLoading(false));
  }, [showError]);
  useEffect(() => { load(); }, [load]);

  const createDefaults = async () => {
    setCreating(true);
    try { const r = await subscriptionService.createDefaultPlans(); success(r.message, 'Plans'); load(); } catch (err) { showError(err.message); } finally { setCreating(false); }
  };

  const saveAddOn = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = { ...addOn, pricePerStudent: Number(addOn.pricePerStudent) || 0, flatPrice: Number(addOn.flatPrice) || 0 };
      const r = addOn.id ? await subscriptionService.updateAddOn(addOn.id, body) : await subscriptionService.createAddOn(body);
      success(r.message, 'Add-on');
      setAddOn(null);
      load();
    } catch (err) { showError(err.message); } finally { setSaving(false); }
  };

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-indigo-600" /></div>;
  if (error) return <ErrorState onRetry={load} />;

  const mains = plans.filter((p) => p.kind === 'MAIN');
  const customs = plans.filter((p) => p.kind === 'CUSTOM');
  const moduleLabel = Object.fromEntries(catalog.map((m) => [m.key, m.label]));
  const hasDefaults = ['BASIC', 'STANDARD', 'PREMIUM'].every((c) => plans.some((p) => p.code === c));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Plans & Packages"
        subtitle="Basic, Standard and Premium for everyone; custom plans for institutions that want their own; add-ons on top. Prices are per student per year, before 18% GST."
        actionLabel="New custom plan"
        onAction={() => navigate('/super-admin/plans/new')}
      />

      {!hasDefaults && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-xs dark:border-indigo-900 dark:bg-indigo-950/30">
          <span className="text-indigo-900 dark:text-indigo-200"><b>The three main plans aren't set up yet.</b> Create Basic (₹350), Standard (₹499) and Premium (₹699) with their modules, plus the Hostel, Transport, Payroll, Placement and white-label add-ons. You can edit everything afterwards.</span>
          <button type="button" onClick={createDefaults} disabled={creating} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 font-bold text-white disabled:opacity-50">
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Create the standard plans
          </button>
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Main plans</h2>
        {mains.length === 0 ? <p className="text-xs text-slate-500">None yet.</p> : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {mains.map((p) => (
              <div key={p.id} className={`glass-card flex flex-col rounded-3xl border p-5 text-xs ${p.isActive ? 'border-slate-200 dark:border-slate-800' : 'border-dashed border-slate-300 opacity-60'}`}>
                <div className="mb-2 flex items-center justify-between">
                  <span className="rounded-full bg-indigo-100 px-2.5 py-1 font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">{p.name}{!p.isActive && ' (off)'}</span>
                  <button type="button" onClick={() => navigate(`/super-admin/plans/${p.id}/edit`)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={`Edit ${p.name}`}><Edit className="h-4 w-4" /></button>
                </div>
                <p><span className="text-2xl font-black text-slate-900 dark:text-slate-100">{inr(p.pricePerStudent)}</span> <span className="text-slate-500">/ student / year</span></p>
                {p.priceByType?.COLLEGE && <p className="text-slate-500">Colleges {inr(p.priceByType.COLLEGE.perStudent)} · min {inr(p.priceByType.COLLEGE.minAnnual)}</p>}
                <p className="mb-2 text-slate-500">Min {inr(p.minAnnualAmount)} / year · setup {inr(p.setupFee)} · billed {CYCLE[p.billingCycle] || 'yearly'}</p>
                {p.description && <p className="mb-2 text-slate-600 dark:text-slate-300">{p.description}</p>}
                <p className="mb-1 font-semibold text-slate-700 dark:text-slate-200">{(p.modules || []).length} modules</p>
                <p className="line-clamp-3 text-[11px] text-slate-500">{(p.modules || []).map((m) => moduleLabel[m] || m).join(', ')}</p>
                <p className="mt-auto flex items-center gap-1 pt-3 text-slate-600 dark:text-slate-300"><Users className="h-3.5 w-3.5" /> {p.institutionCount} institution(s){p.customisedCount ? `, ${p.customisedCount} customised` : ''}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Custom plans</h2>
          <button type="button" onClick={() => navigate('/super-admin/plans/new')} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600"><Plus className="h-3.5 w-3.5" /> New custom plan</button>
        </div>
        {customs.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 p-4 text-xs text-slate-500 dark:border-slate-700">No custom plans yet. Make one when an institution wants its own modules or price — start from Basic, Standard or Premium and change what you need.</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-800/60">
                <tr><th className="p-3">Plan</th><th className="p-3">For</th><th className="p-3 text-right">Per student</th><th className="p-3 text-right">Minimum</th><th className="p-3">Modules</th><th className="p-3">Institutions</th><th className="p-3" /></tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {customs.map((p) => (
                  <tr key={p.id} className={p.isActive ? '' : 'opacity-60'}>
                    <td className="p-3 font-semibold text-slate-800 dark:text-slate-100">{p.name}{!p.isActive && ' (off)'}</td>
                    <td className="p-3">{p.forInstitutionName ? <span className="inline-flex items-center gap-1"><Building2 className="h-3.5 w-3.5" />{p.forInstitutionName}</span> : <span className="text-slate-400">a group</span>}</td>
                    <td className="p-3 text-right tabular-nums">{inr(p.pricePerStudent)}</td>
                    <td className="p-3 text-right tabular-nums">{inr(p.minAnnualAmount)}</td>
                    <td className="p-3">{(p.modules || []).length}</td>
                    <td className="p-3">{p.institutionCount}</td>
                    <td className="p-3 text-right"><button type="button" onClick={() => navigate(`/super-admin/plans/${p.id}/edit`)} className="font-semibold text-indigo-600">Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Add-ons</h2>
          <button type="button" onClick={() => setAddOn({ ...EMPTY_ADDON })} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600"><Plus className="h-3.5 w-3.5" /> New add-on</button>
        </div>
        {addOns.length === 0 ? <p className="text-xs text-slate-500">No add-ons yet.</p> : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {addOns.map((a) => (
              <button key={a.id} type="button" onClick={() => setAddOn({ ...a, modules: a.modules || [] })} className={`glass-card rounded-2xl border border-slate-200 p-4 text-left text-xs hover:border-indigo-300 dark:border-slate-800 ${a.isActive ? '' : 'opacity-60'}`}>
                <p className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100"><Puzzle className="h-4 w-4 text-indigo-500" />{a.name}{!a.isActive && ' (off)'}</p>
                <p className="mt-1 text-slate-600 dark:text-slate-300">{a.pricePerStudent ? `+${inr(a.pricePerStudent)} / student / year` : ''}{a.pricePerStudent && a.flatPrice ? ' · ' : ''}{a.flatPrice ? `${inr(a.flatPrice)} / year` : ''}</p>
                <p className="text-[11px] text-slate-500">{(a.modules || []).map((m) => moduleLabel[m] || m).join(', ') || 'No modules — a billed extra'}</p>
              </button>
            ))}
          </div>
        )}
      </section>

      <Modal isOpen={Boolean(addOn)} onClose={() => setAddOn(null)} title={addOn?.id ? `Edit add-on — ${addOn.name}` : 'New add-on'}>
        {addOn && (
          <form onSubmit={saveAddOn} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="font-semibold">Code{addOn.id && ' (fixed)'}<input required disabled={Boolean(addOn.id)} value={addOn.code} onChange={(e) => setAddOn({ ...addOn, code: e.target.value })} className={field} placeholder="LIBRARY_PLUS" /></label>
              <label className="font-semibold">Name<input required value={addOn.name} onChange={(e) => setAddOn({ ...addOn, name: e.target.value })} className={field} /></label>
              <label className="font-semibold">+ per student per year (₹)<input type="number" min="0" value={addOn.pricePerStudent} onChange={(e) => setAddOn({ ...addOn, pricePerStudent: e.target.value })} className={field} /></label>
              <label className="font-semibold">Flat per year (₹)<input type="number" min="0" value={addOn.flatPrice} onChange={(e) => setAddOn({ ...addOn, flatPrice: e.target.value })} className={field} /></label>
            </div>
            <label className="block font-semibold">Description<input value={addOn.description || ''} onChange={(e) => setAddOn({ ...addOn, description: e.target.value })} className={field} /></label>
            <div>
              <p className="mb-1 font-semibold">Modules it switches on</p>
              <div className="grid max-h-48 grid-cols-2 gap-1 overflow-y-auto rounded-xl border border-slate-200 p-2 dark:border-slate-700">
                {catalog.map((m) => (
                  <label key={m.key} className="flex items-center gap-1.5"><input type="checkbox" checked={addOn.modules.includes(m.key)} onChange={() => setAddOn({ ...addOn, modules: addOn.modules.includes(m.key) ? addOn.modules.filter((x) => x !== m.key) : [...addOn.modules, m.key] })} />{m.label}</label>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2"><input type="checkbox" checked={addOn.isActive} onChange={(e) => setAddOn({ ...addOn, isActive: e.target.checked })} /> Active (can be added to plans)</label>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button type="button" onClick={() => setAddOn(null)} className="rounded-lg bg-slate-100 px-4 py-2 font-semibold dark:bg-slate-800">Cancel</button>
              <button type="submit" disabled={saving} className="rounded-lg bg-indigo-600 px-4 py-2 font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save add-on'}</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

export default PlansListPage;
