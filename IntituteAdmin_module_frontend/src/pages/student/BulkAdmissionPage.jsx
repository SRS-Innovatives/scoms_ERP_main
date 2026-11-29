import React, { useState, useEffect, useCallback } from 'react';
import FileUpload from '../../components/common/FileUpload';
import FormSection from '../../components/common/FormSection';
import { useNotification } from '../../context/NotificationContext';
import { UploadCloud, Download, CheckCircle, FileSpreadsheet, AlertTriangle, XCircle, Layers, Undo2, History } from 'lucide-react';
import departmentService from '../../services/departmentService';
import courseService from '../../services/courseService';
import semesterService from '../../services/semesterService';
import sectionService from '../../services/sectionService';
import studentService from '../../services/studentService';
import { useAcademic } from '../../context/InstitutionContext';
import UndoImportModal from './UndoImportModal';
import { StudentLimitBanner } from '../../components/plan/PlanWidgets';

export const BulkAdmissionPage = () => {
  const academic = useAcademic();
  const { notifySuccess, notifyError } = useNotification();
  const [selectedFile, setSelectedFile] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [result, setResult] = useState(null);

  // Recent imports and "Undo this import"
  const [imports, setImports] = useState([]);
  const [undoWindow, setUndoWindow] = useState(7);
  const [undoTarget, setUndoTarget] = useState(null); // import id whose undo dialog is open
  const [undone, setUndone] = useState({}); // importId → summary of what the undo removed

  const loadImports = useCallback(() => {
    studentService.getBulkImports()
      .then((res) => { setImports(res.data?.imports || []); setUndoWindow(res.data?.windowDays || 7); })
      .catch(() => {}); // the list is a convenience — the upload works without it
  }, []);
  useEffect(() => { loadImports(); }, [loadImports]);

  const [classAssignment, setClassAssignment] = useState({ departmentId: '', courseId: '', semesterId: '', sectionId: '' });
  const [departments, setDepartments] = useState([]);
  const [courses, setCourses] = useState([]);
  const [semesters, setSemesters] = useState([]);
  const [sections, setSections] = useState([]);

  useEffect(() => {
    departmentService.getAll().then((res) => setDepartments(res.data || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (classAssignment.departmentId) {
      courseService.getAll(classAssignment.departmentId).then((res) => setCourses(res.data || [])).catch(() => {});
    } else {
      setCourses([]);
    }
  }, [classAssignment.departmentId]);

  useEffect(() => {
    if (classAssignment.courseId) {
      semesterService.getAll(classAssignment.courseId).then((res) => setSemesters(res.data || [])).catch(() => {});
    } else {
      setSemesters([]);
    }
  }, [classAssignment.courseId]);

  useEffect(() => {
    if (classAssignment.semesterId) {
      sectionService.getAll(classAssignment.semesterId).then((res) => setSections(res.data || [])).catch(() => {});
    } else {
      setSections([]);
    }
  }, [classAssignment.semesterId]);

  const handleDownloadTemplate = async () => {
    setIsDownloading(true);
    try {
      const res = await studentService.downloadBulkTemplate();
      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'SCOMS_Bulk_Student_Admission_Template.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      notifyError(`Failed to download template: ${error.message}`);
    } finally {
      setIsDownloading(false);
    }
  };

  const handleUpload = async () => {
    if (!selectedFile) return;
    if (!classAssignment.courseId || !classAssignment.sectionId) {
      notifyError(`Select ${academic.label('department')}, ${academic.label('course')}, ${academic.label('semester')} and ${academic.label('section')} — every uploaded student is assigned to it.`);
      return;
    }
    setIsProcessing(true);
    setResult(null);
    try {
      const res = await studentService.bulkUpload(selectedFile, classAssignment);
      setResult(res.data);
      loadImports();
      notifySuccess(
        `Bulk admission processed: ${res.data.successCount}/${res.data.total} students admitted successfully!`,
        'Import Complete'
      );
    } catch (error) {
      notifyError(`Bulk import failed: ${error.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUndone = (summary) => {
    setUndone((prev) => ({ ...prev, [summary.importId]: summary }));
    setUndoTarget(null);
    loadImports();
    notifySuccess(
      `${summary.removed} student(s) removed${summary.kept.length ? ` — ${summary.kept.length} kept because they already have records` : ''}. You can upload a corrected file now.`,
      'Import Undone'
    );
  };
  const fmt = (d) => new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <StudentLimitBanner />
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Bulk Admission Upload (Excel / CSV)</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Import student batches in bulk — every row is admitted directly into the class you select below.</p>
      </div>

      <FormSection title="Download Excel Template" subtitle="Required column schema for batch import" icon={FileSpreadsheet}>
        <div className="flex items-center justify-between p-4 bg-brand-50 dark:bg-brand-950/50 rounded-xl border border-brand-100 dark:border-brand-900 text-xs">
          <div>
            <p className="font-bold text-brand-900 dark:text-brand-200">SCOMS_Bulk_Student_Admission_Template.xlsx</p>
            <p className="text-slate-500 dark:text-slate-400 text-[11px]">First Name, Last Name, Gender, DOB, Blood Group, Email, Phone, Roll Number, Father/Mother Name, Parent Phone/Email, Address, City, State, Pincode</p>
          </div>
          <button
            onClick={handleDownloadTemplate}
            disabled={isDownloading}
            className="flex items-center gap-1.5 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-semibold shadow-xs transition-colors disabled:opacity-50 shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>{isDownloading ? 'Preparing...' : 'Download Sample Excel'}</span>
          </button>
        </div>
      </FormSection>

      <FormSection title={`1. Select Target ${academic.label('course')} / ${academic.label('section')}`} subtitle={`Every student in the uploaded file will be assigned to this ${academic.label('department')} / ${academic.label('course')} / ${academic.label('semester')} / ${academic.label('section')}`} icon={Layers}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">{academic.label('department')} *</label>
            <select
              required
              value={classAssignment.departmentId}
              onChange={(e) => setClassAssignment({ departmentId: e.target.value, courseId: '', semesterId: '', sectionId: '' })}
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium"
            >
              <option value="">Select {academic.label('department')}</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">{academic.label('course')} *</label>
            <select
              required
              disabled={!classAssignment.departmentId}
              value={classAssignment.courseId}
              onChange={(e) => setClassAssignment({ ...classAssignment, courseId: e.target.value, semesterId: '', sectionId: '' })}
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium disabled:opacity-50"
            >
              <option value="">Select {academic.label('course')}</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">{academic.label('semester')} *</label>
            <select
              required
              disabled={!classAssignment.courseId}
              value={classAssignment.semesterId}
              onChange={(e) => setClassAssignment({ ...classAssignment, semesterId: e.target.value, sectionId: '' })}
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium disabled:opacity-50"
            >
              <option value="">Select {academic.label('semester')}</option>
              {semesters.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">{academic.label('section')} *</label>
            <select
              required
              disabled={!classAssignment.semesterId}
              value={classAssignment.sectionId}
              onChange={(e) => setClassAssignment({ ...classAssignment, sectionId: e.target.value })}
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium disabled:opacity-50"
            >
              <option value="">Select {academic.label('section')}</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
        </div>
      </FormSection>

      <FormSection title="2. Upload Prepared Batch File" subtitle="Select your completed CSV or XLSX spreadsheet" icon={UploadCloud}>
        <div className="space-y-4">
          <FileUpload label="Select Excel File (.xlsx, .csv)" accept=".xlsx,.xls,.csv" onFileSelect={setSelectedFile} />
          {selectedFile && (
            <div className="flex justify-end pt-2">
              <button
                onClick={handleUpload}
                disabled={isProcessing}
                className="flex items-center gap-2 px-6 py-2.5 bg-success-600 hover:bg-success-700 text-white font-bold text-xs rounded-xl shadow-md transition-all disabled:opacity-50"
              >
                <CheckCircle className="w-4 h-4" />
                <span>{isProcessing ? 'Validating & Importing...' : 'Import Students Batch'}</span>
              </button>
            </div>
          )}
        </div>
      </FormSection>

      {result && (
        <FormSection title="Import Results" subtitle={`${result.successCount} of ${result.total} rows admitted successfully`} icon={CheckCircle}>
          <div className="space-y-4 text-xs">
            {result.importId && result.successCount > 0 && (
              undone[result.importId] ? (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <Undo2 className="w-4 h-4 text-slate-500" />
                  <span><b>Import undone</b> — {undone[result.importId].removed} student(s) removed{undone[result.importId].kept.length ? `, ${undone[result.importId].kept.length} kept because they already have records` : ''}.</span>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-danger-50/60 dark:bg-danger-950/20 border border-danger-200 dark:border-danger-900 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-danger-800 dark:text-danger-300">Wrong file or wrong class? You can undo this import — students nobody has used yet are removed.</span>
                  <button
                    onClick={() => setUndoTarget(result.importId)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white dark:bg-slate-900 border border-danger-300 dark:border-danger-800 text-danger-700 dark:text-danger-300 hover:bg-danger-50 dark:hover:bg-danger-950/40 rounded-lg font-bold shrink-0"
                  >
                    <Undo2 className="w-4 h-4" /> Undo this import
                  </button>
                </div>
              )
            )}
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-center">
                <p className="text-lg font-bold text-slate-900 dark:text-white">{result.total}</p>
                <p className="text-[10px] text-slate-500">Total Rows</p>
              </div>
              <div className="p-3 rounded-xl bg-success-50 dark:bg-success-950/40 border border-success-200 dark:border-success-800 text-center">
                <p className="text-lg font-bold text-success-700 dark:text-success-300">{result.successCount}</p>
                <p className="text-[10px] text-success-600 dark:text-success-400">Admitted</p>
              </div>
              <div className="p-3 rounded-xl bg-danger-50 dark:bg-danger-950/40 border border-danger-200 dark:border-danger-800 text-center">
                <p className="text-lg font-bold text-danger-700 dark:text-danger-300">{result.failedCount}</p>
                <p className="text-[10px] text-danger-600 dark:text-danger-400">Failed</p>
              </div>
            </div>

            {result.successCount > 0 && (
              <div className="p-3 rounded-xl bg-warning-50 dark:bg-warning-950/40 border border-warning-200 dark:border-warning-800">
                <p className="font-bold text-warning-800 dark:text-warning-300">Login credentials for these {result.successCount} student(s)</p>
                <p className="text-slate-600 dark:text-slate-400 mt-1">
                  Every student (and parent) got their own temporary password by SMS / email and chooses their own at the first login. Where a row shows a password, there was no mobile or email — give it to that student yourself.
                </p>
                <p className="mt-1 font-semibold text-slate-700 dark:text-slate-300">
                  {(result.created || []).filter((c) => c.loginSent).length} of {result.successCount} login(s) sent by SMS / email.
                </p>
                {(result.created || []).some((c) => !c.loginSent && c.temporaryPassword) && (
                  <div className="mt-2 max-h-56 overflow-y-auto rounded-lg border border-warning-200 bg-white dark:border-warning-900 dark:bg-slate-900">
                    <table className="w-full text-left text-[11px]">
                      <thead className="text-slate-500"><tr><th className="p-1.5">Student</th><th className="p-1.5">Login ID</th><th className="p-1.5">Temporary password</th></tr></thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {result.created.filter((c) => !c.loginSent && c.temporaryPassword).map((c) => (
                          <tr key={c.studentId}><td className="p-1.5">{c.name}</td><td className="p-1.5 font-mono">{c.admissionNumber}</td><td className="p-1.5 font-mono font-bold">{c.temporaryPassword}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {result.failures.length > 0 && (
              <div className="space-y-2">
                <p className="font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-warning-500" /> Rows that need correction:
                </p>
                <div className="max-h-64 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
                  {result.failures.map((f) => (
                    <div key={f.rowNumber} className="p-2.5 flex items-start gap-2">
                      <XCircle className="w-3.5 h-3.5 text-danger-500 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-mono font-bold text-slate-700 dark:text-slate-300">Row {f.rowNumber}</span>
                        <span className="text-slate-500"> — {f.name}: </span>
                        <span className="text-danger-600 dark:text-danger-400">{f.reason}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </FormSection>
      )}

      {imports.length > 0 && (
        <FormSection title="Recent Imports" subtitle={`An import can be undone for ${undoWindow} days, while the students it added have no attendance, fees paid, marks or other records`} icon={History}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-[11px] uppercase text-slate-500 border-b border-slate-100 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-3">Imported</th>
                  <th className="py-2 pr-3">File</th>
                  <th className="py-2 pr-3 text-right">Admitted</th>
                  <th className="py-2 pr-3 text-right">Still in system</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {imports.map((i) => (
                  <tr key={i.id}>
                    <td className="py-2.5 pr-3 whitespace-nowrap text-slate-600 dark:text-slate-300">{fmt(i.importedAt)}</td>
                    <td className="py-2.5 pr-3 max-w-[14rem] truncate font-medium text-slate-800 dark:text-slate-200" title={i.file || ''}>{i.file || '—'}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{i.admitted ?? '—'}{i.failed ? <span className="text-danger-500"> (+{i.failed} failed)</span> : null}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{i.remaining ?? '—'}</td>
                    <td className="py-2.5 pr-3">
                      {i.status === 'ACTIVE' && <span className="px-2 py-0.5 rounded-md bg-success-50 dark:bg-success-950/40 text-success-700 dark:text-success-300 font-semibold">Can be undone</span>}
                      {i.status === 'UNDONE' && <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold" title={i.note || ''}>Undone — {i.note}</span>}
                      {(i.status === 'EXPIRED' || i.status === 'NOT_AVAILABLE') && <span className="text-slate-400">{i.note}</span>}
                    </td>
                    <td className="py-2.5 text-right">
                      {i.canUndo && (
                        <button onClick={() => setUndoTarget(i.id)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-danger-200 dark:border-danger-900 text-danger-700 dark:text-danger-300 hover:bg-danger-50 dark:hover:bg-danger-950/40 font-bold">
                          <Undo2 className="w-3.5 h-3.5" /> Undo
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </FormSection>
      )}

      {undoTarget && <UndoImportModal importId={undoTarget} onClose={() => setUndoTarget(null)} onDone={handleUndone} />}
    </div>
  );
};

export default BulkAdmissionPage;
