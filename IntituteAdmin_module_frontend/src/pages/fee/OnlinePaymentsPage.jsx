import React, { useCallback, useEffect, useState } from 'react';
import { CreditCard, Loader2, RefreshCw, Download, CheckCircle2, AlertTriangle, ShieldCheck, Search } from 'lucide-react';
import { apiCall } from '../../services/api';
import { useNotification } from '../../context/NotificationContext';
import ErrorState from '../../components/common/ErrorState';

/**
 * Fee Management → Online Payments (also Settings → Payment Gateway).
 * The institution's payment gateway is set up by the Super Admin (keys never shown here) — this page shows
 * its status and every online payment attempt: paid (with the receipt), waiting for the gateway, failed.
 * "Check again" asks the gateway; a payment it confirms is recorded with its receipt on the spot.
 * Backend: IntituteAdmin_Backend/src/controllers/onlinePaymentController.js, shared/payments.
 */
const STATUS = {
  PAID: { label: 'Paid', cls: 'bg-success-100 text-success-800 dark:bg-success-950 dark:text-success-300' },
  CREATED: { label: 'Waiting', cls: 'bg-warning-100 text-warning-800 dark:bg-warning-950 dark:text-warning-300' },
  FAILED: { label: 'Failed', cls: 'bg-danger-100 text-danger-700 dark:bg-danger-950 dark:text-danger-300' },
  EXPIRED: { label: 'Not completed', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
};
const PROVIDER = { RAZORPAY: 'Razorpay', PHONEPE: 'PhonePe', PAYTM: 'Paytm', SIMULATED: 'Test payment' };
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

export const OnlinePaymentsPage = () => {
  const { notifySuccess, notifyError, notifyWarning } = useNotification();
  const [gateway, setGateway] = useState(null);
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [filters, setFilters] = useState({ status: '', purpose: '', from: '', to: '', search: '' });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(null);

  const query = useCallback((p, limit = 50) => {
    const q = new URLSearchParams({ page: String(p), limit: String(limit) });
    Object.entries(filters).forEach(([k, v]) => { if (v) q.set(k, v); });
    return `/payments/orders?${q.toString()}`;
  }, [filters]);

  const load = useCallback(() => {
    setLoading(true);
    setFailed(false);
    Promise.all([apiCall('/payments/gateway'), apiCall(query(page))])
      .then(([g, o]) => { setGateway(g.data); setRows(o.data.items || []); setPagination(o.data.pagination || {}); })
      .catch((err) => { notifyError(err.message || 'Could not load online payments'); setFailed(true); })
      .finally(() => setLoading(false));
  }, [page, query, notifyError]);
  useEffect(() => { load(); }, [load]);

  const checkAgain = async (row) => {
    setChecking(row.id);
    try {
      const r = await apiCall(`/payments/orders/${row.id}/check`, { method: 'POST' });
      if (r.data.status === 'PAID') notifySuccess(`Payment confirmed${r.data.order?.receiptNumber ? ` — receipt ${r.data.order.receiptNumber}` : ''}`, 'Paid');
      else notifyWarning(r.message || 'Not confirmed by the gateway yet', 'Still waiting');
      load();
    } catch (err) {
      notifyError(err.message || 'Could not check the payment');
    } finally {
      setChecking(null);
    }
  };

  const exportCsv = async () => {
    try {
      const r = await apiCall(query(1, 200));
      const head = ['Date', 'Payer', 'Admission / Application No', 'For', 'Amount', 'Gateway', 'Mode', 'Status', 'Gateway txn id', 'Our order id', 'Receipt', 'Note'];
      const lines = (r.data.items || []).map((x) => [when(x.createdAt), x.payer, x.reference, x.purpose === 'PRE_ADMISSION' ? 'Application fee' : 'Fee', x.amount, PROVIDER[x.provider] || x.provider, x.environment, STATUS[x.status]?.label || x.status, x.gatewayPaymentId, x.merchantOrderId, x.receiptNumber, x.failureReason].map(csvCell).join(','));
      const blob = new Blob([[head.map(csvCell).join(','), ...lines].join('\n')], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `online-payments-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      notifyError(err.message || 'Export failed');
    }
  };

  if (loading && !gateway) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;
  if (failed && !gateway) return <ErrorState onRetry={load} />;

  const active = gateway?.active;
  const s = gateway?.last30Days || {};
  const setF = (k, v) => { setPage(1); setFilters((f) => ({ ...f, [k]: v })); };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Online Payments</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Fees paid online by students and parents, and application fees from your website.</p>
      </div>

      <div className={`p-5 rounded-2xl border flex flex-wrap gap-4 items-center justify-between ${active ? 'border-success-200 dark:border-success-900 bg-success-50 dark:bg-success-950/30' : 'border-warning-200 dark:border-warning-900 bg-warning-50 dark:bg-warning-950/30'}`}>
        <div className="flex items-start gap-3">
          <CreditCard className={`w-6 h-6 shrink-0 ${active ? 'text-success-600' : 'text-warning-600'}`} />
          <div className="text-xs space-y-1">
            {active ? (
              <>
                <p className="font-bold text-sm text-success-800 dark:text-success-200 flex items-center gap-1"><CheckCircle2 className="w-4 h-4" /> Online payment is on — {active.label}</p>
                <p className="text-slate-600 dark:text-slate-300">{active.environment === 'LIVE' ? 'Live: payments go to your institution\'s own account.' : 'Test mode: no real money is taken yet.'} Merchant ID {active.merchantId}.</p>
              </>
            ) : (
              <>
                <p className="font-bold text-sm text-warning-800 dark:text-warning-200 flex items-center gap-1"><AlertTriangle className="w-4 h-4" /> Online payment is not set up</p>
                <p className="text-slate-600 dark:text-slate-300">{gateway?.readiness?.simulated ? 'This server accepts test payments only.' : 'Students are asked to pay at the fee office.'} Contact SCOMS support to connect your Razorpay, PhonePe or Paytm account.</p>
              </>
            )}
            <p className="text-[11px] text-slate-500 flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" /> The gateway and its keys are managed by the SCOMS Super Admin; keys are stored encrypted.</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3 text-center text-xs">
          <div><p className="text-lg font-black text-success-700 dark:text-success-400">{s.PAID?.count || 0}</p><p className="text-slate-500">paid · {rupees(s.PAID?.amount)}</p></div>
          <div><p className="text-lg font-black text-warning-700 dark:text-warning-400">{s.CREATED?.count || 0}</p><p className="text-slate-500">waiting</p></div>
          <div><p className="text-lg font-black text-danger-700 dark:text-danger-400">{s.FAILED?.count || 0}</p><p className="text-slate-500">failed</p></div>
          <p className="col-span-3 text-[10px] text-slate-400">last 30 days</p>
        </div>
      </div>

      <div className="glass-card p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap gap-2 items-end text-xs">
          <label className="flex-1 min-w-[180px]">
            <span className="block font-semibold mb-1">Search</span>
            <span className="relative block">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-3 text-slate-400" />
              <input value={filters.search} onChange={(e) => setF('search', e.target.value)} placeholder="Student, admission no, receipt, transaction id" className="w-full pl-8 p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg" />
            </span>
          </label>
          <label>
            <span className="block font-semibold mb-1">Status</span>
            <select value={filters.status} onChange={(e) => setF('status', e.target.value)} className="p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
              <option value="">All</option>
              {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
          <label>
            <span className="block font-semibold mb-1">For</span>
            <select value={filters.purpose} onChange={(e) => setF('purpose', e.target.value)} className="p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
              <option value="">All</option>
              <option value="STUDENT_FEE">Fees</option>
              <option value="PRE_ADMISSION">Application fees</option>
            </select>
          </label>
          <label><span className="block font-semibold mb-1">From</span><input type="date" value={filters.from} onChange={(e) => setF('from', e.target.value)} className="p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg" /></label>
          <label><span className="block font-semibold mb-1">To</span><input type="date" value={filters.to} onChange={(e) => setF('to', e.target.value)} className="p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg" /></label>
          <button type="button" onClick={load} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700" aria-label="Refresh"><RefreshCw className="w-4 h-4" /></button>
          <button type="button" onClick={exportCsv} className="px-3 py-2.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-bold flex items-center gap-1"><Download className="w-4 h-4" /> Export CSV</button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="uppercase text-[10px] font-semibold text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Payer</th><th className="py-2 pr-3">Amount</th><th className="py-2 pr-3">Gateway</th>
                <th className="py-2 pr-3">Status</th><th className="py-2 pr-3">Receipt / reason</th><th className="py-2 pr-3">Transaction</th><th className="py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.length === 0 && <tr><td colSpan={8} className="py-8 text-center text-slate-500">{loading ? 'Loading…' : 'No online payments match.'}</td></tr>}
              {rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="py-2 pr-3 whitespace-nowrap text-slate-600 dark:text-slate-400">{when(r.createdAt)}</td>
                  <td className="py-2 pr-3"><p className="font-semibold text-slate-900 dark:text-white">{r.payer || '—'}</p><p className="text-[11px] text-slate-500">{r.reference}{r.purpose === 'PRE_ADMISSION' ? ' · application fee' : ''}</p></td>
                  <td className="py-2 pr-3 font-bold whitespace-nowrap">{rupees(r.amount)}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{PROVIDER[r.provider] || r.provider}{r.environment === 'TEST' && r.provider !== 'SIMULATED' ? <span className="text-[10px] text-warning-700"> (test)</span> : null}{r.paymentMethod ? <p className="text-[11px] text-slate-500">{r.paymentMethod}</p> : null}</td>
                  <td className="py-2 pr-3"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS[r.status]?.cls || ''}`}>{STATUS[r.status]?.label || r.status}</span></td>
                  <td className="py-2 pr-3 max-w-[220px]">{r.receiptNumber ? <span className="font-mono">{r.receiptNumber}</span> : <span className="text-slate-500">{r.failureReason || '—'}</span>}</td>
                  <td className="py-2 pr-3 font-mono text-[11px] text-slate-500 break-all max-w-[200px]">{r.gatewayPaymentId || '—'}<p className="text-[10px] text-slate-400">{r.merchantOrderId}</p></td>
                  <td className="py-2 text-right">
                    {r.status !== 'PAID' && r.provider !== 'SIMULATED' && (
                      <button type="button" disabled={checking === r.id} onClick={() => checkAgain(r)} className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold whitespace-nowrap disabled:opacity-50">{checking === r.id ? 'Checking…' : 'Check again'}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">{pagination.total} payments</span>
            <div className="flex gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40">Previous</button>
              <span className="py-1.5">Page {page} of {pagination.totalPages}</span>
              <button type="button" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40">Next</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default OnlinePaymentsPage;
