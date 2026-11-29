import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Loader2, Save, Users } from 'lucide-react';
import { useNotification } from '../../context/NotificationContext';
import subscriptionService from '../../services/subscriptionService';
import institutionService from '../../services/institutionService';
import ModulePicker from '../../components/institutions/ModulePicker';
import Modal from '../../components/modals/Modal';

const TYPES = [['SCHOOL', 'School'], ['COLLEGE', 'College'], ['AUTONOMOUS_COLLEGE', 'Autonomous college'], ['UNIVERSITY', 'University']];
const field = 'mt-1 w-full p-2.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl';
const label = 'block text-[11px] font-semibold text-slate-600 dark:text-slate-300';
const box = 'glass-card space-y-4 rounded-2xl border border-slate-200 p-5 dark:border-slate-800';
const EMPTY = {
  name: '', kind: 'CUSTOM', description: '', forInstitutionId: '', pricePerStudent: '', minAnnualAmount: '', setupFee: '', billingCycle: 'YEARLY',
  maxStudents: 0, maxStaff: 0, smsCreditsIncluded: 0, showUpsell: true, isActive: true, notes: '', modules: [], disabledFeatures: [], priceByType: {},
};
const fromPlan = (p) => ({
  name: p.name, kind: p.kind, description: p.description || '', forInstitutionId: p.forInstitutionId || '', pricePerStudent: p.pricePerStudent, minAnnualAmount: p.minAnnualAmount,
  setupFee: p.setupFee, billingCycle: p.billingCycle || 'YEARLY', maxStudents: p.maxStudents, maxStaff: p.maxStaff, smsCreditsIncluded: p.smsCreditsIncluded, showUpsell: p.showUpsell,
  isActive: p.isActive, notes: p.notes || '', modules: Array.isArray(p.modules) ? p.modules : [], disabledFeatures: Array.isArray(p.disabledFeatures) ? p.disabledFeatures : [], priceByType: p.priceByType || {},
});

/**
 * Plan editor — a new custom plan (optionally "start from" an existing plan, copying its modules and
 * prices), or editing any plan. Saving a plan whose modules changed offers to update the institutions on
 * it (customised ones are never touched).
 */
export const CreatePlanPage = () => {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const { success, error: showError } = useNotification();
  const [form, setForm] = useState(EMPTY);
  const [isMain, setIsMain] = useState(false);
  const [plans, setPlans] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [featureCatalog, setFeatureCatalog] = useState({});
  const [institutions, setInstitutions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [follow, setFollow] = useState(null); // { planId, update: [...], skippedCustomised: [...] }

  useEffect(() => {
    Promise.all([
      subscriptionService.getPlans(), institutionService.getModuleCatalog(), institutionService.getFeatureCatalog(), institutionService.getInstitutions({ limit: 200 }),
      editing ? subscriptionService.getPlan(id) : Promise.resolve(null),
    ]).then(([p, c, f, i, one]) => {
      setPlans(p.data || []);
      setCatalog(c.data || []);
      setFeatureCatalog(f.data || {});
      setInstitutions(i.data || []);
      if (one?.data) { setForm(fromPlan(one.data)); setIsMain(Boolean(one.data.code)); }
    }).catch((e) => showError(e.message)).finally(() => setLoading(false));
  }, [id, editing, showError]);

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v && v.target ? (v.target.type === 'checkbox' ? v.target.checked : v.target.value) : v }));
  const setTypePrice = (t, k, v) => setForm((f) => ({ ...f, priceByType: { ...f.priceByType, [t]: { perStudent: '', minAnnual: '', setupFee: '', ...(f.priceByType[t] || {}), [k]: v } } }));
  const startFrom = (planId) => {
    const p = plans.find((x) => x.id === planId);
    if (!p) return;
    const copy = fromPlan(p);
    setForm((f) => ({ ...copy, name: f.name || `${p.name} — custom`, kind: 'CUSTOM', forInstitutionId: f.forInstitutionId, notes: f.notes }));
  };

  const payload = () => {
    const priceByType = Object.fromEntries(Object.entries(form.priceByType || {}).filter(([, v]) => v && v.perStudent !== '' && v.perStudent !== undefined)
      .map(([t, v]) => [t, { perStudent: Number(v.perStudent) || 0, minAnnual: Number(v.minAnnual) || 0, setupFee: Number(v.setupFee) || 0 }]));
    return {
      ...form,
      pricePerStudent: Number(form.pricePerStudent) || 0, minAnnualAmount: Number(form.minAnnualAmount) || 0, setupFee: Number(form.setupFee) || 0,
      maxStudents: Number(form.maxStudents) || 0, maxStaff: Number(form.maxStaff) || 0, smsCreditsIncluded: Number(form.smsCreditsIncluded) || 0,
      forInstitutionId: form.kind === 'CUSTOM' ? form.forInstitutionId || null : null,
      priceByType: Object.keys(priceByType).length ? priceByType : null,
    };
  };

  const save = async (e) => {
    e.preventDefault();
    if (!form.modules.length) { showError('Tick at least one module'); return; }
    setSaving(true);
    try {
      if (editing) {
        const res = await subscriptionService.updatePlan(id, payload());
        success(res.message || 'Plan saved');
        if (res.data.follow && res.data.follow.update.length) { setFollow({ planId: id, ...res.data.follow }); return; }
      } else {
        const res = await subscriptionService.createPlan(payload());
        success(res.message || 'Plan created');
      }
      navigate('/super-admin/plans');
    } catch (err) { showError(err.message || 'Could not save the plan'); } finally { setSaving(false); }
  };

  const applyToInstitutions = async () => {
    setSaving(true);
    try {
      const res = await subscriptionService.propagatePlan(follow.planId, false);
      success(res.message);
      navigate('/super-admin/plans');
    } catch (err) { showError(err.message); } finally { setSaving(false); }
  };

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-indigo-600" /></div>;

  return (
    <form onSubmit={save} className="mx-auto max-w-5xl space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">{editing ? `Edit plan — ${form.name}` : 'New custom plan'}</h2>
          <p className="text-slate-500">{isMain ? 'A main plan — everyone can be put on it.' : 'A custom plan is offered only to the institution it is made for (or, without one, chosen by you for a group).'}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => navigate('/super-admin/plans')} className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">Cancel</button>
          <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save plan
          </button>
        </div>
      </div>

      <div className={box}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <label className={label}>Plan name *<input required value={form.name} onChange={set('name')} className={field} placeholder="e.g. Sri Ram College — Custom" /></label>
          {!isMain && (
            <label className={label}>Made for institution
              <select value={form.forInstitutionId} onChange={set('forInstitutionId')} className={field}>
                <option value="">— any (a group / trust plan) —</option>
                {institutions.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.code})</option>)}
              </select>
            </label>
          )}
          {!editing && (
            <label className={label}>Start from an existing plan
              <select defaultValue="" onChange={(e) => startFrom(e.target.value)} className={field}>
                <option value="">— start empty —</option>
                {plans.map((p) => <option key={p.id} value={p.id}>{p.name}{p.kind === 'CUSTOM' ? ' (custom)' : ''}</option>)}
              </select>
            </label>
          )}
        </div>
        <label className={label}>Description<input value={form.description} onChange={set('description')} className={field} placeholder="What this plan is for" /></label>
      </div>

      <div className={box}>
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Price (per student per year, before 18% GST)</h3>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <label className={label}>Price per student (₹) *<input type="number" min="0" required value={form.pricePerStudent} onChange={set('pricePerStudent')} className={field} /></label>
          <label className={label}>Minimum per year (₹)<input type="number" min="0" value={form.minAnnualAmount} onChange={set('minAnnualAmount')} className={field} /></label>
          <label className={label}>One-time setup fee (₹)<input type="number" min="0" value={form.setupFee} onChange={set('setupFee')} className={field} /></label>
          <label className={label}>Billing
            <select value={form.billingCycle} onChange={set('billingCycle')} className={field}>
              <option value="YEARLY">Yearly</option><option value="HALF_YEARLY">Half-yearly</option><option value="MONTHLY">Monthly</option>
            </select>
          </label>
        </div>
        <details className="rounded-xl border border-slate-200 p-3 dark:border-slate-800" open={Object.keys(form.priceByType || {}).length > 0}>
          <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-200">Different price by institution type (optional)</summary>
          <div className="mt-3 space-y-2">
            {TYPES.map(([t, name]) => (
              <div key={t} className="grid grid-cols-4 items-end gap-2">
                <span className="pb-2 font-semibold text-slate-600 dark:text-slate-300">{name}</span>
                <label className={label}>Per student<input type="number" min="0" value={form.priceByType?.[t]?.perStudent ?? ''} onChange={(e) => setTypePrice(t, 'perStudent', e.target.value)} className={field} placeholder="same as above" /></label>
                <label className={label}>Minimum / year<input type="number" min="0" value={form.priceByType?.[t]?.minAnnual ?? ''} onChange={(e) => setTypePrice(t, 'minAnnual', e.target.value)} className={field} /></label>
                <label className={label}>Setup fee<input type="number" min="0" value={form.priceByType?.[t]?.setupFee ?? ''} onChange={(e) => setTypePrice(t, 'setupFee', e.target.value)} className={field} /></label>
              </div>
            ))}
          </div>
        </details>
      </div>

      <div className={box}>
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Limits and extras</h3>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <label className={label}>Max students (0 = no limit)<input type="number" min="0" value={form.maxStudents} onChange={set('maxStudents')} className={field} /></label>
          <label className={label}>Max staff (0 = no limit)<input type="number" min="0" value={form.maxStaff} onChange={set('maxStaff')} className={field} /></label>
          <label className={label}>SMS included per year<input type="number" min="0" value={form.smsCreditsIncluded} onChange={set('smsCreditsIncluded')} className={field} /></label>
        </div>
        <p className="text-[11px] text-slate-500">Limits only warn (at 90% the institution sees it on its dashboard) — they never stop an admission.</p>
        <label className="flex items-start gap-2"><input type="checkbox" checked={form.showUpsell} onChange={set('showUpsell')} className="mt-0.5 h-4 w-4 rounded" /><span><b>Show the modules this plan doesn't include</b> greyed out to the institution ("Available in Standard")</span></label>
        <label className="flex items-start gap-2"><input type="checkbox" checked={form.isActive} onChange={set('isActive')} className="mt-0.5 h-4 w-4 rounded" /><span><b>Plan is active</b> — switched off, nobody new can be put on it (institutions already on it keep it)</span></label>
        <label className={label}>Notes / special terms<textarea rows={2} value={form.notes} onChange={set('notes')} className={field} placeholder="e.g. Price fixed for 3 years" /></label>
      </div>

      <div className={box}>
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Modules in this plan</h3>
        <ModulePicker catalog={catalog} featureCatalog={featureCatalog} modules={form.modules} disabledFeatures={form.disabledFeatures} onChange={(v) => setForm((f) => ({ ...f, ...v }))} />
      </div>

      <Modal isOpen={Boolean(follow)} onClose={() => navigate('/super-admin/plans')} title="Update the institutions on this plan?">
        {follow && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600 dark:text-slate-300"><Users className="mr-1 inline h-4 w-4" /><b>{follow.update.length}</b> institution(s) on this plan would get its new modules:</p>
            <ul className="max-h-48 space-y-1 overflow-y-auto">
              {follow.update.map((u) => (
                <li key={u.id} className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
                  <b>{u.name}</b>
                  {u.changes.modulesOn.length > 0 && <span className="block text-emerald-700">+ {u.changes.modulesOn.map((m) => m.label).join(', ')}</span>}
                  {u.changes.modulesOff.length > 0 && <span className="block text-rose-700">− {u.changes.modulesOff.map((m) => m.label).join(', ')} (data kept, only hidden)</span>}
                  {(u.changes.featuresOn.length > 0 || u.changes.featuresOff.length > 0) && <span className="block text-slate-500">{u.changes.featuresOn.length} sub-module(s) on, {u.changes.featuresOff.length} off</span>}
                </li>
              ))}
            </ul>
            {follow.skippedCustomised.length > 0 && <p className="text-slate-500">{follow.skippedCustomised.length} customised institution(s) are left as they are.</p>}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button type="button" onClick={() => navigate('/super-admin/plans')} className="rounded-lg bg-slate-100 px-4 py-2 font-semibold dark:bg-slate-800">Not now</button>
              <button type="button" onClick={applyToInstitutions} disabled={saving} className="rounded-lg bg-indigo-600 px-4 py-2 font-bold text-white disabled:opacity-50">Update {follow.update.length} institution(s)</button>
            </div>
          </div>
        )}
      </Modal>
    </form>
  );
};

export default CreatePlanPage;
