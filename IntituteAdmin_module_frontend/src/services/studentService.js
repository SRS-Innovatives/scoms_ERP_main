// Student Service — /api/v1/admin/students
import apiCall from './api';

const getAll = (params = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiCall(`/students${query ? '?' + query : ''}`);
};

/**
 * EVERY matching student, page by page (the API returns at most 1000 per call; without
 * page/limit it returns just 10). For screens that truly need the whole set — reports,
 * promoting a whole section. To pick ONE student use <StudentPicker> instead.
 * Resolves to { data: [...all], meta: { total } } like getAll.
 */
const PAGE = 1000;
const getEverything = async (params = {}) => {
  const first = await getAll({ ...params, page: 1, limit: PAGE });
  const rows = [...(first.data || [])];
  const total = first.meta?.total ?? rows.length;
  const pages = Math.ceil(total / PAGE);
  for (let page = 2; page <= pages; page += 1) {
    const next = await getAll({ ...params, page, limit: PAGE });
    rows.push(...(next.data || []));
  }
  return { data: rows, meta: { total } };
};

const getById = (id) => apiCall(`/students/${id}`);

const create = (payload) => apiCall('/students/admission', { method: 'POST', body: payload });

// extra: { duesAction: 'CONFIRM' | 'SKIP' | 'OVERRIDE', overrideReason } — the answer to a 409 PROMOTION_DUES
const promote = (studentIds, targetSectionId, extra = {}) => apiCall('/students/promote', { method: 'POST', body: { studentIds, targetSectionId, ...extra } });

// Recent bulk imports + "Undo this import" — the preview changes nothing; the undo removes only the
// students of that import who still have no records (attendance, payments, marks …)
const getBulkImports = () => apiCall('/students/bulk-admission/imports');
const previewImportUndo = (importId) => apiCall(`/students/bulk-admission/imports/${importId}/undo-preview`);
const undoImport = (importId) => apiCall(`/students/bulk-admission/imports/${importId}/undo`, { method: 'POST' });

const downloadBulkTemplate = () => apiCall('/students/bulk-admission/template', { responseType: 'blob' });

const bulkUpload = (file, classAssignment) => {
  const formData = new FormData();
  formData.append('file', file);
  Object.entries(classAssignment).forEach(([key, value]) => {
    if (value) formData.append(key, value);
  });
  return apiCall('/students/bulk-admission', { method: 'POST', body: formData });
};

export const studentService = { getAll, getEverything, getById, create, promote, downloadBulkTemplate, bulkUpload, getBulkImports, previewImportUndo, undoImport };
export default studentService;
