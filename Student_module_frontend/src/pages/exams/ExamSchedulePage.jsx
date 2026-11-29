import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useInstitution } from '../../context/InstitutionContext';
import { useNavigate } from 'react-router-dom';
import DataTable from '../../components/common/DataTable';
import PageHeader from '../../components/common/PageHeader';
import StatusBadge from '../../components/common/StatusBadge';
import examService from '../../services/examService';
import { Calendar, Loader2, Ticket } from 'lucide-react';
import { useNotification } from '../../context/NotificationContext';
import ErrorState from '../../components/common/ErrorState';
import { useAcademic } from '../../context/InstitutionContext';

export const ExamSchedulePage = () => {
  const { error: showError } = useNotification();
  const academic = useAcademic();
  const { isFeatureEnabled } = useInstitution();
  const navigate = useNavigate();
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    examService.getExamSchedule()
      .then((res) => setSchedules(res.data || []))
      .catch((err) => { showError(err.message || 'Failed to load exam schedule', 'Load Failed'); setError(true); })
      .finally(() => setLoading(false));
  }, [showError]);

  useEffect(() => { load(); }, [load]);

  // One "Download hall ticket" button per exam that is still upcoming or running
  // (the backend issues hall tickets only once the admin releases them, for SCHEDULED / ONGOING exams)
  const hallTicketExams = useMemo(() => {
    const byId = new Map();
    schedules.forEach((s) => {
      if (s.exam?.hallTicketsReleased && ['SCHEDULED', 'ONGOING'].includes(s.exam?.status) && !byId.has(s.examId)) byId.set(s.examId, s.exam.name);
    });
    return [...byId].map(([id, name]) => ({ id, name }));
  }, [schedules]);

  const columns = [
    { header: 'Subject Code', key: 'subject', sortable: false, render: (v) => <span className="font-mono font-bold text-indigo-600">{v?.code}</span> },
    { header: 'Subject Title', key: 'subject2', sortable: false, render: (_, row) => <span className="font-bold text-slate-900 dark:text-slate-100">{row.subject?.name}</span> },
    { header: 'Exam', key: 'exam', sortable: false, render: (v) => v?.name },
    { header: 'Date', key: 'examDate', render: (v) => <span className="font-bold text-rose-600">{new Date(v).toLocaleDateString('en-IN')}</span> },
    { header: 'Timings', key: 'startTime', sortable: false, render: (_, row) => `${row.startTime} - ${row.endTime}` },
    { header: 'Room', key: 'roomNumber', render: (v) => v || '—' },
    { header: 'Status', key: 'exam2', sortable: false, render: (_, row) => <StatusBadge status={row.exam?.status} size="sm" /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${academic.label('semester')} Examination Timetable`}
        subtitle="Subject-wise exam date, time, and room allocation"
      />

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-indigo-600" /></div>
      ) : error ? (
        <ErrorState onRetry={load} />
      ) : schedules.length === 0 ? (
        <div className="glass-card p-10 rounded-2xl border border-slate-200 dark:border-slate-800 text-center">
          <Calendar className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-xs text-slate-500">No exams scheduled yet.</p>
        </div>
      ) : (
        <>
          {isFeatureEnabled('examination.hall_tickets') && hallTicketExams.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {hallTicketExams.map((e) => (
                <button
                  key={e.id}
                  onClick={() => navigate(`/student/exams/${e.id}/hall-ticket`)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl"
                >
                  <Ticket className="w-4 h-4" /> Download hall ticket — {e.name}
                </button>
              ))}
            </div>
          )}
          <DataTable columns={columns} data={schedules} />
        </>
      )}
    </div>
  );
};

export default ExamSchedulePage;
