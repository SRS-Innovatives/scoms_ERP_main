import React, { useState, useEffect, useCallback } from 'react';
import DataTable from '../../components/common/DataTable';
import SearchFilterBar from '../../components/common/SearchFilterBar';
import EmptyState from '../../components/common/EmptyState';
import FormModal from '../../components/common/FormModal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { useNotification } from '../../context/NotificationContext';
import { useAcademic } from '../../context/InstitutionContext';
import courseService from '../../services/courseService';
import departmentService from '../../services/departmentService';
import programService from '../../services/programService';
import { GraduationCap, Edit, Trash2 } from 'lucide-react';

const emptyForm = { departmentId: '', code: '', name: '', durationYears: '', programId: '' };

export const CourseClassSetupPage = () => {
  const { notifySuccess, notifyError } = useNotification();
  const academic = useAcademic();
  // Same underlying Course table for every institution type — a school configures its
  // Standards/Classes here, a college its degree Courses. Terms and whether Programs
  // apply both come from the institution's academic structure.
  const unit = academic.label('course');
  const usesPrograms = academic.isLevelEnabled('program');
  const isSchool = academic.type === 'SCHOOL'; // example text only
  const [courses, setCourses] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [programs, setPrograms] = useState([]);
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
      const [courseRes, deptRes, programRes] = await Promise.all([
        courseService.getAll(),
        departmentService.getAll(),
        usesPrograms ? programService.getAll() : Promise.resolve({ data: [] }),
      ]);
      setCourses(courseRes.data || []);
      setDepartments(deptRes.data || []);
      setPrograms(programRes.data || []);
    } catch (error) {
      notifyError(`Failed to load ${unit.toLowerCase()}s: ${error.message}`);
    } finally {
      setLoading(false);
    }
  }, [notifyError, usesPrograms, unit]);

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
    setForm({ departmentId: row.departmentId, code: row.code, name: row.name, durationYears: row.durationYears, programId: row.programId || '' });
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    const { programId, ...rest } = form;
    const payload = usesPrograms ? { ...rest, programId: programId || null } : rest;
    try {
      if (editingId) {
        await courseService.update(editingId, payload);
        notifySuccess(`${unit} ${form.name} updated successfully!`);
      } else {
        await courseService.create(payload);
        notifySuccess(`${unit} ${form.name} created successfully!`);
      }
      setModalOpen(false);
      fetchAll();
    } catch (error) {
      notifyError(`Failed to save ${unit.toLowerCase()}: ${error.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await courseService.remove(deleteTarget.id);
      notifySuccess(`${unit} ${deleteTarget.name} deleted.`);
      setDeleteTarget(null);
      fetchAll();
    } catch (error) {
      notifyError(`Failed to delete: ${error.message}`);
      setDeleteTarget(null);
    }
  };

  const columns = [
    { header: `${unit} Code`, key: 'code', render: (val) => <span className="font-mono font-bold text-brand-600">{val}</span> },
    { header: `${unit} Name`, key: 'name', render: (val) => <span className="font-bold text-slate-900 dark:text-white">{val}</span> },
    { header: academic.label('department'), key: 'department', sortable: false, render: (val) => val?.name || '-' },
    ...(usesPrograms ? [{ header: academic.label('program'), key: 'program', sortable: false, render: (val) => val?.name || '-' }] : []),
    { header: 'Duration', key: 'durationYears', render: (val) => `${val} Year${val === 1 ? '' : 's'}` },
    { header: 'Students', key: '_count', sortable: false, render: (val) => `${val?.students ?? 0} Enrolled` },
    { header: 'Subjects', key: '_countSub', sortable: false, render: (_, row) => `${row._count?.subjectClassMappings ?? 0} Subjects` },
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

  const filtered = courses.filter((c) => c.name?.toLowerCase().includes(search.toLowerCase()) || c.code?.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">{unit} Setup</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {isSchool ? `Configure each ${unit.toLowerCase()} (e.g. ${unit} 1 to ${unit} 12) and its duration` : `Configure each ${unit.toLowerCase()} and its duration`}
        </p>
      </div>

      <SearchFilterBar
        searchQuery={search}
        onSearchChange={setSearch}
        placeholder={`Search ${unit.toLowerCase()}s...`}
        addLabel={`Add New ${unit}`}
        onAddClick={openAddModal}
        onRefreshClick={fetchAll}
      />

      {!loading && filtered.length === 0 ? (
        <EmptyState title={`No ${unit}s Found`} description={`Add a ${unit.toLowerCase()} to get started. You'll need a ${academic.label('department').toLowerCase()} first.`} actionLabel={`Add New ${unit}`} onAction={openAddModal} />
      ) : (
        <DataTable columns={columns} data={filtered} loading={loading} />
      )}

      <FormModal
        isOpen={modalOpen}
        title={editingId ? `Edit ${unit}` : `Add ${unit}`}
        subtitle={`Define ${unit.toLowerCase()} code, name, ${academic.label('department').toLowerCase()} and duration`}
        icon={GraduationCap}
        submitLabel={editingId ? 'Save Changes' : `Create ${unit}`}
        isSubmitting={submitting}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        values={form}
        onChange={(name, value) => setForm((prev) => ({ ...prev, [name]: value }))}
        fields={[
          {
            name: 'departmentId',
            label: academic.label('department'),
            type: 'select',
            required: true,
            span: 'full',
            options: departments.map((d) => ({ value: d.id, label: `${d.name} (${d.code})` })),
          },
          { name: 'code', label: `${unit} Code (e.g. ${isSchool ? 'STD-10' : 'BTECH-CSE'})`, required: true },
          { name: 'name', label: `${unit} Name`, required: true },
          { name: 'durationYears', label: 'Duration (Years)', type: 'number', required: true },
          ...(!usesPrograms
            ? []
            : [
                {
                  name: 'programId',
                  label: `${academic.label('program')} (optional)`,
                  type: 'select',
                  span: 'full',
                  placeholder: '- None -',
                  options: programs
                    .filter((p) => !form.departmentId || p.departmentId === form.departmentId)
                    .map((p) => ({ value: p.id, label: `${p.name} (${p.code})` })),
                },
              ]),
        ]}
      />

      <ConfirmDialog
        isOpen={!!deleteTarget}
        title={`Delete ${unit}`}
        message={`Are you sure you want to delete "${deleteTarget?.name}"? This cannot be undone.`}
        confirmText="Delete"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

export default CourseClassSetupPage;
