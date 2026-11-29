import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useInstitution } from '../../context/InstitutionContext';
import { navigationConfig } from '../../routes/navigationConfig';

/** Title of the menu entry a path belongs to (longest matching menu path). */
const titleFor = (pathname) => {
  let best = null;
  navigationConfig.forEach((g) => [g, ...(g.children || [])].forEach((i) => {
    if (i.path && (pathname === i.path || pathname.startsWith(`${i.path}/`)) && (!best || i.path.length > best.path.length)) best = { path: i.path, title: i.title, group: g.title };
  }));
  return best;
};

/**
 * Wraps the page area. A page of a module or sub-module that Super Admin switched off for
 * this institution — opened from a bookmark or a typed URL — shows this notice instead of a
 * half-working page (its API refuses with 403 FEATURE_DISABLED anyway).
 */
export const FeatureGate = ({ children }) => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { blockedReason } = useInstitution();
  const reason = blockedReason?.(pathname);
  if (!reason) return children;
  const entry = titleFor(pathname);
  if (reason.kind === 'role') {
    return (
      <div className="max-w-lg mx-auto mt-16 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
        <div className="w-12 h-12 mx-auto rounded-full bg-warning-50 dark:bg-warning-950/50 flex items-center justify-center">
          <Lock className="w-6 h-6 text-warning-600" />
        </div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">Not available for your role</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {entry?.title ? `"${entry.title}"` : 'This page'} is for other staff roles (e.g. the librarian or the principal). Ask your Institute Admin if you need access.
        </p>
        <button onClick={() => navigate('/staff/dashboard')} className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold">
          Go to dashboard
        </button>
      </div>
    );
  }
  const what = reason.kind === 'module' ? `The ${entry?.group || 'module'} module` : `"${entry?.title || 'This feature'}"`;
  return (
    <div className="max-w-lg mx-auto mt-16 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
      <div className="w-12 h-12 mx-auto rounded-full bg-warning-50 dark:bg-warning-950/50 flex items-center justify-center">
        <Lock className="w-6 h-6 text-warning-600" />
      </div>
      <h2 className="text-base font-bold text-slate-900 dark:text-white">Not enabled for your institution</h2>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {what} is not part of your institution&apos;s plan. Contact your Super Admin if you need it.
      </p>
      <button onClick={() => navigate('/staff/dashboard')} className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold">
        Go to dashboard
      </button>
    </div>
  );
};

export default FeatureGate;
