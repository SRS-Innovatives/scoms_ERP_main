import React, { useEffect, useState } from 'react';
import { Loader2, Archive, ArchiveRestore, Copy, Link as LinkIcon, FileBarChart, DatabaseZap } from 'lucide-react';
import { Link } from 'react-router-dom';
import reportManagementService from '../../services/reportManagementService';
import { useNotification } from '../../context/NotificationContext';
import ErrorState from '../../components/common/ErrorState';

/** Super Admin — Report Catalog Management. Lists every report in the system (SYSTEM
 * defaults + INSTITUTION custom reports created from approved requests), with archive and
 * clone actions. This is the Layer 1 admin surface — assignment to institutions lives on
 * the Institution Report Assignment screen. */
export const ReportManagementPage = () => {
  const { error: showError, success } = useNotification();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const load = () => {
    setLoading(true);
    setError(false);
    reportManagementService.getReports()
      .then((res) => setReports(res.data || []))
      .catch((err) => { showError(`Failed to load reports: ${err.message}`); setError(true); })
      .finally(() => setLoading(false));
  };

  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleArchiveToggle = async (report) => {
    try {
      if (report.status === 'ARCHIVED') {
        await reportManagementService.updateReport(report.id, { status: 'ACTIVE' });
        success(`"${report.name}" restored to active.`);
      } else {
        await reportManagementService.archiveReport(report.id);
        success(`"${report.name}" archived.`);
      }
      load();
    } catch (err) {
      showError(`Failed: ${err.message}`);
    }
  };

  const handleLoadBuiltIn = async () => {
    setSeeding(true);
    try {
      const res = await reportManagementService.seedDefaultReports();
      success(res.message || 'Built-in reports loaded.');
      load();
    } catch (err) {
      showError(`Could not load the built-in reports: ${err.message}`);
    } finally {
      setSeeding(false);
    }
  };

  const handleClone = async (report) => {
    const code = window.prompt(`New unique code for the clone of "${report.name}":`, `${report.code}_COPY`);
    if (!code) return;
    try {
      await reportManagementService.cloneReport(report.id, { code });
      success(`Cloned as "${code}".`);
      load();
    } catch (err) {
      showError(`Failed to clone: ${err.message}`);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-warning-600" /></div>;
  }

  if (error) {
    return <ErrorState onRetry={load} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileBarChart className="w-5 h-5 text-warning-500" /> Report Catalog Management
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Every report defined in SCOMS — {reports.length} total.</p>
        </div>
        <Link to="/super-admin/reports/requests" className="text-xs font-semibold text-warning-600 hover:underline flex items-center gap-1">
          <LinkIcon className="w-3.5 h-3.5" /> Custom Report Requests
        </Link>
      </div>

      {reports.length === 0 ? (
        <div className="flex flex-col items-center text-center gap-3 py-14 px-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <div className="w-12 h-12 rounded-2xl bg-warning-50 dark:bg-warning-950 flex items-center justify-center">
            <FileBarChart className="w-6 h-6 text-warning-600" />
          </div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">The report catalog is empty</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md">
            The built-in reports (student list, attendance, fees, exam results and more) have not been loaded into this database yet.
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
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800 uppercase text-[10px] font-semibold text-slate-500">
            <tr>
              <th className="p-3">Code</th>
              <th className="p-3">Name</th>
              <th className="p-3">Category</th>
              <th className="p-3">Visibility</th>
              <th className="p-3">Status</th>
              <th className="p-3">Institutions</th>
              <th className="p-3">Runs</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {reports.map((r) => (
              <tr key={r.id}>
                <td className="p-3 font-mono text-slate-600 dark:text-slate-400">{r.code}</td>
                <td className="p-3 font-semibold text-slate-900 dark:text-white">{r.name}</td>
                <td className="p-3 text-slate-600 dark:text-slate-300">{r.category}</td>
                <td className="p-3">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${r.visibility === 'SYSTEM' ? 'bg-brand-100 text-brand-700' : 'bg-brand-100 text-brand-700'}`}>
                    {r.visibility}
                  </span>
                </td>
                <td className="p-3">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${r.status === 'ACTIVE' ? 'bg-success-100 text-success-700' : r.status === 'DRAFT' ? 'bg-warning-100 text-warning-700' : 'bg-slate-200 text-slate-600'}`}>
                    {r.status}
                  </span>
                </td>
                <td className="p-3 text-slate-600 dark:text-slate-300">{r._count.institutionReports}</td>
                <td className="p-3 text-slate-600 dark:text-slate-300">{r._count.runs}</td>
                <td className="p-3">
                  <div className="flex justify-end gap-1.5">
                    <button onClick={() => handleClone(r)} title="Clone" className="p-1.5 text-slate-500 hover:text-brand-600 hover:bg-brand-50 dark:hover:bg-brand-950 rounded-lg">
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => handleArchiveToggle(r)} title={r.status === 'ARCHIVED' ? 'Restore' : 'Archive'} className="p-1.5 text-slate-500 hover:text-danger-600 hover:bg-danger-50 dark:hover:bg-danger-950 rounded-lg">
                      {r.status === 'ARCHIVED' ? <ArchiveRestore className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </div>
  );
};

export default ReportManagementPage;
