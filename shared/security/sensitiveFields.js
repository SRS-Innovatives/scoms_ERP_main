/**
 * Sensitive personal fields never leave the server in full by default.
 *
 * Every API response (sendSuccess, shared/utils/responseFormatter.js) is masked here:
 *   Aadhaar, bank account, PAN      → only the last 4 characters:  •••• •••• 1234 / ••••••7890
 *   religion, caste, sub-caste,     → hidden: ••••
 *   family income
 * The full value is given only by an explicit "Show" request (revealStudent / revealStaff below), which needs
 * permission and is written to the audit log (SENSITIVE_VIEW) — who saw which field of whom, and when.
 *
 * Saving a form that still holds a masked value never overwrites the real one: maskedWriteGuard drops a
 * masked value from the update (shared/database/client.js runs it before encryption).
 */
const DOT = '•';
const LAST4 = ['aadhaarNumber', 'bankAccountNumber', 'bankAccount', 'panNumber'];
const HIDDEN = ['religion', 'subCaste', 'annualIncome'];
/** `category` is masked only on student records (other models use `category` for fee heads, books …) */
const looksLikeStudent = (o) => 'admissionNumber' in o || 'aadhaarNumber' in o || 'subCaste' in o;

const isMasked = (v) => typeof v === 'string' && v.includes(DOT);

const maskValue = (key, v) => {
  if (v === null || v === undefined || v === '' || isMasked(v)) return v;
  const s = String(v);
  if (LAST4.includes(key)) {
    const tail = s.replace(/\s+/g, '').slice(-4);
    return key === 'aadhaarNumber' ? `${DOT.repeat(4)} ${DOT.repeat(4)} ${tail}` : `${DOT.repeat(6)}${tail}`;
  }
  return DOT.repeat(4);
};

/** Masks every sensitive field in a response body, wherever it is (lists, includes, nested records). */
const maskResponse = (v, depth = 0) => {
  if (depth > 12 || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) { v.forEach((x) => maskResponse(x, depth + 1)); return v; }
  if (Object.getPrototypeOf(v) !== Object.prototype) return v; // Dates, Buffers …
  for (const k of Object.keys(v)) {
    const val = v[k];
    if (LAST4.includes(k) || HIDDEN.includes(k) || (k === 'category' && looksLikeStudent(v))) {
      if (typeof val === 'string' || typeof val === 'number') v[k] = maskValue(k, val);
    } else if (val && typeof val === 'object') {
      maskResponse(val, depth + 1);
    }
  }
  return v;
};

/** model → fields that go out masked (a masked value coming back in a save is ignored) */
const MASKED_ON = {
  Student: ['aadhaarNumber', 'bankAccountNumber', 'religion', 'category', 'subCaste'],
  Parent: ['annualIncome'],
  Staff: ['bankAccountNumber', 'panNumber'],
  FeeRefund: ['bankAccount'],
};

/** Drops masked values from a write's data (top level and nested records) — the stored value stays. */
const stripMasked = (model, data) => {
  if (!data || typeof data !== 'object') return;
  if (Array.isArray(data)) { data.forEach((d) => stripMasked(model, d)); return; }
  for (const f of MASKED_ON[model] || []) {
    const v = data[f];
    if (isMasked(v) || (v && typeof v === 'object' && isMasked(v.set))) delete data[f];
  }
};
const WRITES = new Set(['create', 'update', 'updateMany', 'upsert', 'createMany']);
const maskedWriteGuard = async (params, next) => {
  if (params.model && MASKED_ON[params.model] && WRITES.has(params.action) && params.args) {
    if (params.action === 'upsert') { stripMasked(params.model, params.args.create); stripMasked(params.model, params.args.update); }
    else stripMasked(params.model, params.args.data);
  }
  return next(params);
};

// ------------------------------------------------------------------ "Show" (full value, audited)
const STUDENT_FIELDS = ['aadhaarNumber', 'bankAccountNumber', 'bankIfscCode', 'bankName', 'religion', 'category', 'subCaste', 'medicalConditions', 'allergies'];

const audit = (db, { institutionId, userId, entity, entityId, fields }) => db.auditLog.create({
  data: { institutionId, userId, action: 'SENSITIVE_VIEW', module: 'PRIVACY', entity, entityId, newValues: { fields } },
}).catch(() => {});

/** A student's protected details in full (+ their parents' income). Written to the audit log. */
const revealStudent = async (db, { institutionId, userId, studentId }) => {
  const s = await db.student.findFirst({
    where: { id: studentId, institutionId, deletedAt: null },
    select: { id: true, ...Object.fromEntries(STUDENT_FIELDS.map((f) => [f, true])), parents: { select: { parent: { select: { id: true, fatherName: true, motherName: true, guardianName: true, annualIncome: true } } } } },
  });
  if (!s) { const { NotFoundError } = require('../errors/customErrors'); throw new NotFoundError('Student not found'); }
  const shown = STUDENT_FIELDS.filter((f) => s[f]);
  await audit(db, { institutionId, userId, entity: 'Student', entityId: studentId, fields: [...shown, ...(s.parents.some((p) => p.parent?.annualIncome) ? ['parent.annualIncome'] : [])] });
  return {
    ...Object.fromEntries(STUDENT_FIELDS.map((f) => [f, s[f] ?? null])),
    parents: s.parents.map(({ parent: p }) => ({ id: p.id, name: p.fatherName || p.motherName || p.guardianName || 'Parent', annualIncome: p.annualIncome ?? null })),
  };
};

/** A staff member's own bank / PAN in full (their own record only). Written to the audit log. */
const revealOwnStaff = async (db, { institutionId, userId, staffId }) => {
  const s = await db.staff.findFirst({ where: { id: staffId, institutionId }, select: { bankName: true, bankAccountNumber: true, bankIfscCode: true, bankAccountName: true, panNumber: true } });
  if (!s) { const { NotFoundError } = require('../errors/customErrors'); throw new NotFoundError('Staff profile not found'); }
  await audit(db, { institutionId, userId, entity: 'Staff', entityId: staffId, fields: ['bankAccountNumber', 'panNumber'].filter((f) => s[f]) });
  return s;
};

module.exports = { DOT, isMasked, maskValue, maskResponse, maskedWriteGuard, revealStudent, revealOwnStaff, MASKED_ON, LAST4, HIDDEN };
