import React from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, AlertTriangle, ArrowRight } from 'lucide-react';
import usePlanStatus from './usePlanStatus';

const date = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null);

/** Small "Your plan" card for the dashboard (nothing when the institution is not on a plan). */
export const PlanCard = () => {
  const s = usePlanStatus();
  if (!s?.onPlan) return null;
  return (
    <Link to="/admin/plan" className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-xs transition hover:shadow-md ${s.nearLimit ? 'border-warning-300 bg-warning-50 dark:border-warning-800 dark:bg-warning-950/30' : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'}`}>
      <div className="flex items-center gap-3">
        <div className="rounded-xl bg-brand-50 p-2 text-brand-600 dark:bg-brand-950/50"><BadgeCheck className="h-5 w-5" /></div>
        <div>
          <p className="font-bold text-slate-900 dark:text-white">{s.plan.name} plan{s.addOns.length ? ` + ${s.addOns.map((a) => a.name).join(', ')}` : ''}</p>
          <p className="text-slate-500">
            {s.students.toLocaleString('en-IN')}{s.studentLimit ? ` of ${s.studentLimit.toLocaleString('en-IN')}` : ''} students
            {s.renewalDate ? ` · renews ${date(s.renewalDate)}` : ''}
          </p>
        </div>
      </div>
      {s.nearLimit ? (
        <span className="flex items-center gap-1 font-semibold text-warning-800 dark:text-warning-300"><AlertTriangle className="h-4 w-4" /> {s.overLimit ? 'Over' : 'Near'} your student limit ({s.usagePercent}%)</span>
      ) : (
        <span className="flex items-center gap-1 font-semibold text-brand-600">Your plan <ArrowRight className="h-3.5 w-3.5" /></span>
      )}
    </Link>
  );
};

/** Warning on the admission screens when the plan's student limit is (nearly) reached — it never blocks. */
export const StudentLimitBanner = () => {
  const s = usePlanStatus();
  if (!s?.onPlan || !s.nearLimit) return null;
  return (
    <div className="flex items-start gap-2 rounded-xl border border-warning-300 bg-warning-50 p-3 text-xs text-warning-900 dark:border-warning-800 dark:bg-warning-950/30 dark:text-warning-200 no-print">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>
        {s.overLimit ? 'You are over' : 'You are close to'} your plan's limit: <b>{s.students.toLocaleString('en-IN')} of {s.studentLimit.toLocaleString('en-IN')}</b> students ({s.usagePercent}%).
        {' '}Admissions still work — <Link to="/admin/plan" className="font-semibold underline">see your plan</Link> and contact us to raise the limit.
      </span>
    </div>
  );
};

export default PlanCard;
