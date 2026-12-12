import React, { useCallback, useEffect, useState } from 'react';
import { Radio, KeyRound, Send, Loader2, CheckCircle2, AlertTriangle, PowerOff, Smartphone, Server, MessagesSquare } from 'lucide-react';
import { useNotification } from '../../context/NotificationContext';
import smsService from '../../services/smsService';

/**
 * SMS Gateway — which gateway sends every SMS on the platform, and its keys (shared/sms/smsGateway.js).
 * Keys are saved encrypted and only ever shown masked (••••3f9a); a field left empty keeps the saved key.
 * "Send test SMS" sends one real SMS through the gateway in use and shows the gateway's own answer.
 */
const HELP = {
  FAST2SMS: 'Indian SMS gateway (paid). Its API works only after one recharge of ₹100 or more. Key: Fast2SMS → Dev API.',
  GUPSHUP: 'Gupshup Enterprise SMS. User ID and password: your Gupshup Enterprise login. Sender ID: the approved 6-letter name (empty = your account’s default). In India Gupshup delivers business SMS only after DLT (Sender ID + templates) is done — until then "Send test" shows Gupshup’s reason.',
  TEXTBEE: 'Free, for testing: sends from your own Android phone and SIM. Install the textbee app, sign up on textbee.dev, then copy the API key (and the device ID, if you have more than one phone).',
};
const ICON = { FAST2SMS: Server, GUPSHUP: MessagesSquare, TEXTBEE: Smartphone, OFF: PowerOff };

export const SmsGatewayCard = () => {
  const { success, error: showError } = useNotification();
  const [settings, setSettings] = useState(null);
  const [provider, setProvider] = useState('FAST2SMS');
  const [keys, setKeys] = useState({}); // { FAST2SMS: { apiKey: '' }, … } — only what was typed now
  const [saving, setSaving] = useState(false);
  const [phone, setPhone] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await smsService.getGateway();
      setSettings(res.data);
      setProvider(res.data.provider || res.data.active.provider || 'FAST2SMS');
      setKeys({});
    } catch (err) {
      showError(err.message || 'Could not load the SMS gateway', 'Load Failed');
    }
  }, [showError]);

  useEffect(() => { load(); }, [load]);

  const typed = (gw, field) => keys[gw]?.[field] ?? '';
  const type = (gw, field, value) => setKeys((k) => ({ ...k, [gw]: { ...(k[gw] || {}), [field]: value } }));

  const save = async () => {
    setSaving(true);
    try {
      const res = await smsService.saveGateway({ provider, keys });
      setSettings(res.data);
      setKeys({});
      setTestResult(null);
      success(res.message || 'SMS gateway saved', 'Saved');
    } catch (err) {
      showError(err.message || 'Could not save', 'Not Saved');
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await smsService.testGateway(phone);
      setTestResult({ ok: res.data.sent, text: res.message });
    } catch (err) {
      setTestResult({ ok: false, text: err.message || 'Could not send the test SMS' });
    } finally {
      setTesting(false);
    }
  };

  if (!settings) {
    return (
      <div className="glass-card p-5 rounded-2xl border border-slate-200 dark:border-slate-800 flex justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-brand-600" />
      </div>
    );
  }

  const active = settings.active;
  const options = [...settings.gateways.map((g) => ({ key: g.key, label: g.label })), { key: 'OFF', label: 'Off (test mode)' }];
  const chosen = settings.gateways.find((g) => g.key === provider);
  const unsaved = provider !== (settings.provider || active.provider || 'FAST2SMS') || Object.values(keys).some((f) => Object.values(f || {}).some((v) => v.trim()));

  return (
    <div className="glass-card p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2"><Radio className="w-4 h-4 text-brand-600" /> SMS Gateway</h3>
          <p className="text-xs text-slate-500 mt-0.5">Every SMS on the platform (login passwords, OTPs, fee reminders, messages to parents) goes through the gateway chosen here.</p>
        </div>
        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${active.provider && active.provider !== 'OFF' ? 'bg-success-50 text-success-700 dark:bg-success-950 dark:text-success-300' : 'bg-warning-50 text-warning-700 dark:bg-warning-950 dark:text-warning-300'}`}>
          {active.provider && active.provider !== 'OFF' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
          {active.provider && active.provider !== 'OFF'
            ? `Live: ${active.label}${active.source === 'SERVER' ? ' (server key)' : ''}`
            : active.provider === 'OFF' ? 'Off — SMS are only logged' : 'Not set up — SMS are only logged'}
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {options.map((o) => {
          const Icon = ICON[o.key] || Server;
          const on = provider === o.key;
          return (
            <button
              key={o.key}
              type="button"
              onClick={() => setProvider(o.key)}
              className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-left text-xs font-semibold transition-colors ${on ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300' : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'}`}
              aria-pressed={on}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{o.label}</span>
            </button>
          );
        })}
      </div>

      {chosen ? (
        <div className="space-y-3">
          <p className="text-xs text-slate-500">{HELP[chosen.key]}</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {chosen.fields.map((f) => (
              <label key={f.key} className="block text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1"><KeyRound className="w-3 h-3" /> {f.label}</span>
                <input
                  type={f.secret ? 'password' : 'text'}
                  autoComplete="off"
                  value={typed(chosen.key, f.key)}
                  onChange={(e) => type(chosen.key, f.key, e.target.value)}
                  placeholder={f.saved ? `Saved ${f.shown} — leave empty to keep it` : f.required ? 'Required' : 'Optional'}
                  className="mt-1 w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
              </label>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-xs text-slate-500">No SMS is sent while the gateway is off — each one is written to the SMS log as simulated. Useful while testing.</p>
      )}

      {!settings.provider && settings.serverKeySet ? (
        <p className="text-[11px] text-slate-400">Nothing is saved here yet, so the server's own Fast2SMS key (SMS_API_KEY) is in use. Saving here takes over from it.</p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
        <span className="text-[11px] text-slate-400">
          {settings.updatedAt ? `Last changed ${new Date(settings.updatedAt).toLocaleString()}${settings.updatedBy ? ` by ${settings.updatedBy}` : ''}` : 'Never changed here'}
        </span>
        <button type="button" onClick={save} disabled={saving || !unsaved} className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-brand-600 hover:bg-brand-700 rounded-xl disabled:opacity-50">
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null} Save gateway
        </button>
      </div>

      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2">
        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Send test SMS <span className="font-normal text-slate-400">— one real SMS through the gateway in use now (save first)</span></p>
        <div className="flex flex-wrap gap-2">
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Mobile number"
            inputMode="tel"
            className="flex-1 min-w-[180px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
          />
          <button type="button" onClick={sendTest} disabled={testing || !phone.trim() || unsaved} className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-brand-700 dark:text-brand-300 bg-brand-50 dark:bg-brand-950 hover:bg-brand-100 rounded-xl disabled:opacity-50">
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Send test
          </button>
        </div>
        {testResult ? (
          <p className={`text-xs font-semibold flex items-start gap-1.5 ${testResult.ok ? 'text-success-600' : 'text-danger-600'}`}>
            {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />} {testResult.text}
          </p>
        ) : null}
      </div>
    </div>
  );
};

export default SmsGatewayCard;
