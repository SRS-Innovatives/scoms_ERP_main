import React, { useState, useEffect, useCallback } from 'react';
import DataTable from '../../components/common/DataTable';
import SearchFilterBar from '../../components/common/SearchFilterBar';
import EmptyState from '../../components/common/EmptyState';
import FormModal from '../../components/common/FormModal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { useNotification } from '../../context/NotificationContext';
import { useAcademic } from '../../context/InstitutionContext';
import semesterService from '../../services/semesterService';
import courseService from '../../services/courseService';
import academicYearService from '../../services/academicYearService';
import batchService from '../../services/batchService';
import { BookOpen, Edit, Trash2 } from 'lucide-react';

const emptyForm = { courseId: '', academicYearId: '', name: '', semesterNumber: '', batchId: '' };

export const SemesterSetupPage = () => {
  const { notifySuccess, notifyError } = useNotification();
  const academic = useAcademic();
  // Term / Semester / Trimester / Year and whether batches apply come from the
  // institution's academic structure, not its type
  const termUnit = academic.label('semester');
  const classUnit = academic.label('course');
  const yearUnit = academic.label('academicYear');
  const usesBatches = academic.isLevelEnabled('batch');
  const [semesters, setSemesters] = useState([]);
  const [courses, setCourses] = useState([]);
  const [academicYears, setAcademicYears] = useState([]);
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [semRes, courseRes, ayRes, batchRes] = await Promise.all([
        semesterService.getAll(),
        courseService.getAll(),
        academicYearService.getAll(),
        usesBatches ? batchService.getAll() : Promise.resolve({ data: [] }),
      ]);
      setSemesters(semRes.data || []);
      setCourses(courseRes.data || []);
      setAcademicYears(ayRes.data || []);
      setBatches(batchRes.data || []);
    } catch (error) {
      notifyError(`Failed to load ${termUnit.toLowerCase()}s: ${error.message}`);
    } finally {
      setLoading(false);
    }
  }, [notifyError, usesBatches, termUnit]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const openAddModal = () => {
    setEditingId(null);
    setForm(emptyForm);
    setModalOpen(true);
  };

  const openEditModal = (row) => {
    setEditingId(row.id);
    setForm({ courseId: row.courseId, academicYearId: row.academicYearId, name: row.name, semesterNumber: row.semesterNumber, batchId: row.batchId || '' });
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (editingId) {
        await semesterService.update(editingId, {
          name: form.name,
          semesterNumber: form.semesterNumber,
          academicYearId: form.academicYearId,
          ...(usesBatches && { batchId: form.batchId || null }),
        });
        notifySuccess(`${termUnit} ${form.name} updated successfully!`);
      } else {
        const { batchId, ...rest } = form;
        await semesterService.create(!usesBatches || !batchId ? rest : form);
        notifySuccess(`${termUnit} ${form.name} created successfully!`);
      }
      setModalOpen(false);
      fetchAll();
    } catch (error) {
      notifyError(`Failed to save ${termUnit.toLowerCase()}: ${error.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await semesterService.remove(deleteTarget.id);
      notifySuccess(`${termUnit} ${deleteTarget.name} deleted.`);
      setDeleteTarget(null);
      fetchAll();
    } catch (error) {
      notifyError(`Failed to delete: ${error.message}`);
      setDeleteTarget(null);
    }
  };

  const columns = [
    { header: `${termUnit} Title`, key: 'name', render: (val) => <span className="font-bold text-slate-900 dark:text-white">{val}</span> },
    { header: classUnit, key: 'course', sortable: false, render: (val) => val?.name || '-' },
    { header: yearUnit, key: 'academicYear', sortable: false, render: (val) => val?.yearName || '-' },
    ...(usesBatches ? [{ header: academic.label('batch'), key: 'batch', sortable: false, render: (val) => val?.name || '-' }] : []),
    { header: `${academic.label('section')}s`, key: '_count', sortable: false, render: (val) => `${val?.sections ?? 0} ${academic.label('section')}s` },
    {
      header: 'Actions',
      key: 'actions',
      sortable: false,
      render: (_, row) => (
        <div className="flex items-center gap-2">
          <button onClick={() => openEditModal(row)} className="p-1.5 text-slate-500 hover:text-brand-600 rounded-lg hover:bg-brand-50 dark:hover:bg-brand-950">
            <Edit className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => setDeleteTarget(row)} className="p-1.5 text-slate-500 hover:text-danger-600 rounded-lg hover:bg-danger-50 dark:hover:bg-danger-950">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ];

  const filtered = semesters.filter((s) => s.name?.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">{termUnit} Setup</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Manage {termUnit.toLowerCase()} schedules for each {classUnit.toLowerCase()}/{yearUnit.toLowerCase()}</p>
      </div>

      <SearchFilterBar searchQuery={search} onSearchChange={setSearch} addLabel={`Add ${termUnit}`} onAddClick={openAddModal} onRefreshClick={fetchAll} />

      {!loading && filtered.length === 0 ? (
        <EmptyState title={`No ${termUnit}s Found`} description={`Add a ${termUnit.toLowerCase()} to get started. You'll need a ${classUnit.toLowerCase()} and ${yearUnit.toLowerCase()} first.`} actionLabel={`Add ${termUnit}`} onAction={openAddModal} />
      ) : (
        <DataTable columns={columns} data={filtered} loading={loading} />
      )}

      <FormModal
        isOpen={modalOpen}
        title={editingId ? `Edit ${termUnit}` : `Add ${termUnit}`}
        subtitle={`Link a ${termUnit.toLowerCase()} to its ${classUnit.toLowerCase()} and ${yearUnit.toLowerCase()}`}
        icon={BookOpen}
        submitLabel={editingId ? 'Save Changes' : `Create ${termUnit}`}
        isSubmitting={submitting}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        values={form}
        onChange={(name, value) => setForm((prev) => ({ ...prev, [name]: value }))}
        fields={[
          {
            name: 'courseId',
            label: classUnit,
            type: 'select',
            required: true,
            span: 'full',
            disabled: !!editingId,
            options: courses.map((c) => ({ value: c.id, label: c.name })),
          },
          {
            name: 'academicYearId',
            label: yearUnit,
            type: 'select',
            required: true,
            span: 'full',
            options: academicYears.map((y) => ({ value: y.id, label: y.yearName })),
          },
          { name: 'name', label: `${termUnit} Title (e.g. ${termUnit} 1)`, required: true },
          { name: 'semesterNumber', label: `${termUnit} Number`, type: 'number', required: true },
          ...(!usesBatches
            ? []
            : [
                {
                  name: 'batchId',
                  label: `${academic.label('batch')} (optional)`,
                  type: 'select',
                  span: 'full',
                  placeholder: '- None -',
                  options: batches.filter((b) => b.courseId === form.courseId).map((b) => ({ value: b.id, label: b.name })),
                },
              ]),
        ]}
      />

      <ConfirmDialog
        isOpen={!!deleteTarget}
        title={`Delete ${termUnit}`}
        message={`Are you sure you want to delete "${deleteTarget?.name}"? This cannot be undone.`}
        confirmText="Delete"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

export default SemesterSetupPage;
