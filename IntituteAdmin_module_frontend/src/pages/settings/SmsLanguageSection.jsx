import React, { useEffect, useState } from 'react';
import { Languages, Loader2, Save } from 'lucide-react';
import FormSection from '../../components/common/FormSection';
import apiCall from '../../services/api';
import { useNotification } from '../../context/NotificationContext';

const SAMPLE_LABEL = { ABSENT: 'Absence alert', FEE_REMINDER: 'Fee reminder', LOGIN_OTP: 'Login code' };

/**
 * The language of the SMS the system sends to families (absence alerts, fee reminders, login codes,
 * login details, admission test) — English, Tamil or Hindi. A family can choose its own (student profile,
 * or the parent in the Student portal → Settings). Text staff type themselves goes as typed.
 */
export const SmsLanguageSection = () => {
  const { notifySuccess, notifyError } = useNotification();
  const [data, setData] = useState(null);
  const [lang, setLang] = useState('EN');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    apiCall('/settings/sms-language').then((r) => { setData(r.data); setLang(r.data.smsLanguage); }).catch((e) => notifyError(e.message));
  }, [notifyError]);

  const save = async () => {
    setSaving(true);
    try { const r = await apiCall('/settings/sms-language', { method: 'PUT', body: { smsLanguage: lang } }); notifySuccess(r.message); setData((d) => ({ ...d, smsLanguage: lang })); }
    catch (e) { notifyError(e.message); } finally { setSaving(false); }
  };

  const chose = data ? Object.entries(data.familiesChose || {}).filter(([, n]) => n > 0) : [];
  return (
    <FormSection title="SMS Language for Families" icon={Languages}>
      {!data ? <Loader2 className="mx-auto h-6 w-6 animate-spin text-brand-600" /> : (
        <div className="space-y-4 text-xs">
          <p className="text-slate-500 dark:text-slate-400">
            The language of the SMS the system sends to parents and students — absence alerts, fee reminders, login codes and login details, admission test dates.
            Messages your staff type themselves are sent exactly as typed (they can type them in Tamil or Hindi).
            A family can choose its own language: on the student&apos;s profile, or the parent in the Student portal → Settings.
          </p>
          <div className="grid gap-3 md:grid-cols-3">
            {data.options.map((o) => (
              <label key={o.code} className={`cursor-pointer rounded-xl border p-3 transition ${lang === o.code ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500 dark:bg-brand-950/30' : 'border-slate-200 dark:border-slate-700'}`}>
                <span className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <input type="radio" name="sms-language" value={o.code} checked={lang === o.code} onChange={() => setLang(o.code)} /> {o.label}
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${o.partsPerSms > 1 ? 'bg-warning-100 text-warning-800' : 'bg-success-100 text-success-700'}`}>
                    {o.partsPerSms > 1 ? `about ${o.partsPerSms} credits / SMS` : '1 credit / SMS'}
                  </span>
                </span>
                <span className="mt-2 block space-y-1.5">
                  {Object.entries(o.samples).map(([k, text]) => (
                    <span key={k} className="block rounded-lg bg-white p-2 text-[11px] leading-snug text-slate-700 shadow-xs dark:bg-slate-800 dark:text-slate-200">
                      <span className="block text-[10px] font-semibold uppercase text-slate-400">{SAMPLE_LABEL[k] || k}</span>{text}
                    </span>
                  ))}
                </span>
              </label>
            ))}
          </div>
          <p className="rounded-lg bg-warning-50 p-2.5 text-warning-800 dark:bg-warning-950/30 dark:text-warning-200">
            Tamil and Hindi SMS are sent as Unicode SMS: one SMS holds 70 characters instead of 160, so each message uses about 2 SMS credits instead of 1.
            Login codes and login details are always sent and never use credits.
          </p>
          {chose.length > 0 && (
            <p className="text-slate-500">Families who chose their own language: {chose.map(([c, n]) => `${n} ${data.options.find((o) => o.code === c)?.label || c}`).join(', ')} — they keep it whatever you choose here.</p>
          )}
          <div className="flex justify-end">
            <button type="button" onClick={save} disabled={saving || lang === data.smsLanguage} className="flex items-center gap-2 rounded-xl bg-brand-600 px-6 py-2.5 text-xs font-bold text-white shadow-md disabled:opacity-50">
              <Save className="h-4 w-4" /> {saving ? 'Saving…' : 'Save SMS language'}
            </button>
          </div>
        </div>
      )}
    </FormSection>
  );
};

export default SmsLanguageSection;
