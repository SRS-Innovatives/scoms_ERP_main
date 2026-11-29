import React from 'react';
import { Loader2, BadgeCheck, Lock, Puzzle, CalendarClock, Users } from 'lucide-react';
import usePlanStatus from '../../components/plan/usePlanStatus';
import { StudentLimitBanner } from '../../components/plan/PlanWidgets';

const date = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : '—');
const CYCLE = { YEARLY: 'yearly', HALF_YEARLY: 'half-yearly', MONTHLY: 'monthly' };

/** Settings → Your Plan: what the institution has, its usage and renewal, and what an upgrade would add. */
export const YourPlanPage = () => {
  const s = usePlanStatus();
  if (!s) return <div className="flex justify-center py-20"><Loader2 className="h-7 w-7 animate-spin text-indigo-600" /></div>;

  return (
    <div className="mx-auto max-w-4xl space-y-5 text-xs">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Your Plan</h1>
        <p className="text-slate-500 dark:text-slate-400">What your institution's SCOMS subscription includes.</p>
      </div>

      {!s.onPlan ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          Your modules are set up individually by the SCOMS team rather than through a plan. Contact us to move to Basic, Standard or Premium.
        </div>
      ) : (
        <>
          <StudentLimitBanner />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-4 dark:border-indigo-900 dark:bg-indigo-950/30 md:col-span-1">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-indigo-700 dark:text-indigo-300"><BadgeCheck className="h-4 w-4" /> Plan</p>
              <p className="mt-1 text-2xl font-black text-indigo-900 dark:text-indigo-100">{s.plan.name}</p>
              {s.plan.kind === 'CUSTOM' && <p className="text-indigo-700 dark:text-indigo-300">Made for your institution</p>}
              <p className="text-indigo-800 dark:text-indigo-200">Billed {CYCLE[s.plan.billingCycle] || 'yearly'}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-500"><Users className="h-4 w-4" /> Students</p>
              <p className="mt-1 text-2xl font-black text-slate-900 dark:text-white">{s.students.toLocaleString('en-IN')}{s.studentLimit ? <span className="text-sm font-semibold text-slate-500"> / {s.studentLimit.toLocaleString('en-IN')}</span> : ''}</p>
              {s.studentLimit && (
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div className={`h-full ${s.nearLimit ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, s.usagePercent)}%` }} />
                </div>
              )}
              <p className="mt-1 text-slate-500">{s.staff.toLocaleString('en-IN')} staff{s.staffLimit ? ` of ${s.staffLimit}` : ''}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-500"><CalendarClock className="h-4 w-4" /> Renewal</p>
              <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{date(s.renewalDate)}</p>
              {s.pendingChange && <p className="text-indigo-700 dark:text-indigo-300">A plan change takes effect on {date(s.pendingChange.effectiveDate)}.</p>}
            </div>
          </div>

          {s.addOns.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="mb-2 flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100"><Puzzle className="h-4 w-4 text-indigo-500" /> Add-ons</p>
              <div className="flex flex-wrap gap-2">{s.addOns.map((a) => <span key={a.code} className="rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300">{a.name}</span>)}</div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="mb-2 font-bold text-slate-800 dark:text-slate-100">Included ({s.modules.length} modules)</p>
            <div className="flex flex-wrap gap-1.5">{s.modules.map((m) => <span key={m.key} className="rounded-md bg-emerald-50 px-2 py-0.5 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">{m.label}</span>)}</div>
          </div>

          {s.upsell.length > 0 && (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900/60">
              <p className="mb-2 font-bold text-slate-800 dark:text-slate-100">Available with an upgrade</p>
              <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {s.upsell.map((u) => (
                  <li key={u.key} className="flex items-center gap-2 text-slate-500">
                    <Lock className="h-3.5 w-3.5" /> <span className="text-slate-700 dark:text-slate-300">{u.label}</span>
                    <span className="text-[11px]">— {[u.plan && `in ${u.plan}`, u.addOn && `or the ${u.addOn} add-on`].filter(Boolean).join(' ')}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-slate-500">To upgrade or add a module, contact your SCOMS account manager.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default YourPlanPage;
