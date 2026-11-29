import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Loader2, Building2, FileBarChart, DatabaseZap } from 'lucide-react';
import { Link } from 'react-router-dom';
import reportManagementService from '../../services/reportManagementService';
import institutionService from '../../services/institutionService';
import { useNotification } from '../../context/NotificationContext';
import ErrorState from '../../components/common/ErrorState';

const titleCase = (s) => String(s || 'Other').toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Super Admin — assigns/enables the report catalog per institution (Layer 2). Proves the
 * per-tenant configuration: two institutions can have a different set of reports enabled,
 * driven entirely by database rows, never by separate frontend builds.
 * Every report in the catalog is listed (grouped by category) with an on/off switch for the
 * selected institution; when the catalog itself is empty the page says so and can load the built-in reports. */
export const InstitutionReportAssignmentPage = () => {
  const { error: showError, success } = useNotification();
  const [institutions, setInstitutions] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [reports, setReports] = useState([]);
  const [loadingInstitutions, setLoadingInstitutions] = useState(true);
  const [institutionsError, setInstitutionsError] = useState(false);
  const [loadingReports, setLoadingReports] = useState(false);
  const [reportsError, setReportsError] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const loadInstitutions = useCallback(() => {
    setLoadingInstitutions(true);
    setInstitutionsError(false);
    institutionService.getInstitutions({ limit: 200 })
      .then((res) => {
        const list = res.data || [];
        setInstitutions(list);
        if (list.length > 0) setSelectedId(list[0].id);
      })
      .catch((err) => { showError(`Failed to load institutions: ${err.message}`); setInstitutionsError(true); })
      .finally(() => setLoadingInstitutions(false));
  }, [showError]);

  useEffect(() => { loadInstitutions(); }, [loadInstitutions]);

  const loadReports = useCallback(() => {
    if (!selectedId) return;
    setLoadingReports(true);
    setReportsError(false);
    reportManagementService.getInstitutionReports(selectedId)
      .then((res) => setReports(Array.isArray(res.data) ? res.data : []))
      .catch((err) => { showError(`Failed to load report configuration: ${err.message}`); setReportsError(true); })
      .finally(() => setLoadingReports(false));
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { loadReports(); }, [loadReports]);

  const handleToggle = async (report) => {
    const nextEnabled = !report.enabled;
    setReports((prev) => prev.map((r) => (r.reportId === report.reportId ? { ...r, enabled: nextEnabled } : r)));
    try {
      await reportManagementService.updateInstitutionReport(selectedId, report.reportId, { enabled: nextEnabled });
      success(`${report.displayName || report.name} ${nextEnabled ? 'enabled' : 'disabled'} for this institution.`);
    } catch (err) {
      showError(`Failed: ${err.message}`);
      setReports((prev) => prev.map((r) => (r.reportId === report.reportId ? { ...r, enabled: !nextEnabled } : r)));
    }
  };

  const handleLoadBuiltIn = async () => {
    setSeeding(true);
    try {
      const res = await reportManagementService.seedDefaultReports();
      success(res.message || 'Built-in reports loaded.');
      loadReports();
    } catch (err) {
      showError(`Could not load the built-in reports: ${err.message}`);
    } finally {
      setSeeding(false);
    }
  };

  // every category with its reports, in the order the server sent them (category, then name)
  const groups = useMemo(() => {
    const byCategory = new Map();
    reports.forEach((r) => {
      const key = r.category || 'OTHER';
      if (!byCategory.has(key)) byCategory.set(key, []);
      byCategory.get(key).push(r);
    });
    return [...byCategory.entries()];
  }, [reports]);
  const enabledCount = reports.filter((r) => r.enabled).length;
  const selectedInstitution = institutions.find((i) => i.id === selectedId);

  if (loadingInstitutions) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-warning-600" /></div>;
  }

  if (institutionsError) {
    return <ErrorState onRetry={loadInstitutions} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Building2 className="w-5 h-5 text-warning-500" /> Institution Report Assignment
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Which reports each institution can see and generate.</p>
        </div>
        <Link to="/super-admin/reports" className="text-xs font-semibold text-warning-600 hover:underline">← Back to Report Catalog</Link>
      </div>

      {institutions.length === 0 ? (
        <div className="p-8 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500">
          No institutions yet. Onboard an institution first, then choose which reports it can use.
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <label className="sr-only" htmlFor="report-assign-institution">Institution</label>
          <select
            id="report-assign-institution"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl"
          >
            {institutions.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.code})</option>)}
          </select>
          {!loadingReports && !reportsError && reports.length > 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              <span className="font-bold text-slate-900 dark:text-white">{enabledCount}</span> of {reports.length} reports enabled for {selectedInstitution?.name || 'this institution'}
            </p>
          ) : null}
        </div>
      )}

      {institutions.length === 0 ? null : loadingReports ? (
        <div className="flex justify-center py-16"><Loader2 className="w-7 h-7 animate-spin text-warning-600" /></div>
      ) : reportsError ? (
        <ErrorState title="Failed to load report configuration" onRetry={loadReports} />
      ) : reports.length === 0 ? (
        <div className="flex flex-col items-center text-center gap-3 py-14 px-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <div className="w-12 h-12 rounded-2xl bg-warning-50 dark:bg-warning-950 flex items-center justify-center">
            <FileBarChart className="w-6 h-6 text-warning-600" />
          </div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">The report catalog is empty</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
            There are no reports to assign yet — the built-in reports (student list, attendance, fees, exam results and more) have not been loaded into this database.
          </p>
          <button
            onClick={handleLoadBuiltIn}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-warning-600 hover:bg-warning-700 disabled:opacity-60 rounded-xl"
          >
            {seeding ? <Loader2 className="w-4 h-4 animate-spin" /> : <DatabaseZap className="w-4 h-4" />}
            {seeding ? 'Loading…' : 'Load the built-in reports'}
          </button>
          <p className="text-[11px] text-slate-400">Safe to repeat: reports that already exist are never changed.</p>
        </div>
      ) : (
        <div className="space-y-5">
          {groups.map(([category, list]) => (
            <section key={category} aria-label={`${titleCase(category)} reports`}>
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                {titleCase(category)} <span className="font-medium normal-case text-slate-400">· {list.filter((r) => r.enabled).length} of {list.length} on</span>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {list.map((r) => (
                  <div key={r.reportId} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{r.displayName || r.name}</p>
                      <p className="text-[11px] text-slate-500">{titleCase(r.category)} • {titleCase(r.visibility)}</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!!r.enabled}
                      aria-label={`${r.displayName || r.name} for ${selectedInstitution?.name || 'this institution'}`}
                      onClick={() => handleToggle(r)}
                      className={`w-10 h-6 rounded-full transition-colors relative shrink-0 ${r.enabled ? 'bg-success-500' : 'bg-slate-300 dark:bg-slate-700'}`}
                    >
                      <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${r.enabled ? 'translate-x-4' : 'translate-x-0'}`} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};

export default InstitutionReportAssignmentPage;
