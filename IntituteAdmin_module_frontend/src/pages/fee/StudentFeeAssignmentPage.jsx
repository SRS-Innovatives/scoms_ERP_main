import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import DataTable from '../../components/common/DataTable';
import StatusBadge from '../../components/common/StatusBadge';
import EmptyState from '../../components/common/EmptyState';
import { useNotification } from '../../context/NotificationContext';
import { AlertTriangle, Search } from 'lucide-react';
import feeService from '../../services/feeService';
import { useAcademic } from '../../context/InstitutionContext';

export const StudentFeeAssignmentPage = () => {
  const academic = useAcademic();
  const navigate = useNavigate();
  const { notifyError } = useNotification();
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  // paged on the server: the screen used to download every assignment of the institution
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState('');
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [everAny, setEverAny] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => { setQ(typed.trim()); setPage(1); }, 400);
    return () => clearTimeout(t);
  }, [typed]);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit: pageSize };
      if (status) params.status = status;
      if (q) params.q = q;
      const assignRes = await feeService.getAssignments(params);
      setAssignments(assignRes.data || []);
      const n = assignRes.meta?.total ?? (assignRes.data || []).length;
      setTotal(n);
      if (!status && !q) setEverAny(n > 0);
    } catch (error) {
      notifyError(`Failed to load fee assignments: ${error.message}`);
    } finally {
      setLoading(false);
    }
  }, [notifyError, page, pageSize, status, q]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const columns = [
    { header: 'Roll No', key: 'student', sortable: false, render: (val) => <span className="font-mono font-bold text-brand-600">{val?.rollNumber}</span> },
    { header: 'Student Name', key: 'student2', sortable: false, render: (_, row) => <span className="font-bold text-slate-900 dark:text-white">{row.student?.firstName} {row.student?.lastName}</span> },
    { header: academic.label('course'), key: 'student3', sortable: false, render: (_, row) => row.student?.course?.name },
    { header: 'Fee Structure', key: 'feeStructure', sortable: false, render: (val) => val?.name },
    { header: 'Total (₹)', key: 'totalAmount', render: (val) => <span className="font-mono">₹{val.toLocaleString()}</span> },
    { header: 'Scholarship / Discount (₹)', key: 'discountAmount', render: (val) => <span className="font-semibold text-success-700">{val > 0 ? `₹${val.toLocaleString()}` : '—'}</span> },
    { header: 'Net Payable (₹)', key: 'dueAmount', render: (val, row) => <span className="font-mono font-bold text-slate-900 dark:text-white">₹{(row.totalAmount - row.discountAmount).toLocaleString()}</span> },
    { header: 'Status', key: 'status', render: (val) => <StatusBadge status={val} /> },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Student Fee Assignment (Legacy)</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Existing individual fee assignments — view only</p>
      </div>

      <div className="flex items-start gap-3 p-4 rounded-2xl border border-warning-200 dark:border-warning-800 bg-warning-50 dark:bg-warning-950/30">
        <AlertTriangle className="w-4 h-4 text-warning-600 shrink-0 mt-0.5" />
        <p className="text-xs text-warning-800 dark:text-warning-300">
          This legacy fee system no longer accepts new assignments. Existing assignments below remain viewable and collectible.
          To assign a fee to a student, publish a structure in{' '}
          <button onClick={() => navigate('/admin/fee/structure-builder')} className="font-bold underline">Fee Structure Builder</button> and assign it from there.
        </p>
      </div>

      {everAny === false ? (
        <EmptyState title="No Legacy Fee Assignments" description="No individual fee assignments were ever created with the classic fee system for this institution." />
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-[14rem] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search student name, roll no or admission no…" className="w-full rounded-lg border border-slate-200 bg-white p-2 pl-8 text-xs dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="rounded-lg border border-slate-200 bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-800" aria-label="Status">
              <option value="">All statuses</option>
              <option value="PENDING">Pending</option>
              <option value="PARTIAL">Partly paid</option>
              <option value="PAID">Paid</option>
            </select>
          </div>
          <DataTable
            columns={columns}
            data={assignments}
            loading={loading}
            exportName="Student Fee Assignments"
            serverPagination={{ page, pageSize, total, onPageChange: setPage, onPageSizeChange: (n) => { setPageSize(n); setPage(1); } }}
          />
        </>
      )}
    </div>
  );
};

export default StudentFeeAssignmentPage;
