import React, { useEffect, useState } from 'react';
import { Languages, Loader2 } from 'lucide-react';
import apiCall from '../../services/api';
import { useNotification } from '../../context/NotificationContext';

/**
 * The language of the school's SMS to this family — English, தமிழ் or हिन्दी. A parent's choice applies to
 * all their children at this school. "School default" follows the school's own setting.
 */
export const SmsLanguageCard = () => {
  const { success, error: showError } = useNotification();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState('');
  useEffect(() => {
    apiCall('/settings/sms-language').then((r) => setData(r.data)).catch(() => setFailed(true));
  }, []);
  if (failed) return null; // older server / staff account: nothing to show

  const choose = async (code) => {
    setSaving(code || 'DEFAULT');
    try {
      const r = await apiCall('/settings/sms-language', { method: 'PUT', body: { smsLanguage: code } });
      setData((d) => ({ ...d, smsLanguage: r.data.smsLanguage, effective: r.data.effective }));
      success(r.message || `School SMS will come in ${data.options.find((o) => o.code === r.data.effective)?.label || r.data.effective}`);
    } catch (e) {
      showError(e.message);
    } finally {
      setSaving('');
    }
  };
  const label = (code) => data?.options.find((o) => o.code === code)?.label || code;

  return (
    <div className="glass-card p-6 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-4 text-xs">
      <div>
        <h4 className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2"><Languages className="w-4 h-4 text-indigo-500" /> SMS Language</h4>
        <p className="text-[11px] text-slate-400 mt-0.5">The language of the school&apos;s SMS to you — absence alerts, fee reminders and login codes.</p>
      </div>
      {!data ? (
        <div className="flex items-center gap-2 text-slate-400"><Loader2 className="w-4 h-4 animate-spin" /> Loading...</div>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-3">
            {data.options.map((o) => {
              const on = data.smsLanguage === o.code;
              return (
                <button key={o.code} type="button" onClick={() => choose(o.code)} disabled={!!saving} aria-pressed={on}
                  className={`rounded-2xl border p-3 text-left transition ${on ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500 dark:bg-indigo-950/30' : 'border-slate-200 hover:border-indigo-300 dark:border-slate-700'}`}>
                  <span className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white">{saving === o.code && <Loader2 className="w-3.5 h-3.5 animate-spin" />}{o.label}</span>
                  <span className="mt-1 block text-[11px] leading-snug text-slate-500 dark:text-slate-400">{o.sample}</span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>Now: <b className="text-slate-700 dark:text-slate-200">{label(data.effective)}</b>{data.smsLanguage ? '' : ' (the school\'s default)'}</span>
            {data.smsLanguage && (
              <button type="button" onClick={() => choose(null)} disabled={!!saving} className="font-semibold text-indigo-600 hover:underline">
                Use the school&apos;s default ({label(data.schoolDefault)})
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
};

export default SmsLanguageCard;
