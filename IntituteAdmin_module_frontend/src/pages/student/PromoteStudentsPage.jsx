import React, { useState, useEffect, useCallback } from 'react';
import DataTable from '../../components/common/DataTable';
import FormSection from '../../components/common/FormSection';
import EmptyState from '../../components/common/EmptyState';
import ErrorState from '../../components/common/ErrorState';
import { useNotification } from '../../context/NotificationContext';
import { ArrowUpRight, Users, Loader2, AlertTriangle, X } from 'lucide-react';
import studentService from '../../services/studentService';
import sectionService from '../../services/sectionService';
import { useAcademic } from '../../context/InstitutionContext';

export const PromoteStudentsPage = () => {
  const academic = useAcademic();
  const { notifySuccess, notifyError } = useNotification();
  const [sections, setSections] = useState([]);
  const [fromSectionId, setFromSectionId] = useState('');
  const [toSectionId, setToSectionId] = useState('');
  const [students, setStudents] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [studentsError, setStudentsError] = useState(false);
  const [promoting, setPromoting] = useState(false);
  // Fee Policy "promotion with unpaid fees": the server answers 409 PROMOTION_DUES with who owes what
  const [dues, setDues] = useState(null); // { rule, message, total, students }
  const [reason, setReason] = useState('');

  const loadSections = useCallback(() => {
    setLoading(true);
    setError(false);
    sectionService.getAll()
      .then((res) => {
        const data = res.data || [];
        setSections(data);
        if (data.length > 0) setFromSectionId(data[0].id);
      })
      .catch((err) => { notifyError(`Failed to load sections: ${err.message}`); setError(true); })
      .finally(() => setLoading(false));
  }, [notifyError]);

  useEffect(() => { loadSections(); }, [loadSections]);

  const loadStudents = useCallback(() => {
    if (!fromSectionId) { setStudents([]); return; }
    setLoadingStudents(true);
    setStudentsError(false);
    studentService.getEverything({ sectionId: fromSectionId })
      .then((res) => {
        const list = res.data || [];
        setStudents(list);
        // Default to "promote everyone" — every student starts checked, so the
        // workflow is "uncheck who to hold back" rather than an invisible
        // empty-selection-means-everyone rule.
        setSelectedIds(list.map((s) => s.id));
      })
      .catch((err) => { notifyError(`Failed to load students: ${err.message}`); setStudentsError(true); })
      .finally(() => setLoadingStudents(false));
  }, [fromSectionId, notifyError]);

  useEffect(() => { loadStudents(); }, [loadStudents]);

  const columns = [
    { header: 'Roll No', key: 'rollNumber', render: (val) => <span className="font-mono font-bold text-brand-600">{val || '—'}</span> },
    { header: 'Student Name', key: 'firstName', sortable: false, render: (_v, row) => <span className="font-bold text-slate-900 dark:text-white">{row.firstName} {row.lastName}</span> },
    { header: `Current ${academic.label('section')}`, key: 'section', sortable: false, render: (val) => val?.name || '—' },
  ];

  const handlePromote = async () => {
    if (!toSectionId) {
      notifyError('Select a target section to promote into.');
      return;
    }
    if (selectedIds.length === 0) {
      notifyError('No students selected. Check at least one student to promote.');
      return;
    }
    await runPromote({});
  };

  const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
  const runPromote = async (extra) => {
    setPromoting(true);
    try {
      const res = await studentService.promote(selectedIds, toSectionId, extra);
      const held = res.data.heldBack?.length || 0;
      notifySuccess(`${res.data.promotedCount} student(s) promoted${held ? ` — ${held} held back for unpaid fees` : ''}.`, 'Promotion Complete');
      setDues(null);
      setReason('');
      loadStudents();
    } catch (err) {
      if (err.code === 'PROMOTION_DUES') {
        setDues({ message: err.message, ...(err.errors || {}) });
      } else {
        notifyError(`Failed to promote students: ${err.message}`);
      }
    } finally {
      setPromoting(false);
    }
  };

  const sectionLabel = (s) => `${s.semester?.course?.name || ''} — ${s.semester?.name || ''} — ${s.name} (${s._count?.students ?? 0} students)`;

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;
  }

  if (error) {
    return <ErrorState onRetry={loadSections} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Batch Promotion Module</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Bulk-move students from one section to another (e.g. next semester's section)</p>
      </div>

      {sections.length === 0 ? (
        <EmptyState title={`No ${academic.label('section')}s Set Up`} description={`Create ${academic.label('section').toLowerCase()}s under Institution Setup before promoting students.`} icon={Users} />
      ) : (
        <>
          <FormSection title={`Select ${academic.label('section')} Transition`} subtitle={`Choose the current ${academic.label('section').toLowerCase()} and the target ${academic.label('section').toLowerCase()} to promote into`}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">From {academic.label('section')}</label>
                <select value={fromSectionId} onChange={(e) => setFromSectionId(e.target.value)} className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border rounded-lg font-medium">
                  {sections.map((s) => <option key={s.id} value={s.id}>{sectionLabel(s)}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Promote To {academic.label('section')}</label>
                <select value={toSectionId} onChange={(e) => setToSectionId(e.target.value)} className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border rounded-lg font-medium">
                  <option value="">Select target section...</option>
                  {sections.filter((s) => s.id !== fromSectionId).map((s) => <option key={s.id} value={s.id}>{sectionLabel(s)}</option>)}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  onClick={handlePromote}
                  disabled={promoting || selectedIds.length === 0}
                  className="w-full flex items-center justify-center gap-2 px-5 py-2.5 bg-success-600 hover:bg-success-700 text-white rounded-xl font-bold text-xs shadow-md disabled:opacity-50"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>{promoting ? 'Promoting...' : `Promote ${selectedIds.length} of ${students.length} Student(s)`}</span>
                </button>
              </div>
            </div>
          </FormSection>

          {loadingStudents ? (
            <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-brand-600" /></div>
          ) : studentsError ? (
            <ErrorState onRetry={loadStudents} />
          ) : students.length === 0 ? (
            <div className="glass-card p-8 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
              No students in this section.
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Every student is checked by default (promote everyone) — uncheck anyone you want to hold back in this section instead.
              </p>
              <DataTable
                selectable
                selectedIds={selectedIds}
                onSelectRow={(id, checked) => {
                  if (checked) setSelectedIds([...selectedIds, id]);
                  else setSelectedIds(selectedIds.filter((x) => x !== id));
                }}
                onSelectAll={(checked, visibleRows) => {
                  const visibleIds = visibleRows.map((r) => r.id);
                  if (checked) {
                    setSelectedIds([...new Set([...selectedIds, ...visibleIds])]);
                  } else {
                    setSelectedIds(selectedIds.filter((id) => !visibleIds.includes(id)));
                  }
                }}
                columns={columns}
                data={students}
              />
            </>
          )}
        </>
      )}

      {dues && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 no-print" onClick={() => !promoting && setDues(null)}>
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Students with unpaid fees">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-warning-50 p-2.5 text-warning-600 dark:bg-warning-950/50"><AlertTriangle className="h-5 w-5" /></div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Students with unpaid fees</h3>
              </div>
              <button type="button" onClick={() => setDues(null)} disabled={promoting} className="text-slate-400 hover:text-slate-600"><X className="h-5 w-5" /></button>
            </div>
            <p className="mb-3 text-xs text-slate-600 dark:text-slate-300">{dues.message}</p>
            <ul className="mb-4 max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
              {(dues.students || []).map((s) => (
                <li key={s.studentId} className="flex items-center justify-between px-3 py-2">
                  <span><b>{s.name}</b> <span className="font-mono text-[10px] text-slate-400">{s.admissionNumber}</span></span>
                  <span className="font-bold text-danger-600">{inr(s.due)}</span>
                </li>
              ))}
            </ul>
            {dues.rule === 'BLOCK' && (
              <label className="mb-4 block text-xs font-semibold text-slate-700 dark:text-slate-300">Reason to promote them anyway (recorded in the audit log)
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Principal approved, fees to be paid by 15 June" className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-normal dark:border-slate-700 dark:bg-slate-800" />
              </label>
            )}
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button type="button" onClick={() => setDues(null)} disabled={promoting} className="rounded-lg bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">Cancel</button>
              {selectedIds.length > (dues.students || []).length && (
                <button type="button" onClick={() => runPromote({ duesAction: 'SKIP' })} disabled={promoting} className="rounded-lg border border-success-300 px-4 py-2 text-xs font-bold text-success-700 hover:bg-success-50 disabled:opacity-50 dark:border-success-800 dark:text-success-300">
                  Promote only the other {selectedIds.length - (dues.students || []).length}
                </button>
              )}
              {dues.rule === 'BLOCK' ? (
                <button type="button" onClick={() => runPromote({ duesAction: 'OVERRIDE', overrideReason: reason })} disabled={promoting || reason.trim().length < 5} className="rounded-lg bg-danger-600 px-4 py-2 text-xs font-bold text-white hover:bg-danger-700 disabled:opacity-50">Override and promote all</button>
              ) : (
                <button type="button" onClick={() => runPromote({ duesAction: 'CONFIRM' })} disabled={promoting} className="rounded-lg bg-success-600 px-4 py-2 text-xs font-bold text-white hover:bg-success-700 disabled:opacity-50">Promote everyone</button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PromoteStudentsPage;
