import React, { useState, useEffect, useCallback } from 'react';
import PageHeader from '../../components/common/PageHeader';
import { useNotification } from '../../context/NotificationContext';
import { ShieldAlert, Power, Loader2 } from 'lucide-react';
import settingsService from '../../services/settingsService';
import ErrorState from '../../components/common/ErrorState';

export const MaintenanceModePage = () => {
  const { warning, success, error: showError } = useNotification();
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [toggling, setToggling] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    settingsService.getSettings()
      .then((res) => setConfig(res.data))
      .catch((err) => { showError(err.message || 'Failed to load settings', 'Load Failed'); setError(true); })
      .finally(() => setLoading(false));
  }, [showError]);

  useEffect(() => { load(); }, [load]);

  const toggleMaintenance = async () => {
    setToggling(true);
    try {
      const res = await settingsService.updateSettings({ maintenanceMode: !config.maintenanceMode });
      setConfig(res.data);
      warning(`Platform Maintenance Mode set to ${res.data.maintenanceMode ? 'ACTIVE' : 'OFF'}`);
    } catch (err) {
      showError(err.message || 'Failed to update maintenance mode', 'Update Failed');
    } finally {
      setToggling(false);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;
  }

  if (error) {
    return <ErrorState onRetry={load} />;
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <PageHeader title="Platform Maintenance Mode Control" subtitle="Take the Institute Admin, Staff and Student portals (web and mobile) offline while you work on the platform." />

      <div className="glass-card p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4 text-xs">
        <div className="flex items-center justify-between p-4 bg-warning-50 dark:bg-warning-950/40 border border-warning-200 dark:border-warning-800 rounded-xl">
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-6 h-6 text-warning-600" />
            <div>
              <h4 className="font-bold text-slate-900 dark:text-slate-100">Maintenance Status</h4>
              <p className="text-slate-500">{config.maintenanceMode ? 'ACTIVE — every portal except Super Admin shows "Under maintenance"' : 'OFF — platform operating normally'}</p>
            </div>
          </div>
          <button
            onClick={toggleMaintenance}
            disabled={toggling}
            className={`px-4 py-2 font-bold text-white rounded-xl transition-all flex items-center gap-1.5 disabled:opacity-50 ${
              config.maintenanceMode ? 'bg-danger-600 hover:bg-danger-700' : 'bg-success-600 hover:bg-success-700'
            }`}
          >
            <Power className="w-4 h-4" /> {toggling ? 'Updating...' : config.maintenanceMode ? 'Turn Off Maintenance' : 'Enable Maintenance'}
          </button>
        </div>

        <ul className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1 list-disc pl-4">
          <li>While it is on, Institute Admin, Staff and Student users (web and mobile apps) and the public admission forms get an <b>"Under maintenance"</b> screen — nothing can be viewed or saved, and nobody can sign in to those portals.</li>
          <li>The Super Admin portal keeps working, so you can always switch it off here.</li>
          <li>It takes effect within about a minute on every server, and the same when you switch it off.</li>
        </ul>
      </div>
    </div>
  );
};

export default MaintenanceModePage;
