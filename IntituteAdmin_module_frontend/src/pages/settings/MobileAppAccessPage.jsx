import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Smartphone, GraduationCap, Users, Lock, Save, Loader2, RotateCcw, Info, Home, LayoutGrid } from 'lucide-react';
import { apiCall } from '../../services/api';
import { useNotification } from '../../context/NotificationContext';
import ErrorState from '../../components/common/ErrorState';

/**
 * Settings → Mobile App Access. For each role: which modules it sees in the SCOMS app, and the 3 bottom-bar
 * tabs (Home · 3 · More). The Super Admin can lock a module off for the school — locked modules show a lock and
 * cannot be switched on. Changes reach phones the next time the app is opened.
 * Backend: IntituteAdmin_Backend/src/controllers/appAccessController.js
 */
const APPS = [
  { key: 'STUDENT_APP', label: 'Student / Parent app', icon: GraduationCap },
  { key: 'STAFF_APP', label: 'Staff app', icon: Users },
];

const toState = (data) => ({
  visible: Object.fromEntries(data.roles.map(({ role }) => [role, data.modules.filter((m) => m.perRole[role]?.visible).map((m) => m.key)])),
  tabs: { ...data.tabs },
});

export const MobileAppAccessPage = () => {
  const { notifySuccess, notifyError } = useNotification();
  const [app, setApp] = useState('STUDENT_APP');
  const [data, setData] = useState(null);
  const [state, setState] = useState(null);
  const [role, setRole] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setFailed(false);
    apiCall(`/app-access?app=${app}`)
      .then((r) => { setData(r.data); setState(toState(r.data)); setRole((cur) => (r.data.roles.some((x) => x.role === cur) ? cur : r.data.roles[0]?.role)); })
      .catch((err) => { notifyError(err.message || 'Could not load the app settings'); setFailed(true); })
      .finally(() => setLoading(false));
  }, [app, notifyError]);
  useEffect(() => { load(); }, [load]);

  const dirty = useMemo(() => data && state && JSON.stringify(toState(data)) !== JSON.stringify(state), [data, state]);
  const modulesFor = (r) => (data?.modules || []).filter((m) => m.perRole[r]?.applicable);
  const groups = useMemo(() => {
    const g = new Map();
    modulesFor(role).forEach((m) => { if (!g.has(m.group)) g.set(m.group, []); g.get(m.group).push(m); });
    return [...g.entries()];
  }, [data, role]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !data) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;
  if (failed || !data || !state) return <ErrorState onRetry={load} />;

  const on = (key) => state.visible[role]?.includes(key);
  const toggle = (m) => {
    const p = m.perRole[role];
    if (p.locked || !m.institutionEnabled) return;
    setState((s) => {
      const list = s.visible[role] || [];
      const next = list.includes(m.key) ? list.filter((k) => k !== m.key) : [...list, m.key];
      const tabs = (s.tabs[role] || []).filter((k) => next.includes(k)); // a hidden module leaves the bottom bar
      return { visible: { ...s.visible, [role]: next }, tabs: { ...s.tabs, [role]: tabs } };
    });
  };
  const tabs = state.tabs[role] || [];
  const tabOptions = modulesFor(role).filter((m) => on(m.key) && !m.perRole[role].locked && m.institutionEnabled);
  const setTab = (i, key) => setState((s) => {
    const t = [...(s.tabs[role] || [])];
    if (!key) t.splice(i, 1); else t[i] = key;
    return { ...s, tabs: { ...s.tabs, [role]: [...new Set(t.filter(Boolean))].slice(0, data.maxTabs) } };
  });
  const label = (key) => data.modules.find((m) => m.key === key)?.label?.replace(/\s*\(.*\)$/, '') || key;
  // the short name a phone's bottom bar has room for: "Timetable & Substitutions" → "Timetable"
  const shortLabel = (key) => label(key).split(/ & |, /)[0];
  const roleLabel = (r) => data.roles.find((x) => x.role === r)?.label || r;

  const save = async () => {
    setSaving(true);
    try {
      const r = await apiCall('/app-access', { method: 'PUT', body: { app, visible: state.visible, tabs: state.tabs } });
      setData(r.data);
      setState(toState(r.data));
      notifySuccess(r.message || 'Saved');
    } catch (err) {
      notifyError(err.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2"><Smartphone className="w-5 h-5 text-brand-600" /> Mobile App Access</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Choose what each role sees in the SCOMS app, and the shortcuts on its bottom bar.</p>
        </div>
        <div className="flex gap-2">
          {dirty && <button type="button" onClick={() => setState(toState(data))} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center gap-1"><RotateCcw className="w-4 h-4" /> Undo changes</button>}
          <button type="button" onClick={save} disabled={!dirty || saving} className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold flex items-center gap-1 disabled:opacity-40">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save
          </button>
        </div>
      </div>

      <div className="flex gap-2">
        {APPS.map((a) => {
          const Icon = a.icon;
          return (
            <button key={a.key} type="button" disabled={dirty && a.key !== app} title={dirty && a.key !== app ? 'Save or undo your changes first' : ''} onClick={() => setApp(a.key)}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 border disabled:opacity-40 ${app === a.key ? 'bg-brand-600 border-brand-600 text-white' : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'}`}>
              <Icon className="w-4 h-4" /> {a.label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-4">
        {/* roles */}
        <div className="glass-card rounded-2xl border border-slate-200 dark:border-slate-800 p-2 h-fit">
          {data.roles.map(({ role: r, label: l }) => (
            <button key={r} type="button" onClick={() => setRole(r)}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-semibold flex justify-between items-center ${role === r ? 'bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300' : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'}`}>
              <span>{l}</span>
              <span className="text-[10px] text-slate-400">{(state.visible[r] || []).length} on</span>
            </button>
          ))}
        </div>

        <div className="space-y-4">
          {/* bottom bar */}
          <div className="glass-card rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">{roleLabel(role)}: bottom bar</h2>
              <p className="text-[11px] text-slate-500">Home and More are always there. Pick the {data.maxTabs} shortcuts in between{data.customTabs[role] ? '' : ' — these are the suggested ones'}.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {Array.from({ length: data.maxTabs }).map((_, i) => (
                <select key={i} value={tabs[i] || ''} onChange={(e) => setTab(i, e.target.value)} className="p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs">
                  <option value="">— none (the app fills it) —</option>
                  {tabOptions.filter((m) => m.key === tabs[i] || !tabs.includes(m.key)).map((m) => <option key={m.key} value={m.key}>{label(m.key)}</option>)}
                </select>
              ))}
            </div>
            {/* phone preview */}
            <div className="mx-auto max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm">
              <div className="grid grid-cols-5 text-center py-2">
                {[{ k: 'home', l: 'Home', I: Home }, ...[0, 1, 2].map((i) => ({ k: tabs[i] || `free${i}`, l: tabs[i] ? shortLabel(tabs[i]) : '(auto)', I: null })), { k: 'more', l: 'More', I: LayoutGrid }].map((t, i) => (
                  <div key={t.k} className="flex flex-col items-center gap-1 px-1">
                    <span className={`w-10 h-6 rounded-full flex items-center justify-center ${i === 0 ? 'bg-brand-100 dark:bg-brand-950 text-brand-700' : 'text-slate-400'}`}>
                      {t.I ? <t.I className="w-4 h-4" /> : <span className="w-2 h-2 rounded-full bg-current" />}
                    </span>
                    <span className={`text-[10px] font-semibold leading-tight truncate w-full ${i === 0 ? 'text-brand-700' : 'text-slate-500'}`}>{t.l}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* modules */}
          <div className="glass-card rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-5">
            <div className="flex flex-wrap justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">{roleLabel(role)}: modules in the app</h2>
              <p className="text-[11px] text-slate-500 flex items-center gap-1"><Info className="w-3.5 h-3.5" /> Login, Home, Profile, Notifications and Settings are always there.</p>
            </div>
            {groups.map(([group, mods]) => (
              <div key={group}>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">{group}</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {mods.map((m) => {
                    const p = m.perRole[role];
                    const disabled = p.locked || !m.institutionEnabled;
                    const isOn = on(m.key) && !disabled;
                    return (
                      <button key={m.key} type="button" onClick={() => toggle(m)} disabled={disabled}
                        className={`flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition-colors ${isOn ? 'border-success-200 dark:border-success-900 bg-success-50/60 dark:bg-success-950/20' : 'border-slate-200 dark:border-slate-700'} ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`}>
                        <span className="min-w-0">
                          <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">{m.label}</span>
                          {p.locked && <span className="text-[10px] text-slate-500 flex items-center gap-1"><Lock className="w-3 h-3" /> Locked off by SCOMS for your school</span>}
                          {!p.locked && !m.institutionEnabled && <span className="text-[10px] text-slate-500">Your school does not have this module</span>}
                          {tabs.includes(m.key) && isOn && <span className="text-[10px] text-brand-600 font-semibold">On the bottom bar</span>}
                        </span>
                        <span className={`relative w-9 h-5 rounded-full shrink-0 transition-colors ${isOn ? 'bg-success-500' : 'bg-slate-300 dark:bg-slate-600'}`} aria-hidden="true">
                          <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${isOn ? 'left-[18px]' : 'left-0.5'}`} />
                        </span>
                        <span className="sr-only">{isOn ? 'On' : 'Off'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MobileAppAccessPage;
