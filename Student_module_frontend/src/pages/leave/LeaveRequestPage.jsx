import React, { useState, useEffect, useCallback } from 'react';
import DataTable from '../../components/common/DataTable';
import PageHeader from '../../components/common/PageHeader';
import StatusBadge from '../../components/common/StatusBadge';
import ApplyLeaveModal from '../../components/modals/ApplyLeaveModal';
import ErrorState from '../../components/common/ErrorState';
import { useNotification } from '../../context/NotificationContext';
import leaveService from '../../services/leaveService';
import { ApprovalChainBadge } from '../../../../shared/components/ApprovalChainBadge';

// Fallback only — real names come from the institution's own leave-type list (/leave/types)
const TYPE_LABELS = { MEDICAL: 'Medical Leave', CASUAL: 'Casual / Personal Leave', DUTY: 'On Duty (OD)', EARNED: 'Earned Leave' };
const STATUS_LABELS = { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled' };

const daysBetween = (start, end) => Math.round((new Date(end) - new Date(start)) / 86400000) + 1;

export const LeaveRequestPage = () => {
  const { error: showError } = useNotification();
  const [modalOpen, setModalOpen] = useState(false);
  const [leaves, setLeaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [typeLabels, setTypeLabels] = useState(TYPE_LABELS);

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    // The institution's own leave types (customised names) — never blocks the list if it fails
    leaveService.getLeaveTypes()
      .then((res) => setTypeLabels({ ...TYPE_LABELS, ...Object.fromEntries((res.data || []).map((t) => [t.code, t.label])) }))
      .catch(() => {});
    leaveService.getMyLeaves()
      .then((res) => setLeaves(res.data || []))
      .catch((err) => { showError(err.message || 'Failed to load leave requests', 'Load Failed'); setError(true); })
      .finally(() => setLoading(false));
  }, [showError]);

  useEffect(() => { load(); }, [load]);

  const columns = [
    { header: 'Type', key: 'type', render: (v) => <span className="font-bold text-slate-900 dark:text-slate-100">{typeLabels[v] || v}</span> },
    { header: 'From Date', key: 'startDate', render: (v) => new Date(v).toLocaleDateString() },
    { header: 'To Date', key: 'endDate', render: (v) => new Date(v).toLocaleDateString() },
    // school days: Sundays and the school's holidays are not counted
    { header: 'Days', key: 'startDate', sortable: false, render: (_v, row) => (row.schoolDays !== undefined ? `${row.schoolDays} school day(s)` : `${daysBetween(row.startDate, row.endDate)} Day(s)`) },
    { header: 'Reason', key: 'reason' },
    { header: 'Approved By', key: 'approvedBy', render: (v) => v || '—' },
    {
      header: 'Status', key: 'status',
      // step by step through the school's approval chain: where it is now
      render: (v, row) => <div><StatusBadge status={STATUS_LABELS[v] || v} size="sm" />{v === 'PENDING' && <ApprovalChainBadge chain={row.approvalChain} className="mt-1" />}</div>,
    },
  ];

  if (error) {
    return <ErrorState onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Student Leave & Absence Requests"
        subtitle="Apply for medical leaves, personal absences, or On Duty (OD) approvals. Requests go to your class teacher and the institution office for approval."
        actionLabel="Apply Leave"
        onAction={() => setModalOpen(true)}
      />

      <DataTable columns={columns} data={leaves} loading={loading} />

      <ApplyLeaveModal isOpen={modalOpen} onClose={() => setModalOpen(false)} onSubmitted={load} />
    </div>
  );
};

export default LeaveRequestPage;
