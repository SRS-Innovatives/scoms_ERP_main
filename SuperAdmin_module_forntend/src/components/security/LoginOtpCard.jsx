import React, { useEffect, useState } from 'react';
import { Loader2, Smartphone, Save } from 'lucide-react';
import { apiCall } from '../../services/api';
import { useNotification } from '../../context/NotificationContext';

const PORTALS = [
  ['SUPER_ADMIN', 'Super Admin', 'This portal — recommended'],
  ['INSTITUTE_ADMIN', 'Institute Admin', 'Every school / college admin'],
  ['STAFF', 'Staff & Faculty', 'Teachers, accountants, HODs …'],
  ['STUDENT', 'Student & Parent', 'Students and parents'],
];

/**
 * Security Center → "Login OTP by SMS": per portal, a correct password is followed by a 6-digit code sent
 * to the account's mobile (email if there is no mobile). The mobile apps are not asked yet.
 */
export const LoginOtpCard = () => {
  const { success, error: showError } = useNotification();
  const [settings, setSettings] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiCall('/api/v1/super-admin/security/login-otp').then((r) => setSettings(r.data)).catch((e) => showError(e.message));
  }, [showError]);

  const save = async () => {
    setSaving(true);
    try { const r = await apiCall('/api/v1/super-admin/security/login-otp', { method: 'PUT', body: settings }); setSettings(r.data); success('Login OTP settings saved', 'Security'); } catch (e) { showError(e.message); } finally { setSaving(false); }
  };

  return (
    <div className="glass-card space-y-4 rounded-2xl border border-slate-200 p-5 dark:border-slate-800">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-indigo-50 p-2 text-indigo-600 dark:bg-indigo-950/50"><Smartphone className="h-5 w-5" /></div>
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Login OTP by SMS (two-step login)</h3>
          <p className="text-[11px] font-normal text-slate-500">After the right password, a 6-digit code is sent to the user's registered mobile (email when there is no mobile). It expires in 5 minutes and dies after 5 wrong tries. The mobile apps follow the same switch. Super Admin and Institute Admin are <b>on unless you switch them off</b>. On the live server a code is only used when SMS or email is really set up — with only the simulated gateway, people sign in without a code (and it is logged) instead of being locked out.</p>
        </div>
      </div>
      {!settings ? <Loader2 className="h-5 w-5 animate-spin" /> : (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PORTALS.map(([key, name, hint]) => (
              <label key={key} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${settings[key] ? 'border-indigo-300 bg-indigo-50/60 dark:border-indigo-800 dark:bg-indigo-950/30' : 'border-slate-200 dark:border-slate-700'}`}>
                <input type="checkbox" checked={Boolean(settings[key])} onChange={(e) => setSettings({ ...settings, [key]: e.target.checked })} className="mt-0.5 h-4 w-4 rounded" aria-label={`Login OTP for ${name}`} />
                <span><span className="block text-xs font-bold text-slate-800 dark:text-slate-100">{name}</span><span className="block text-[11px] font-normal text-slate-500">{hint}</span></span>
              </label>
            ))}
          </div>
          <p className="text-[11px] font-normal text-slate-500">Each code is one SMS. Login codes and temporary passwords are always sent, even when a school's SMS credits are used up, and they are masked in every SMS log.</p>
          <div className="flex justify-end">
            <button type="button" onClick={save} disabled={saving} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default LoginOtpCard;
