import React, { useState, useEffect, useCallback } from 'react';
import DataTable from '../../components/common/DataTable';
import Pagination from '../../components/common/Pagination';
import SearchFilterBar from '../../components/common/SearchFilterBar';
import StatusBadge from '../../components/common/StatusBadge';
import StudentCard from '../../components/common/StudentCard';
import EmptyState from '../../components/common/EmptyState';
import ErrorState from '../../components/common/ErrorState';
import { useNotification } from '../../context/NotificationContext';
import { useNavigate } from 'react-router-dom';
import { Grid, List, Plus, CreditCard, Users, Loader2 } from 'lucide-react';
import studentService from '../../services/studentService';
import { useAcademic } from '../../context/InstitutionContext';

export const StudentListPage = () => {
  const academic = useAcademic();
  const { notifyError } = useNotification();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState('table');
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // The API returns one page at a time (default 10) plus the real total in `meta` — the list
  // used to load only page 1, so an institution with 100 students showed just the newest 10.
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    studentService.getAll({ search, page, limit: pageSize })
      .then((res) => {
        const rows = res.data || [];
        setStudents(rows);
        setTotal(res.meta?.total ?? rows.length);
        // e.g. the last page emptied by a narrower search — jump back to the last page that exists
        if (rows.length === 0 && page > 1 && res.meta?.total > 0) setPage(Math.ceil(res.meta.total / pageSize));
      })
      .catch((err) => { notifyError(`Failed to load students: ${err.message}`); setError(true); })
      .finally(() => setLoading(false));
  }, [search, page, pageSize, notifyError]);

  useEffect(() => {
    const timer = setTimeout(load, 300); // debounce search
    return () => clearTimeout(timer);
  }, [load]);

  const onSearch = (value) => { setSearch(value); setPage(1); };
  const pagination = {
    page,
    pageSize,
    total,
    onPageChange: setPage,
    onPageSizeChange: (size) => { setPageSize(size); setPage(1); },
  };

  // Map real fields to the shape StudentCard/DataTable expect.
  const mapped = students.map((s) => ({
    id: s.id,
    name: `${s.firstName} ${s.lastName}`,
    photo: s.user?.avatar,
    scomsId: s.user?.scomsId || '—',
    rollNo: s.rollNumber || '—',
    regNo: s.registerNumber || s.admissionNumber,
    course: `${s.course?.name || '—'} / ${s.department?.name || '—'}`,
    yearSem: `${s.section?.semester?.name || '—'} - ${s.section?.name || '—'}`,
    scholarship: s.scholarship,
    feeStatus: s.feeStatus,
  }));

  const columns = [
    {
      header: 'Student Name',
      key: 'name',
      render: (val, row) => (
        <div className="flex items-center gap-3">
          {row.photo ? (
            <img src={row.photo} alt={val} className="w-9 h-9 rounded-full object-cover border border-slate-200" />
          ) : (
            <div className="w-9 h-9 rounded-full bg-brand-100 dark:bg-brand-950 flex items-center justify-center text-brand-600 font-bold text-xs">
              {val.charAt(0)}
            </div>
          )}
          <div>
            <p className="font-bold text-slate-900 dark:text-white leading-tight">{val}</p>
            <p className="text-[10px] text-slate-400 font-mono">Reg: {row.regNo}</p>
          </div>
        </div>
      )
    },
    { header: 'SCOMS ID', key: 'scomsId', render: (val) => <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{val}</span> },
    { header: 'Roll No', key: 'rollNo', render: (val) => <span className="font-mono font-bold text-brand-600 dark:text-brand-400">{val}</span> },
    { header: `${academic.label('course')} & ${academic.label('department')}`, key: 'course' },
    { header: 'Year / Sem', key: 'yearSem' },
    { header: 'Scholarship', key: 'scholarship', render: (val) => <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{val}</span> },
    { header: 'Fee Status', key: 'feeStatus', render: (val) => <StatusBadge status={val} /> },
    {
      header: 'Actions',
      key: 'id',
      sortable: false,
      render: (id) => (
        <div className="flex items-center gap-2">
          <button
            onClick={() => navigate(`/admin/student/profile?id=${id}`)}
            className="px-2.5 py-1 bg-brand-50 dark:bg-brand-950 text-brand-700 dark:text-brand-300 rounded-lg text-xs font-semibold hover:bg-brand-100"
          >
            Profile
          </button>
          <button
            onClick={() => navigate(`/admin/student/id-card?id=${id}`)}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            title="ID Card"
          >
            <CreditCard className="w-4 h-4" />
          </button>
        </div>
      )
    }
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Student Master Directory
            {total > 0 && <span className="ml-2 text-sm font-semibold text-slate-400">({total.toLocaleString('en-IN')}{search ? ' found' : ''})</span>}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Comprehensive list of all registered students, courses, fee & scholarship status</p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
            <button
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded-lg text-xs font-semibold ${viewMode === 'table' ? 'bg-white dark:bg-slate-900 shadow-xs text-brand-600' : 'text-slate-400'}`}
            >
              <List className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-lg text-xs font-semibold ${viewMode === 'grid' ? 'bg-white dark:bg-slate-900 shadow-xs text-brand-600' : 'text-slate-400'}`}
            >
              <Grid className="w-4 h-4" />
            </button>
          </div>

          <button
            onClick={() => navigate('/admin/student/admission')}
            className="flex items-center gap-1.5 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-xl shadow-xs transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>Add Student</span>
          </button>
        </div>
      </div>

      <SearchFilterBar
        searchQuery={search}
        onSearchChange={onSearch}
        placeholder="Search by name, SCOMS ID, roll no, reg no..."
      />

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>
      ) : error ? (
        <ErrorState onRetry={load} />
      ) : mapped.length === 0 ? (
        <EmptyState title="No Students Found" description="No students match your search, or none have been admitted yet." icon={Users} />
      ) : viewMode === 'table' ? (
        <DataTable columns={columns} data={mapped} serverPagination={pagination} />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {mapped.map((s) => (
              <StudentCard
                key={s.id}
                student={s}
                onViewDetails={() => navigate(`/admin/student/profile?id=${s.id}`)}
                onPrintCard={() => navigate(`/admin/student/id-card?id=${s.id}`)}
              />
            ))}
          </div>
          <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800">
            <Pagination
              currentPage={page}
              totalPages={Math.max(1, Math.ceil(total / pageSize))}
              pageSize={pageSize}
              totalItems={total}
              onPageChange={setPage}
              onPageSizeChange={pagination.onPageSizeChange}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentListPage;
