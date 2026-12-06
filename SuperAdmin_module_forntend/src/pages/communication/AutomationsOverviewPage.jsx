import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, Loader2, Pause, Play, Search } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import { useNotification } from '../../context/NotificationContext';
import { apiCall } from '../../services/api';

/**
 * Every school's automated messages (absence SMS, fee reminders, weekly digest, admission follow-ups) — what each
 * school chose, when it runs next, how the last run went — and a pause that wins over the school's own setting.
 */

const STATUS_STYLE = {
  SUCCESS: 'bg-success-50 text-success-700 dark:bg-success-950/50 dark:text-success-300',
  FAILED: 'bg-danger-50 text-danger-700 dark:bg-danger-950/50 dark:text-danger-300',
  SKIPPED: 'bg-warning-50 text-warning-700 dark:bg-warning-950/50 dark:text-warning-300',
};

const fmt = (value, timeZone) => {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(value));
  } catch {
    return new Date(value).toLocaleString();
  }
};

export const AutomationsOverviewPage = () => {
  const { success, error: showError } = useNotification();
  const [data, setData] = useState(null);
  const [jobKey, setJobKey] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(null);

  const load = useCallback(() => {
    apiCall(`/api/v1/super-admin/automations${jobKey ? `?jobKey=${jobKey}` : ''}`)
      .then((r) => setData(r.data))
      .catch((err) => showError(err.message || 'Could not load automated messages', 'Load failed'));
  }, [jobKey, showError]);

  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.schedules || []).filter((s) => !q || s.institutionName.toLowerCase().includes(q));
  }, [data, query]);

  const togglePause = async (s) => {
    const key = `${s.institutionId}|${s.jobKey}`;
    setBusy(key);
    try {
      const r = await apiCall(`/api/v1/super-admin/automations/${s.institutionId}/${s.jobKey}`, { method: 'PATCH', body: { paused: !s.pausedByPlatform } });
      success(`${s.label} — ${s.institutionName}: ${r.message}`);
      setData((d) => ({ ...d, schedules: d.schedules.map((x) => (x.institutionId === s.institutionId && x.jobKey === s.jobKey ? { ...x, ...r.data } : x)) }));
    } catch (err) {
      showError(err.message, 'Could not change it');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Automated Messages" subtitle="When each institution's absence SMS, fee reminders, weekly digest and admission follow-ups go out. Pausing here overrides the institution's own setting." />

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search institution" className="pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 w-64" aria-label="Search institution" />
        </div>
        <select value={jobKey} onChange={(e) => setJobKey(e.target.value)} className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" aria-label="Which message">
          <option value="">All messages</option>
          {(data?.jobs || []).map((j) => <option key={j.jobKey} value={j.jobKey}>{j.label}</option>)}
        </select>
        {data?.failedLast24h ? (
          <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-danger-50 text-danger-700 dark:bg-danger-950/50 dark:text-danger-300">{data.failedLast24h} failed run(s) in the last 24 hours</span>
        ) : null}
      </div>

      {!data ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>
      ) : !rows.length ? (
        <div className="py-16 text-center text-sm text-slate-500"><CalendarClock className="w-8 h-8 mx-auto mb-2 text-slate-300" />No schedules found.</div>
      ) : (
        <div className="overflow-x-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-100 dark:border-slate-800">
                <th className="px-4 py-3 font-semibold">Institution</th>
                <th className="px-4 py-3 font-semibold">Message</th>
                <th className="px-4 py-3 font-semibold">Schedule</th>
                <th className="px-4 py-3 font-semibold">Next run</th>
                <th className="px-4 py-3 font-semibold">Last run</th>
                <th className="px-4 py-3 font-semibold text-right">Platform</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const key = `${s.institutionId}|${s.jobKey}`;
                return (
                  <tr key={key} className="border-b border-slate-50 dark:border-slate-800/60">
                    <td className="px-4 py-2.5 font-semibold text-slate-800 dark:text-slate-200">
                      {s.institutionName}
                      {s.institutionStatus !== 'ACTIVE' && <span className="ml-2 text-[10px] text-slate-400">({s.institutionStatus.toLowerCase()})</span>}
                    </td>
                    <td className="px-4 py-2.5">{s.label}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{s.summary}{s.mode === 'CRON' && s.cron ? <code className="ml-1 text-[10px] text-slate-400">{s.cron}</code> : null}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{s.dueNow ? 'Due now' : fmt(s.nextRunAt, s.timezone)}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {fmt(s.lastRunAt, s.timezone)}
                      {s.lastStatus && <span className={`ml-2 px-1.5 py-0.5 rounded text-[10px] font-bold ${STATUS_STYLE[s.lastStatus] || ''}`}>{s.lastStatus}</span>}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => togglePause(s)}
                        disabled={busy === key}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border disabled:opacity-50 ${s.pausedByPlatform ? 'border-success-300 text-success-700 dark:text-success-300' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}
                      >
                        {busy === key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : s.pausedByPlatform ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                        {s.pausedByPlatform ? 'Resume' : 'Pause'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default AutomationsOverviewPage;
