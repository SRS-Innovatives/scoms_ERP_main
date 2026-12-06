import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Clock, History, Loader2, Play, Plus, Save, ShieldAlert, X, Zap } from 'lucide-react';
import FormSection from '../../components/common/FormSection';
import ErrorState from '../../components/common/ErrorState';
import { useNotification } from '../../context/NotificationContext';
import apiCall from '../../services/api';

/**
 * Settings → Automated messages: when this school's absence SMS, fee reminders, weekly digest and admission
 * follow-ups go out. Each school sets its own times (shared/automation on the server).
 */

const DAYS = [
  { n: 1, label: 'Mon' }, { n: 2, label: 'Tue' }, { n: 3, label: 'Wed' }, { n: 4, label: 'Thu' },
  { n: 5, label: 'Fri' }, { n: 6, label: 'Sat' }, { n: 0, label: 'Sun' },
];
const MODE_LABEL = { IMMEDIATE: 'Immediately', DAILY: 'At set times', WEEKLY: 'Once a week', CRON: 'Custom (cron)' };
const MODE_HELP = {
  IMMEDIATE: 'The SMS goes the moment the teacher saves attendance. Still only one SMS per child per day.',
  DAILY: 'Sent at the times you choose, on the days you choose (no day chosen = every day).',
  WEEKLY: 'Sent once a week, on the day and at the time you choose.',
  CRON: 'For advanced users: a 5-part cron expression — minute hour day-of-month month day-of-week.',
};
const TIME_ZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Kathmandu', 'Asia/Dhaka', 'Europe/London', 'America/New_York', 'UTC'];
const STATUS_STYLE = {
  SUCCESS: 'bg-success-50 text-success-700 dark:bg-success-950/50 dark:text-success-300',
  FAILED: 'bg-danger-50 text-danger-700 dark:bg-danger-950/50 dark:text-danger-300',
  SKIPPED: 'bg-warning-50 text-warning-700 dark:bg-warning-950/50 dark:text-warning-300',
  RUNNING: 'bg-info-50 text-info-700 dark:bg-info-950/50 dark:text-info-300',
};

const fmt = (value, timeZone) => {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(value));
  } catch {
    return new Date(value).toLocaleString();
  }
};

const StatusBadge = ({ status }) => (status ? (
  <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${STATUS_STYLE[status] || 'bg-slate-100 text-slate-600'}`}>{status}</span>
) : null);

const Toggle = ({ checked, onChange, label, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`shrink-0 relative w-11 h-6 rounded-full transition-colors disabled:opacity-50 ${checked ? 'bg-success-500' : 'bg-slate-300 dark:bg-slate-700'}`}
  >
    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow-md transition-transform ${checked ? 'translate-x-5' : 'translate-x-0'}`} />
  </button>
);

/** Live "what does this cron mean / when next" from the server, debounced. */
const CronPreview = ({ cron, timezone }) => {
  const [preview, setPreview] = useState(null);
  const timer = useRef(null);
  useEffect(() => {
    clearTimeout(timer.current);
    if (!cron || !cron.trim()) return undefined;
    timer.current = setTimeout(() => {
      apiCall('/settings/automations/preview', { method: 'POST', body: { cron, timezone } })
        .then((r) => setPreview(r.data))
        .catch(() => setPreview(null));
    }, 400);
    return () => clearTimeout(timer.current);
  }, [cron, timezone]);
  if (!preview || !cron || !cron.trim()) return null;
  if (!preview.valid) return <p className="mt-2 text-[11px] font-semibold text-danger-600">{preview.error}</p>;
  return (
    <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
      <p className="font-semibold text-slate-700 dark:text-slate-300">{preview.summary}</p>
      {preview.next?.length ? <p>Next: {preview.next.slice(0, 3).map((d) => fmt(d, timezone)).join(' · ')}</p> : null}
    </div>
  );
};

const RunHistory = ({ jobKey, timezone, refreshKey }) => {
  const [runs, setRuns] = useState(null);
  useEffect(() => {
    apiCall(`/settings/automations/${jobKey}/runs`).then((r) => setRuns(r.data)).catch(() => setRuns([]));
  }, [jobKey, refreshKey]);
  if (!runs) return <div className="py-4 flex justify-center"><Loader2 className="w-4 h-4 animate-spin text-brand-600" /></div>;
  if (!runs.length) return <p className="py-3 text-xs text-slate-500">No runs yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-slate-500 border-b border-slate-100 dark:border-slate-800">
            <th className="py-2 pr-3 font-semibold">When</th>
            <th className="py-2 pr-3 font-semibold">How</th>
            <th className="py-2 pr-3 font-semibold">Result</th>
            <th className="py-2 pr-3 font-semibold text-right">Sent</th>
            <th className="py-2 font-semibold">Details</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id} className="border-b border-slate-50 dark:border-slate-800/60 align-top">
              <td className="py-2 pr-3 whitespace-nowrap">{fmt(r.startedAt, timezone)}</td>
              <td className="py-2 pr-3">{r.trigger === 'MANUAL' ? 'Run now' : 'Scheduled'}</td>
              <td className="py-2 pr-3"><StatusBadge status={r.status} /></td>
              <td className="py-2 pr-3 text-right font-semibold">{r.sentCount}</td>
              <td className="py-2 text-slate-500 dark:text-slate-400">{r.message || ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const editableOf = (s) => ({
  enabled: s.enabled,
  mode: s.mode,
  times: s.times?.length ? s.times : ['09:00'],
  daysOfWeek: s.daysOfWeek || [],
  cron: s.cron || '',
  timezone: s.timezone || 'Asia/Kolkata',
});

const ScheduleCard = ({ schedule, onSaved }) => {
  const { notifySuccess, notifyError } = useNotification();
  const [form, setForm] = useState(() => editableOf(schedule));
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(editableOf(schedule)), [form, schedule]);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const toggleDay = (n) => set({ daysOfWeek: form.daysOfWeek.includes(n) ? form.daysOfWeek.filter((d) => d !== n) : [...form.daysOfWeek, n] });
  const setTime = (i, v) => set({ times: form.times.map((t, j) => (j === i ? v : t)) });
  const paused = schedule.pausedByPlatform;

  const save = async () => {
    setSaving(true);
    try {
      const body = { enabled: form.enabled, mode: form.mode, times: form.times, daysOfWeek: form.daysOfWeek.length ? form.daysOfWeek : null, timezone: form.timezone };
      if (form.mode === 'CRON') body.cron = form.cron;
      const r = await apiCall(`/settings/automations/${schedule.jobKey}`, { method: 'PUT', body });
      notifySuccess(r.message || 'Saved');
      onSaved(r.data);
    } catch (err) {
      notifyError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const runNow = async () => {
    setRunning(true);
    try {
      const r = await apiCall(`/settings/automations/${schedule.jobKey}/run`, { method: 'POST' });
      if (r.data?.status === 'FAILED') notifyError(r.message); else notifySuccess(r.message || 'Done');
      setHistoryKey((k) => k + 1);
      setShowHistory(true);
      onSaved({ ...schedule, lastRunAt: r.data?.startedAt, lastStatus: r.data?.status });
    } catch (err) {
      notifyError(err.message);
    } finally {
      setRunning(false);
    }
  };

  const inputCls = 'p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold';

  return (
    <FormSection
      title={schedule.label}
      subtitle={schedule.description}
      icon={schedule.mode === 'IMMEDIATE' ? Zap : CalendarClock}
      actions={<Toggle checked={form.enabled} onChange={(v) => set({ enabled: v })} label={`${schedule.label} on or off`} disabled={paused} />}
    >
      {paused && (
        <div className="mb-4 flex items-start gap-2 p-3 rounded-xl bg-warning-50 dark:bg-warning-950/40 border border-warning-200 dark:border-warning-900 text-xs text-warning-800 dark:text-warning-200">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Paused by the platform administrator — nothing is sent until they resume it. Your settings are kept.</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 mb-5 text-xs">
        <span className="font-bold text-slate-800 dark:text-slate-200">{schedule.summary}</span>
        {schedule.nextRunAt && <span className="text-slate-500 dark:text-slate-400"><Clock className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />Next: {schedule.dueNow ? 'due now' : fmt(schedule.nextRunAt, schedule.timezone)}</span>}
        {schedule.lastRunAt && <span className="text-slate-500 dark:text-slate-400">Last: {fmt(schedule.lastRunAt, schedule.timezone)} <StatusBadge status={schedule.lastStatus} /></span>}
        {schedule.usesSms && <span className="text-slate-400">Uses SMS credits</span>}
      </div>

      <fieldset disabled={!form.enabled || paused} className="space-y-4 disabled:opacity-60">
        {schedule.modes.length > 1 && (
          <div>
            <p className="text-xs font-semibold mb-1.5">When</p>
            <div className="inline-flex flex-wrap rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800">
              {schedule.modes.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => set({ mode: m })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${form.mode === m ? 'bg-white dark:bg-slate-900 text-brand-700 dark:text-brand-300 shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}
                >
                  {MODE_LABEL[m]}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">{MODE_HELP[form.mode]}</p>
          </div>
        )}

        {['DAILY', 'WEEKLY'].includes(form.mode) && (
          <>
            <div>
              <p className="text-xs font-semibold mb-1.5">{form.times.length > 1 ? 'Times' : 'Time'}</p>
              <div className="flex flex-wrap items-center gap-2">
                {form.times.map((t, i) => (
                  <span key={i} className="inline-flex items-center gap-1">
                    <input type="time" value={t} onChange={(e) => setTime(i, e.target.value)} className={inputCls} aria-label={`Time ${i + 1}`} />
                    {form.times.length > 1 && (
                      <button type="button" onClick={() => set({ times: form.times.filter((_, j) => j !== i) })} className="p-1 text-slate-400 hover:text-danger-600" aria-label="Remove this time"><X className="w-3.5 h-3.5" /></button>
                    )}
                  </span>
                ))}
                {form.times.length < schedule.maxTimes && (
                  <button type="button" onClick={() => set({ times: [...form.times, '14:00'] })} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-brand-700 dark:text-brand-300 rounded-lg hover:bg-brand-50 dark:hover:bg-brand-950/50">
                    <Plus className="w-3.5 h-3.5" /> Add a time
                  </button>
                )}
              </div>
              {schedule.jobKey === 'ABSENCE_ALERT' && form.times.length > 1 && (
                <p className="mt-1.5 text-[11px] text-slate-500">A later time only texts parents of children marked absent after the earlier one — no one is texted twice.</p>
              )}
            </div>
            <div>
              <p className="text-xs font-semibold mb-1.5">{form.mode === 'WEEKLY' ? 'Day' : 'Days'}</p>
              <div className="flex flex-wrap gap-1.5">
                {DAYS.map((d) => {
                  const on = form.daysOfWeek.includes(d.n);
                  return (
                    <button
                      key={d.n}
                      type="button"
                      aria-pressed={on}
                      onClick={() => (form.mode === 'WEEKLY' ? set({ daysOfWeek: [d.n] }) : toggleDay(d.n))}
                      className={`w-11 py-1.5 rounded-lg text-xs font-bold border transition-colors ${on ? 'bg-brand-600 border-brand-600 text-white' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
              {form.mode === 'DAILY' && !form.daysOfWeek.length && <p className="mt-1.5 text-[11px] text-slate-500">No day chosen = every day.</p>}
            </div>
          </>
        )}

        {form.mode === 'CRON' && (
          <div>
            <label className="block text-xs font-semibold mb-1.5" htmlFor={`cron-${schedule.jobKey}`}>Cron expression</label>
            <input
              id={`cron-${schedule.jobKey}`}
              type="text"
              value={form.cron}
              onChange={(e) => set({ cron: e.target.value })}
              placeholder="0 11 * * 1-6"
              className={`${inputCls} w-full max-w-xs font-mono`}
              spellCheck={false}
            />
            <CronPreview cron={form.cron} timezone={form.timezone} />
            <p className="mt-1 text-[11px] text-slate-400">Examples: <code>0 11 * * 1-6</code> = 11:00 Mon–Sat · <code>30 10,14 * * *</code> = 10:30 and 14:30 daily. At most 12 runs a day.</p>
          </div>
        )}

        {form.mode !== 'IMMEDIATE' && (
          <div>
            <label className="block text-xs font-semibold mb-1.5" htmlFor={`tz-${schedule.jobKey}`}>Time zone</label>
            <select id={`tz-${schedule.jobKey}`} value={form.timezone} onChange={(e) => set({ timezone: e.target.value })} className={inputCls}>
              {[...new Set([form.timezone, ...TIME_ZONES])].map((z) => <option key={z} value={z}>{z === 'Asia/Kolkata' ? 'India (Asia/Kolkata)' : z}</option>)}
            </select>
          </div>
        )}
      </fieldset>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button type="button" onClick={() => setShowHistory((v) => !v)} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">
            <History className="w-4 h-4" /> {showHistory ? 'Hide history' : 'History'}
          </button>
          {schedule.mode !== 'IMMEDIATE' && (
            <button type="button" onClick={runNow} disabled={running || paused || dirty} title={dirty ? 'Save your changes first' : 'Send it now, without waiting for the schedule'} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50">
              {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} Run now
            </button>
          )}
        </div>
        <button type="button" onClick={save} disabled={saving || !dirty || paused} className="inline-flex items-center gap-2 px-5 py-2 bg-brand-600 text-white font-bold text-xs rounded-xl shadow-md disabled:opacity-50">
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      {showHistory && (
        <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
          <RunHistory jobKey={schedule.jobKey} timezone={schedule.timezone} refreshKey={historyKey} />
        </div>
      )}
    </FormSection>
  );
};

export const AutomatedMessagesPage = () => {
  const { notifyError } = useNotification();
  const [schedules, setSchedules] = useState(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    apiCall('/settings/automations')
      .then((r) => setSchedules(r.data))
      .catch((err) => { notifyError(`Could not load automated messages: ${err.message}`); setError(true); });
  }, [notifyError]);

  useEffect(() => { load(); }, [load]);

  const replace = (row) => setSchedules((list) => list.map((s) => (s.jobKey === row.jobKey ? { ...s, ...row } : s)));

  if (error) return <ErrorState onRetry={() => { setError(false); load(); }} />;
  if (!schedules) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Automated messages</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Choose when your school&apos;s automatic messages go out. Times are your school&apos;s local time.</p>
      </div>
      {schedules.map((s) => <ScheduleCard key={`${s.jobKey}-${s.updatedAt}`} schedule={s} onSaved={replace} />)}
    </div>
  );
};

export default AutomatedMessagesPage;
