import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, Search } from 'lucide-react';
import DataTable from '../common/DataTable';
import EmptyState from '../common/EmptyState';
import ErrorState from '../common/ErrorState';
import { useNotification } from '../../context/NotificationContext';

const input = 'p-2 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg';

/**
 * The SMS / Email / WhatsApp sent-message history, paged on the server (the whole history,
 * not just the latest 100), with status, search and date filters.
 * fetchLogs(params) → apiCall result with { data, meta: { total } }. Bump reloadKey to refresh.
 */
export const MessageLogList = ({ fetchLogs, columns, label, searchPlaceholder, emptyTitle, emptyDescription, emptyIcon, reloadKey = 0 }) => {
  const { notifyError } = useNotification();
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [typed, setTyped] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [everSent, setEverSent] = useState(null); // null until known; false → show the "nothing sent yet" state

  // search after the user stops typing
  useEffect(() => {
    const t = setTimeout(() => { setQ(typed.trim()); setPage(1); }, 400);
    return () => clearTimeout(t);
  }, [typed]);

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    const params = { page, limit: pageSize };
    if (status) params.status = status;
    if (q) params.q = q;
    if (from) params.from = from;
    if (to) params.to = to;
    fetchLogs(params)
      .then((res) => {
        setRows(res.data || []);
        const n = res.meta?.total ?? (res.data || []).length;
        setTotal(n);
        if (!status && !q && !from && !to) setEverSent(n > 0);
      })
      .catch((err) => { notifyError(`Failed to load ${label} logs: ${err.message}`); setError(true); })
      .finally(() => setLoading(false));
  }, [fetchLogs, page, pageSize, status, q, from, to, label, notifyError]);

  useEffect(() => { load(); }, [load, reloadKey]);

  if (everSent === false && !loading && !error) {
    return <EmptyState title={emptyTitle} description={emptyDescription} icon={emptyIcon} />;
  }
  if (error && !rows.length) return <ErrorState onRetry={load} />;

  const reset = (setter) => (e) => { setter(e.target.value); setPage(1); };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2 no-print">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={searchPlaceholder} className={`${input} w-full pl-8`} />
        </div>
        <select value={status} onChange={reset(setStatus)} className={input} aria-label="Status">
          <option value="">All statuses</option>
          <option value="SENT">Sent</option>
          <option value="FAILED">Failed</option>
          <option value="PENDING">Pending</option>
        </select>
        <label className="text-[11px] text-slate-500">From <input type="date" value={from} onChange={reset(setFrom)} className={input} /></label>
        <label className="text-[11px] text-slate-500">To <input type="date" value={to} onChange={reset(setTo)} className={input} /></label>
        {loading && <Loader2 className="mb-2 h-4 w-4 animate-spin text-indigo-600" />}
      </div>
      <DataTable
        columns={columns}
        data={rows}
        loading={loading && !rows.length}
        exportName={`${label} Log`}
        serverPagination={{
          page,
          pageSize,
          total,
          onPageChange: setPage,
          onPageSizeChange: (n) => { setPageSize(n); setPage(1); },
        }}
      />
    </div>
  );
};

export default MessageLogList;
