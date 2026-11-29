import React, { useState, useEffect, useCallback } from 'react';
import DataTable from '../../components/common/DataTable';
import ErrorState from '../../components/common/ErrorState';
import { useNotification } from '../../context/NotificationContext';
import { Loader2 } from 'lucide-react';
import libraryService from '../../services/libraryService';

export const LibraryReportsPage = () => {
  const { notifyError } = useNotification();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const fetchReport = useCallback(() => {
    setLoading(true);
    setError(false);
    libraryService.getReports()
      .then((res) => setReport(res.data))
      .catch((err) => { notifyError(`Failed to load library report: ${err.message}`); setError(true); })
      .finally(() => setLoading(false));
  }, [notifyError]);

  useEffect(() => { fetchReport(); }, [fetchReport]);

  const columns = [
    { header: 'Title', key: 'title', render: (val) => <span className="font-bold text-slate-900 dark:text-white">{val}</span> },
    { header: 'Author', key: 'author' },
    { header: 'Total Copies', key: 'totalCopies' },
    { header: 'Issued', key: 'totalCopies2', sortable: false, render: (_, row) => row.totalCopies - row.availableCopies },
    { header: 'Available', key: 'availableCopies' },
  ];

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;
  }

  if (error) {
    return <ErrorState onRetry={fetchReport} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Library Stock & Circulation Audit Reports</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Total books inventory, active circulation & overdue snapshot</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <div className="p-4 bg-brand-50 dark:bg-brand-950/60 border border-brand-100 rounded-xl">
          <p className="text-slate-500">Total Titles</p>
          <p className="text-2xl font-black text-brand-900 dark:text-brand-200">{report?.totalTitles ?? 0}</p>
        </div>
        <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl">
          <p className="text-slate-500">Total Copies</p>
          <p className="text-2xl font-black text-slate-900 dark:text-white">{report?.totalCopies ?? 0}</p>
        </div>
        <div className="p-4 bg-success-50 dark:bg-success-950/60 border border-success-100 rounded-xl">
          <p className="text-slate-500">Currently Issued</p>
          <p className="text-2xl font-black text-success-700">{report?.activeIssues ?? 0}</p>
        </div>
        <div className="p-4 bg-danger-50 dark:bg-danger-950/60 border border-danger-100 rounded-xl">
          <p className="text-slate-500">Overdue Books</p>
          <p className="text-2xl font-black text-danger-700">{report?.overdueCount ?? 0}</p>
        </div>
      </div>

      <DataTable columns={columns} data={report?.books || []} />
    </div>
  );
};

export default LibraryReportsPage;
