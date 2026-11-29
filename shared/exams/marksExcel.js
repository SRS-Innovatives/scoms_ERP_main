/**
 * Marks Entry ⇄ Excel, for ONE exam schedule (one subject of one class).
 * Used by the Institute Admin and Staff backends — each passes the students it may mark
 * (whole class / the teacher's own sections), so the scoping stays where it was.
 *
 *   buildMarksTemplate()  .xlsx pre-filled with the roster (+ marks already saved), so the
 *                         teacher only types marks — columns: Roll No, Admission No, Name,
 *                         Marks, Absent, Remarks. Marks cells only accept 0..maxMarks.
 *   parseMarksSheet()     reads an uploaded .xlsx / .csv back. Nothing is saved here — the
 *                         rows go into the Marks Entry grid for review, then the usual Save.
 *
 * Reading rules:
 *   - a student is found by Admission No first (unique), else Roll No. A roll number shared
 *     by two students (different sections) is reported, never guessed.
 *   - Marks "AB" / "A" / "Absent", or Absent = Y/Yes/1, marks the student absent.
 *   - a row with no marks and not absent is skipped (left as it is in the grid), not an error.
 *   - the same student twice in the file is an error (which value is right is unknowable).
 *   - formula cells use their calculated value; rich text / hyperlinks use their text.
 */
const ExcelJS = require('exceljs');
const { Readable } = require('stream');
const { ValidationError } = require('../errors/customErrors');

const MAX_ROWS = 2000;

/** Header → field. Matched on the header with spaces, dots, underscores removed, lower-case. */
const HEADER_FIELDS = [
  ['admission', ['admissionno', 'admissionnumber', 'admno', 'admission', 'admnumber']],
  ['roll', ['rollno', 'rollnumber', 'roll', 'rollnum']],
  ['marks', ['marks', 'marksobtained', 'mark', 'score', 'obtained']],
  ['absent', ['absent', 'isabsent', 'ab']],
  ['remarks', ['remarks', 'remark', 'comments', 'comment', 'note', 'notes']],
];
const squash = (v) => String(v ?? '').toLowerCase().replace(/[\s._\-()/]+/g, '');
const fieldOfHeader = (raw) => {
  const h = squash(raw);
  if (!h) return null;
  for (const [field, names] of HEADER_FIELDS) {
    if (names.includes(h)) return field;
  }
  // "Marks (out of 100)", "Maths Marks", "Roll Number*" …
  if (h.startsWith('marks') || h.endsWith('marks') || h.includes('marksobtained')) return 'marks';
  if (h.startsWith('roll')) return 'roll';
  if (h.startsWith('admission') || h.startsWith('admno')) return 'admission';
  if (h.startsWith('remark')) return 'remarks';
  if (h.startsWith('absent')) return 'absent';
  return null;
};

/** The plain value of an ExcelJS cell value (formula result, rich text, hyperlink, error). */
const plain = (v) => {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return plain(v.result); // formula
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('');
    if ('text' in v) return plain(v.text); // hyperlink
    if ('error' in v) return null; // #DIV/0! etc.
    return null;
  }
  return v;
};
const text = (v) => {
  const p = plain(v);
  if (p === null || p === undefined) return '';
  if (typeof p === 'number') return Number.isInteger(p) ? String(p) : String(p);
  return String(p).trim();
};
const key = (v) => text(v).toLowerCase().replace(/\s+/g, '');

const ABSENT_WORDS = /^(y|yes|true|1|ab|a|absent)$/i;
const MARKS_ABSENT = /^(ab|a|absent|abs)$/i;

const round2 = (n) => Math.round(n * 100) / 100;

const fullName = (s) => `${s.firstName || ''} ${s.lastName || ''}`.trim();

/**
 * @param schedule  { maxMarks, passMarks, subject: { name }, exam: { name }, course?: { name } }
 * @param students  [{ id, firstName, lastName, rollNumber, admissionNumber, section?: { name } }]
 * @param marks     existing StudentMark rows of this schedule (pre-filled)
 * @returns Buffer (.xlsx)
 */
const buildMarksTemplate = async ({ schedule, students, marks = [] }) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SCOMS';
  const ws = wb.addWorksheet('Marks', { views: [{ state: 'frozen', ySplit: 1 }] });
  const max = Number(schedule.maxMarks);
  ws.columns = [
    { header: 'Roll No', key: 'roll', width: 10 },
    { header: 'Admission No', key: 'adm', width: 16 },
    { header: 'Student Name', key: 'name', width: 28 },
    { header: 'Section', key: 'section', width: 10 },
    { header: `Marks (out of ${max})`, key: 'marks', width: 16 },
    { header: 'Absent (Y)', key: 'absent', width: 11 },
    { header: 'Remarks', key: 'remarks', width: 30 },
  ];
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
  head.alignment = { vertical: 'middle' };

  const byStudent = new Map(marks.map((m) => [m.studentId, m]));
  const sorted = [...students].sort((a, b) =>
    String(a.section?.name || '').localeCompare(String(b.section?.name || ''))
    || String(a.rollNumber || '').localeCompare(String(b.rollNumber || ''), undefined, { numeric: true })
    || fullName(a).localeCompare(fullName(b)));
  sorted.forEach((s) => {
    const m = byStudent.get(s.id);
    ws.addRow({
      roll: s.rollNumber || '',
      adm: s.admissionNumber || '',
      name: fullName(s),
      section: s.section?.name || '',
      marks: m && !m.isAbsent ? m.marksObtained : null,
      absent: m?.isAbsent ? 'Y' : '',
      remarks: m?.remarks || '',
    });
  });

  const last = Math.max(2, sorted.length + 1);
  for (let r = 2; r <= last; r += 1) {
    // identity columns are reference only — shaded so nobody edits them by mistake
    ['A', 'B', 'C', 'D'].forEach((c) => { ws.getCell(`${c}${r}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }; });
    ws.getCell(`E${r}`).dataValidation = {
      type: 'decimal', operator: 'between', allowBlank: true, formulae: [0, max],
      showErrorMessage: true, errorTitle: 'Marks', error: `Enter a number from 0 to ${max} (leave blank and put Y under Absent for absentees)`,
    };
    ws.getCell(`F${r}`).dataValidation = {
      type: 'list', allowBlank: true, formulae: ['"Y"'],
      showErrorMessage: true, errorTitle: 'Absent', error: 'Type Y for absent, or leave it blank',
    };
  }

  const info = wb.addWorksheet('How to fill');
  info.columns = [{ width: 100 }];
  [
    `${schedule.exam?.name || 'Exam'} — ${schedule.subject?.name || 'Subject'}${schedule.course?.name ? ` — ${schedule.course.name}` : ''}`,
    `Maximum marks: ${max}${schedule.passMarks != null ? `   •   Pass marks: ${schedule.passMarks}` : ''}`,
    '',
    '1. Type each student\'s marks in the "Marks" column (decimals are fine, e.g. 47.5).',
    '2. For a student who did not write the exam, leave Marks blank and type Y under "Absent" (or type AB in Marks).',
    '3. Remarks are optional.',
    '4. Do not change Roll No / Admission No — they identify the student. Rows can be in any order; you may delete rows you are not filling.',
    '5. Save the file and use "Upload Excel" on the Marks Entry page. The marks appear in the grid first — check them, then click Save.',
    '',
    'Rows left with no marks and no Y are ignored (whatever is already in the grid stays).',
  ].forEach((line, i) => { const c = info.getCell(`A${i + 1}`); c.value = line; if (i === 0) c.font = { bold: true, size: 13 }; });

  return wb.xlsx.writeBuffer();
};

const readSheet = async (buffer, originalName) => {
  const wb = new ExcelJS.Workbook();
  try {
    if (/\.csv$/i.test(originalName || '')) {
      await wb.csv.read(Readable.from(buffer));
    } else {
      await wb.xlsx.load(buffer);
    }
  } catch (e) {
    throw new ValidationError(/\.xls$/i.test(originalName || '')
      ? 'Old .xls files can\'t be read — open it in Excel and "Save As" .xlsx, then upload again'
      : 'This file could not be read as Excel (.xlsx) or CSV');
  }
  // the marks sheet — by name if the template's, else the first one with a usable header
  const ws = wb.getWorksheet('Marks') || wb.worksheets.find((w) => w.rowCount > 0) || wb.worksheets[0];
  if (!ws) throw new ValidationError('The uploaded file has no sheet');
  return ws;
};

/**
 * @param students  students this user may mark for the schedule (same shape as the template's)
 * @returns { matched: [{ studentId, rollNumber, admissionNumber, name, marksObtained, isAbsent, remarks }],
 *            errors: [{ rowNumber, roll, reason }], skipped, totalRows }
 */
const parseMarksSheet = async ({ buffer, originalName, schedule, students }) => {
  const ws = await readSheet(buffer, originalName);
  const max = Number(schedule.maxMarks);

  // header: the first of the top 5 rows that names a marks column
  let headerRow = 0;
  let cols = {};
  for (let r = 1; r <= Math.min(5, ws.rowCount); r += 1) {
    const found = {};
    ws.getRow(r).eachCell({ includeEmpty: false }, (cell, c) => {
      const f = fieldOfHeader(text(cell.value));
      if (f && !(f in found)) found[f] = c;
    });
    if (found.marks && (found.roll || found.admission)) { headerRow = r; cols = found; break; }
  }
  if (!headerRow) {
    throw new ValidationError('Columns not found — the sheet needs a "Marks" column and a "Roll No" or "Admission No" column. Download the Excel template to get the right layout.');
  }
  if (ws.rowCount - headerRow > MAX_ROWS) throw new ValidationError(`At most ${MAX_ROWS} rows per file`);

  const byAdm = new Map();
  const byRoll = new Map(); // roll → [students] (a roll number can repeat across sections)
  students.forEach((s) => {
    if (s.admissionNumber) byAdm.set(key(s.admissionNumber), s);
    if (s.rollNumber) {
      const k = key(s.rollNumber);
      byRoll.set(k, [...(byRoll.get(k) || []), s]);
    }
  });

  const matched = [];
  const errors = [];
  const seen = new Map(); // studentId → first row number
  let skipped = 0;
  let totalRows = 0;

  for (let r = headerRow + 1; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const cell = (f) => (cols[f] ? row.getCell(cols[f]).value : null);
    const adm = text(cell('admission'));
    const roll = text(cell('roll'));
    const marksRaw = plain(cell('marks'));
    const marksText = text(cell('marks'));
    const absentText = text(cell('absent'));
    const remarks = text(cell('remarks')).slice(0, 500);
    if (!adm && !roll && !marksText && !absentText) continue; // blank line
    totalRows += 1;
    const label = adm || roll;

    // who
    let student = adm ? byAdm.get(key(adm)) : null;
    if (!student && roll) {
      const hits = byRoll.get(key(roll)) || [];
      if (hits.length > 1) {
        errors.push({ rowNumber: r, roll: label, reason: `Roll No ${roll} belongs to ${hits.length} students (${hits.map((h) => h.section?.name || h.admissionNumber).join(', ')}) — add the Admission No to this row` });
        continue;
      }
      [student] = hits;
    }
    if (!student) {
      errors.push({ rowNumber: r, roll: label || '(blank)', reason: adm ? `No student with Admission No ${adm} in this class for this subject` : `No student with Roll No ${roll} in this class for this subject` });
      continue;
    }
    if (seen.has(student.id)) {
      errors.push({ rowNumber: r, roll: label, reason: `${fullName(student)} is also on row ${seen.get(student.id)} — keep one row per student` });
      continue;
    }
    seen.set(student.id, r);

    // what
    const isAbsent = ABSENT_WORDS.test(absentText) || MARKS_ABSENT.test(marksText);
    const base = { studentId: student.id, rollNumber: student.rollNumber, admissionNumber: student.admissionNumber, name: fullName(student), remarks: remarks || undefined };
    if (isAbsent) {
      if (marksText && !MARKS_ABSENT.test(marksText) && Number(marksRaw) > 0) {
        errors.push({ rowNumber: r, roll: label, reason: `Marked absent but has marks ${marksText} — keep one of them` });
        continue;
      }
      matched.push({ ...base, marksObtained: 0, isAbsent: true });
      continue;
    }
    if (!marksText) { skipped += 1; continue; } // not filled in yet
    const n = typeof marksRaw === 'number' ? marksRaw : Number(marksText.replace(/,/g, ''));
    if (!Number.isFinite(n)) {
      errors.push({ rowNumber: r, roll: label, reason: `"${marksText}" is not a number (use AB for absent)` });
      continue;
    }
    if (n < 0 || n > max) {
      errors.push({ rowNumber: r, roll: label, reason: `Marks ${n} must be between 0 and ${max}` });
      continue;
    }
    matched.push({ ...base, marksObtained: round2(n), isAbsent: false });
  }

  return { matched, errors, skipped, totalRows };
};

module.exports = { buildMarksTemplate, parseMarksSheet, fieldOfHeader, plain };
