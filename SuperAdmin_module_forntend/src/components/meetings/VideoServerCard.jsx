import React, { useCallback, useEffect, useState } from 'react';
import { Video, Globe, Server, KeyRound, Loader2, CheckCircle2, AlertTriangle, Plug } from 'lucide-react';
import { useNotification } from '../../context/NotificationContext';
import { apiCall } from '../../services/api';

/**
 * Video meeting server (Online Meetings) — free meet.jit.si, or the platform's own Jitsi server
 * (shared/meetings/videoProvider.js; setup: docs/jitsi-server-setup.md). With the own server the meetings
 * run inside the portals and the parent app, entered only with a one-time pass; the App secret is saved
 * encrypted and shown masked.
 */
const field = 'mt-1 w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs';

export const VideoServerCard = () => {
  const { success, error: showError } = useNotification();
  const [s, setS] = useState(null);
  const [provider, setProvider] = useState('JITSI_PUBLIC');
  const [serverUrl, setServerUrl] = useState('');
  const [appId, setAppId] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState(null);

  const load = useCallback(async () => {
    try {
      const r = await apiCall('/api/v1/super-admin/video-meetings/settings');
      setS(r.data);
      setProvider(r.data.provider);
      setServerUrl(r.data.serverUrl || '');
      setAppId(r.data.appId || '');
      setAppSecret('');
    } catch (err) {
      showError(err.message || 'Could not load the video server settings', 'Load Failed');
    }
  }, [showError]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setSaving(true);
    setTest(null);
    try {
      const r = await apiCall('/api/v1/super-admin/video-meetings/settings', { method: 'PUT', body: { provider, serverUrl, appId, appSecret } });
      setS(r.data);
      setAppSecret('');
      success(r.message || 'Saved', 'Saved');
    } catch (err) {
      showError(err.message || 'Could not save', 'Not Saved');
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    setTesting(true);
    try {
      const r = await apiCall('/api/v1/super-admin/video-meetings/test', { method: 'POST' });
      setTest(r.data);
    } catch (err) {
      setTest({ ok: false, message: err.message || 'Test failed' });
    } finally {
      setTesting(false);
    }
  };

  if (!s) return <div className="glass-card p-5 rounded-2xl border border-slate-200 dark:border-slate-800 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-brand-600" /></div>;
  const own = s.active.provider === 'JITSI_OWN';
  const changed = provider !== s.provider || (provider === 'JITSI_OWN' && (serverUrl !== (s.serverUrl || '') || appId !== (s.appId || '') || appSecret.trim()));

  return (
    <div className="glass-card p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2"><Video className="w-4 h-4 text-brand-600" /> Video meeting server</h3>
          <p className="text-xs text-slate-500 mt-0.5">Where Online Meetings (parent-teacher video meetings) run.</p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-success-50 text-success-700 dark:bg-success-950 dark:text-success-300">
          <CheckCircle2 className="w-3.5 h-3.5" /> {own ? `Own server: ${s.active.domain}` : 'Free meet.jit.si'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {[
          ['JITSI_PUBLIC', 'Free Jitsi (meet.jit.si)', Globe, 'No server needed. Meetings open in their own tab; the first person may be asked to sign in with Google / GitHub.'],
          ['JITSI_OWN', 'Own Jitsi server', Server, 'Meetings open inside SCOMS (portals + parent app), only with a one-time pass; the teacher is the host.'],
        ].map(([k, label, Icon, help]) => (
          <button key={k} type="button" onClick={() => setProvider(k)} aria-pressed={provider === k}
            className={`text-left px-3 py-2.5 rounded-xl border text-xs ${provider === k ? 'border-brand-500 bg-brand-50 dark:bg-brand-950' : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'}`}>
            <span className={`flex items-center gap-2 font-semibold ${provider === k ? 'text-brand-700 dark:text-brand-300' : 'text-slate-700 dark:text-slate-300'}`}><Icon className="w-4 h-4" /> {label}</span>
            <span className="block text-[11px] text-slate-500 mt-1">{help}</span>
          </button>
        ))}
      </div>

      {provider === 'JITSI_OWN' && (
        <div className="space-y-3">
          <p className="text-[11px] text-slate-500">From the server setup (docs/jitsi-server-setup.md): the address, and the JWT_APP_ID and JWT_APP_SECRET it printed.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="block text-xs"><span className="font-semibold text-slate-700 dark:text-slate-300">Server address</span>
              <input value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} placeholder="https://meet.yourschool.in" className={field} />
            </label>
            <label className="block text-xs"><span className="font-semibold text-slate-700 dark:text-slate-300">App ID</span>
              <input value={appId} onChange={(e) => setAppId(e.target.value)} placeholder="scoms" autoComplete="off" className={field} />
            </label>
            <label className="block text-xs"><span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1"><KeyRound className="w-3 h-3" /> App secret</span>
              <input type="password" value={appSecret} onChange={(e) => setAppSecret(e.target.value)} autoComplete="off"
                placeholder={s.appSecretSaved ? `Saved ${s.appSecretShown} — leave empty to keep it` : 'Required'} className={field} />
            </label>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
        <span className="text-[11px] text-slate-400">{s.updatedAt ? `Last changed ${new Date(s.updatedAt).toLocaleString()}${s.updatedBy ? ` by ${s.updatedBy}` : ''}` : 'Never changed'}</span>
        <div className="flex gap-2">
          {own && (
            <button type="button" onClick={runTest} disabled={testing || changed} className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-brand-700 dark:text-brand-300 bg-brand-50 dark:bg-brand-950 rounded-xl disabled:opacity-50">
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plug className="w-3.5 h-3.5" />} Test connection
            </button>
          )}
          <button type="button" onClick={save} disabled={saving || !changed} className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-brand-600 hover:bg-brand-700 rounded-xl disabled:opacity-50">
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save
          </button>
        </div>
      </div>
      {test && (
        <p className={`text-xs font-semibold flex items-center gap-1.5 ${test.ok ? 'text-success-600' : 'text-danger-600'}`}>
          {test.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />} {test.message}
        </p>
      )}
    </div>
  );
};

export default VideoServerCard;
