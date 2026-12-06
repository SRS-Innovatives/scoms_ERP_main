import React, { useState, useEffect, useCallback } from 'react';
import DataTable from '../../components/common/DataTable';
import SearchFilterBar from '../../components/common/SearchFilterBar';
import EmptyState from '../../components/common/EmptyState';
import FormModal from '../../components/common/FormModal';
import { useNotification } from '../../context/NotificationContext';
import enquiryService from '../../services/enquiryService';
import { UserPlus, Phone, Mail, FileInput, X, AlertTriangle, ExternalLink, Loader2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAcademic, useInstitution } from '../../context/InstitutionContext';

const emptyForm = {
  studentName: '', parentName: '', phone: '', email: '', classAppliedFor: '', source: 'WALK_IN', followUpDate: '', notes: '',
};

const SOURCES = ['WALK_IN', 'PHONE', 'WEBSITE', 'REFERRAL', 'SOCIAL_MEDIA', 'OTHER'];
// CONVERTED is not picked by hand: "Convert to application" sets it and creates the application
const STATUSES = ['NEW', 'CONTACTED', 'FOLLOW_UP', 'LOST'];

const STATUS_STYLES = {
  NEW: 'bg-brand-100 text-brand-700 dark:bg-brand-500/15 dark:text-brand-400',
  CONTACTED: 'bg-info-100 text-info-700 dark:bg-info-500/15 dark:text-info-400',
  FOLLOW_UP: 'bg-warning-100 text-warning-700 dark:bg-warning-500/15 dark:text-warning-400',
  CONVERTED: 'bg-success-100 text-success-700 dark:bg-success-500/15 dark:text-success-400',
  LOST: 'bg-danger-100 text-danger-700 dark:bg-danger-500/15 dark:text-danger-400',
};

/** Confirm converting an enquiry: what is copied, and any application that looks like the same child. */
const ConvertModal = ({ enquiry, onClose, onConverted }) => {
  const { notifySuccess, notifyError } = useNotification();
  const [dupes, setDupes] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!enquiry) return;
    setDupes(null);
    enquiryService.duplicates(enquiry.id).then((r) => setDupes(r.data || [])).catch(() => setDupes([]));
  }, [enquiry]);

  if (!enquiry) return null;

  const convert = async () => {
    setBusy(true);
    try {
      const res = await enquiryService.convert(enquiry.id);
      notifySuccess(res.message || 'Application created');
      onConverted(res.data);
    } catch (err) {
      notifyError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const rows = [
    ['Student', enquiry.studentName],
    ['Parent', enquiry.parentName || '—'],
    ['Phone', enquiry.phone],
    ['Email', enquiry.email || '—'],
    ['Class', enquiry.classAppliedFor || '—'],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Convert to admission application</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 mb-3">These details are copied into a new application, which starts as <b>Under review</b>. Notes, counsellor and follow-up date come along too.</p>
        <dl className="grid grid-cols-3 gap-y-1.5 text-xs">
          {rows.map(([k, v]) => (
            <React.Fragment key={k}>
              <dt className="text-slate-500">{k}</dt>
              <dd className="col-span-2 font-semibold text-slate-900 dark:text-white break-words">{v}</dd>
            </React.Fragment>
          ))}
        </dl>
        {dupes === null ? (
          <p className="mt-4 text-[11px] text-slate-400 flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" />Checking for an existing application…</p>
        ) : dupes.length > 0 ? (
          <div className="mt-4 p-3 rounded-xl bg-warning-50 dark:bg-warning-950/30 text-warning-800 dark:text-warning-300 text-xs">
            <p className="font-bold flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" />Possible duplicate</p>
            {dupes.map((d) => (
              <p key={d.id} className="mt-1">{d.applicationNumber} — {d.studentName} ({String(d.status).replace(/_/g, ' ').toLowerCase()})</p>
            ))}
            <p className="mt-1">Same parent phone and student name. You can still convert if this is a different application.</p>
          </div>
        ) : null}
        <div className="flex items-center justify-end gap-2 mt-5">
          <button onClick={onClose} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg font-semibold text-xs">Cancel</button>
          <button onClick={convert} disabled={busy || dupes === null} className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-semibold text-xs disabled:opacity-50">
            {busy ? 'Converting…' : dupes?.length ? 'Convert anyway' : 'Convert'}
          </button>
        </div>
      </div>
    </div>
  );
};

export const EnquiryManagementPage = () => {
  const academic = useAcademic();
  const navigate = useNavigate();
  const { isModuleEnabled } = useInstitution();
  // applications live in the Pre-Admission module; without it, there is nothing to convert into
  const canConvert = isModuleEnabled('pre_admission');
  const { notifySuccess, notifyError } = useNotification();
  const [converting, setConverting] = useState(null);
  const [enquiries, setEnquiries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [submitting, setSubmitting] = useState(false);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await enquiryService.getAll();
      setEnquiries(res.data || []);
    } catch (error) {
      notifyError(`Failed to load enquiries: ${error.message}`);
    } finally {
      setLoading(false);
    }
  }, [notifyError]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await enquiryService.create(form);
      notifySuccess(`Enquiry for ${form.studentName} logged successfully!`);
      setModalOpen(false);
      setForm(emptyForm);
      fetchAll();
    } catch (error) {
      notifyError(`Failed to log enquiry: ${error.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (row, status) => {
    try {
      await enquiryService.update(row.id, { status });
      notifySuccess(`Enquiry marked as ${status.replace('_', ' ')}`);
      fetchAll();
    } catch (error) {
      notifyError(`Failed to update: ${error.message}`);
    }
  };

  const columns = [
    {
      header: 'Student', key: 'studentName',
      render: (val, row) => (
        <div>
          <p className="font-bold text-slate-900 dark:text-white">{val}</p>
          {row.classAppliedFor && <p className="text-[10px] text-slate-400">Class {row.classAppliedFor}</p>}
        </div>
      ),
    },
    { header: 'Parent', key: 'parentName', render: (val) => val || '—' },
    {
      header: 'Contact', key: 'phone', sortable: false,
      render: (_, row) => (
        <div className="flex items-center gap-2 text-xs">
          <a href={`tel:${row.phone}`} className="flex items-center gap-1 text-slate-500 hover:text-brand-600" onClick={(e) => e.stopPropagation()}>
            <Phone className="w-3 h-3" /> {row.phone}
          </a>
          {row.email && <Mail className="w-3 h-3 text-slate-400" title={row.email} />}
        </div>
      ),
    },
    { header: 'Source', key: 'source', render: (val) => <span className="text-[10px] font-semibold text-slate-500 uppercase">{val.replace('_', ' ')}</span> },
    {
      header: 'Status', key: 'status', sortable: false,
      render: (val, row) => (val === 'CONVERTED' ? (
        <span className={`text-[10px] font-bold px-2 py-1 rounded-lg ${STATUS_STYLES.CONVERTED}`}>CONVERTED</span>
      ) : (
        <select
          value={val}
          onChange={(e) => handleStatusChange(row, e.target.value)}
          onClick={(e) => e.stopPropagation()}
          className={`text-[10px] font-bold px-2 py-1 rounded-lg border-0 ${STATUS_STYLES[val] || STATUS_STYLES.NEW}`}
        >
          {STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </select>
      )),
    },
    { header: 'Follow-up', key: 'followUpDate', render: (val) => val ? new Date(val).toLocaleDateString() : '—' },
    {
      header: 'Admission', key: 'application', sortable: false,
      render: (app, row) => {
        if (app) {
          return (
            <button onClick={() => navigate(`/admin/admissions/pre-admission?search=${encodeURIComponent(app.applicationNumber)}`)} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline">
              Application {app.applicationNumber} <ExternalLink className="w-3 h-3" />
            </button>
          );
        }
        if (!canConvert || row.status === 'LOST') return <span className="text-slate-400">—</span>;
        return (
          <div>
            {row.status === 'CONVERTED' && <p className="text-[10px] text-warning-700 dark:text-warning-300 mb-1">Converted — no application yet</p>}
            <button onClick={() => setConverting(row)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-brand-50 text-brand-700 hover:bg-brand-100 dark:bg-brand-950/40 dark:text-brand-300">
              <FileInput className="w-3.5 h-3.5" />{row.status === 'CONVERTED' ? 'Create application' : 'Convert to application'}
            </button>
          </div>
        );
      },
    },
  ];

  const filtered = enquiries.filter((en) =>
    en.studentName?.toLowerCase().includes(search.toLowerCase()) || en.phone?.includes(search)
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Admission Enquiries</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Track walk-in, phone and website enquiries through to admission conversion</p>
      </div>

      <SearchFilterBar
        searchQuery={search}
        onSearchChange={setSearch}
        placeholder="Search by student name or phone..."
        addLabel="Log Enquiry"
        onAddClick={() => setModalOpen(true)}
        onRefreshClick={fetchAll}
      />

      {!loading && filtered.length === 0 ? (
        <EmptyState title="No Enquiries Logged" description="Log a walk-in, phone or website admission enquiry to start tracking leads." actionLabel="Log Enquiry" onAction={() => setModalOpen(true)} />
      ) : (
        <DataTable columns={columns} data={filtered} loading={loading} />
      )}

      <ConvertModal
        enquiry={converting}
        onClose={() => setConverting(null)}
        onConverted={() => { setConverting(null); fetchAll(); }}
      />

      <FormModal
        isOpen={modalOpen}
        title="Log Admission Enquiry"
        icon={UserPlus}
        submitLabel="Log Enquiry"
        isSubmitting={submitting}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        values={form}
        onChange={(name, value) => setForm((prev) => ({ ...prev, [name]: value }))}
        fields={[
          { name: 'studentName', label: 'Student Name', required: true },
          { name: 'parentName', label: 'Parent Name' },
          { name: 'phone', label: 'Phone', required: true },
          { name: 'email', label: 'Email' },
          { name: 'classAppliedFor', label: `${academic.label('course')} Applied For` },
          { name: 'source', label: 'Source', type: 'select', options: SOURCES.map((s) => ({ value: s, label: s.replace('_', ' ') })) },
          { name: 'followUpDate', label: 'Follow-up Date', type: 'date' },
          { name: 'notes', label: 'Notes', type: 'textarea', span: 'full' },
        ]}
      />
    </div>
  );
};

export default EnquiryManagementPage;
