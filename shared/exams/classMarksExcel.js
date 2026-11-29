/**
 * Whole-class marks upload (Institute Admin → Examination → Class Marks Upload).
 *
 * One Excel sheet for ONE exam + ONE class (optionally one section): a row per student and a
 * column per subject of that exam. The per-subject Marks Entry upload (marksExcel.js) does
 * one subject at a time; this is for the office / class teacher who has the whole class's
 * marks in one sheet.
 *
 *   loadClassContext()  the exam's subjects for the class (+ who takes each, lock state) and
 *                       the students with their saved marks
 *   buildClassTemplate() .xlsx — saved marks pre-filled ("AB" = absent), "—" where a
 *                       student doesn't take an elective, locked subjects marked
 *   parseClassSheet()   reads it back into a preview. NOTHING is saved.
 *   saveClassMarks()    saves the confirmed entries. Every rule of the per-subject save is
 *                       checked again here (the browser is not trusted): the subject belongs
 *                       to this exam + class and isn't published / locked for review, the
 *                       student takes it, 0 ≤ marks ≤ max. Grades are recomputed; existing
 *                       REMARKS ARE LEFT AS THEY ARE (this sheet has no remarks).
 */
const ExcelJS = require('exceljs');
const { Readable } = require('stream');
const { ValidationError, NotFoundError, BusinessRuleError } = require('../errors/customErrors');
const { electiveStudentFilter } = require('../academic/electives');
const { getGradeScale, resolveGrade } = require('../utils/grading');
const { assertMarksEditable } = require('./resultLifecycle');
const { plain } = require('./marksExcel');

const MAP_SHEET = '_scoms';
const FIRST_SUBJECT_COL = 5; // A Roll, B Admission, C Name, D Section, E… subjects
const NOT_TAKEN = '—';
const ABSENT = /^(ab|a|abs|absent)$/i;
const SKIP = /^(—|-|–|n\/?a|na|nt|not taken)$/i;

const fullName = (s) => `${s.firstName || ''} ${s.lastName || ''}`.trim();
const text = (v) => { const p = plain(v); return p === null || p === undefined ? '' : String(p).trim(); };
const key = (v) => text(v).toLowerCase().replace(/\s+/g, '');
const round2 = (n) => Math.round(n * 100) / 100;
const colLetter = (n) => { let s = ''; let x = n; while (x > 0) { const m = (x - 1) % 26; s = String.fromCharCode(65 + m) + s; x = Math.floor((x - 1) / 26); } return s; };

/**
 * @returns { exam, course, sections, section, subjects: [{ scheduleId, subjectId, name, code, maxMarks,
 *            locked, lockReason, takers:Set<studentId> }], students, marks: Map<`${scheduleId}:${studentId}`, mark> }
 */
const loadClassContext = async (db, { institutionId, examId, courseId, sectionId }) => {
  if (!examId || !courseId) throw new ValidationError('Choose the exam and the class');
  const exam = await db.exam.findFirst({ where: { id: examId, institutionId }, select: { id: true, name: true } });
  if (!exam) throw new NotFoundError('Exam not found');
  const course = await db.course.findFirst({
    where: { id: courseId, institutionId },
    select: { id: true, name: true, semesters: { select: { sections: { select: { id: true, name: true }, orderBy: { name: 'asc' } } } } },
  });
  if (!course) throw new NotFoundError('Class not found');
  const sections = course.semesters.flatMap((s) => s.sections);
  const section = sectionId ? sections.find((s) => s.id === sectionId) : null;
  if (sectionId && !section) throw new NotFoundError('Section not found in this class');

  const schedules = await db.examSchedule.findMany({
    where: { examId, courseId },
    include: { subject: { select: { id: true, name: true, code: true } } },
    orderBy: [{ examDate: 'asc' }, { startTime: 'asc' }],
  });
  if (!schedules.length) throw new ValidationError('This exam has no subjects scheduled for this class yet (Exam Schedule)');

  const base = { courseId, status: 'ACTIVE', ...(sectionId && { sectionId }) };
  const students = await db.student.findMany({
    where: base,
    select: { id: true, firstName: true, lastName: true, rollNumber: true, admissionNumber: true, section: { select: { name: true } } },
  });
  students.sort((a, b) => String(a.section?.name || '').localeCompare(String(b.section?.name || ''))
    || String(a.rollNumber || '').localeCompare(String(b.rollNumber || ''), undefined, { numeric: true })
    || fullName(a).localeCompare(fullName(b)));
  const ids = students.map((s) => s.id);

  const subjects = [];
  for (const sc of schedules) {
    const filter = await electiveStudentFilter(db, sc.subjectId, courseId);
    const takers = Object.keys(filter).length
      ? new Set((await db.student.findMany({ where: { ...base, ...filter }, select: { id: true } })).map((s) => s.id))
      : new Set(ids);
    let lockReason = null;
    try { await assertMarksEditable(sc, institutionId); } catch (e) { lockReason = sc.isPublished ? 'published' : `${String(sc.markStatus).toLowerCase()} — locked for review`; }
    subjects.push({ scheduleId: sc.id, subjectId: sc.subjectId, name: sc.subject.name, code: sc.subject.code, maxMarks: Number(sc.maxMarks), locked: !!lockReason, lockReason, takers });
  }
  const saved = await db.studentMark.findMany({
    where: { examScheduleId: { in: subjects.map((s) => s.scheduleId) }, studentId: { in: ids } },
    select: { examScheduleId: true, studentId: true, marksObtained: true, isAbsent: true },
  });
  const marks = new Map(saved.map((m) => [`${m.examScheduleId}:${m.studentId}`, m]));
  return { exam, course, sections, section, subjects, students, marks };
};

const buildClassTemplate = async (ctx) => {
  const { exam, course, section, subjects, students, marks } = ctx;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SCOMS';
  const ws = wb.addWorksheet('Marks', { views: [{ state: 'frozen', xSplit: 3, ySplit: 1 }] });
  ws.columns = [
    { header: 'Roll No', width: 10 },
    { header: 'Admission No', width: 16 },
    { header: 'Student Name', width: 26 },
    { header: 'Section', width: 10 },
    ...subjects.map((s) => ({ header: `${s.name} (/${s.maxMarks})${s.locked ? ' (locked)' : ''}`, width: Math.max(14, s.name.length + 8) })),
  ];
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
  head.alignment = { vertical: 'middle', wrapText: true };
  head.height = 32;
  const grey = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  const shade = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };

  students.forEach((st, i) => {
    const r = i + 2;
    const row = ws.getRow(r);
    row.getCell(1).value = st.rollNumber || '';
    row.getCell(2).value = st.admissionNumber || '';
    row.getCell(3).value = fullName(st);
    row.getCell(4).value = st.section?.name || '';
    [1, 2, 3, 4].forEach((c) => { row.getCell(c).fill = shade; });
    subjects.forEach((sub, j) => {
      const cell = row.getCell(FIRST_SUBJECT_COL + j);
      if (!sub.takers.has(st.id)) { cell.value = NOT_TAKEN; cell.fill = grey; cell.alignment = { horizontal: 'center' }; return; }
      const m = marks.get(`${sub.scheduleId}:${st.id}`);
      cell.value = m ? (m.isAbsent ? 'AB' : m.marksObtained) : null;
      if (sub.locked) { cell.fill = grey; return; }
      const ref = `${colLetter(FIRST_SUBJECT_COL + j)}${r}`;
      cell.dataValidation = {
        type: 'custom', allowBlank: true,
        formulae: [`OR(AND(ISNUMBER(${ref}),${ref}>=0,${ref}<=${sub.maxMarks}),UPPER(${ref})="AB")`],
        showErrorMessage: true, errorTitle: sub.name, error: `Enter 0 to ${sub.maxMarks}, or AB for absent`,
      };
    });
  });

  // which column is which subject — read back on upload (renaming a header can't break it)
  const map = wb.addWorksheet(MAP_SHEET, { state: 'veryHidden' });
  map.addRow(['examId', exam.id]);
  map.addRow(['courseId', course.id]);
  subjects.forEach((s, j) => map.addRow(['col', FIRST_SUBJECT_COL + j, s.scheduleId]));

  const info = wb.addWorksheet('How to fill');
  info.columns = [{ width: 110 }];
  [
    `${exam.name} — ${course.name}${section ? ` — ${section.name}` : ''}`,
    '',
    '1. Type each student\'s marks under each subject. The maximum is shown in the header, e.g. "Maths (/100)". Decimals are fine.',
    '2. Absent: type AB.   "—" (grey): the student doesn\'t take that elective — leave it.',
    '3. A blank cell is ignored (whatever is saved stays). Columns marked "(locked)" are published or under review — they can\'t be changed here.',
    '4. Don\'t change Roll No / Admission No or the subject headers. Rows may be in any order.',
    '5. Upload the file on Examination → Class Marks Upload. You\'ll see a preview of every change first; nothing is saved until you confirm.',
    '',
    'Grades are calculated by the system. Remarks already entered on Marks Entry are kept.',
  ].forEach((line, i) => { const c = info.getCell(`A${i + 1}`); c.value = line; if (i === 0) c.font = { bold: true, size: 13 }; });

  return wb.xlsx.writeBuffer();
};

const subjectKey = (v) => String(v || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '');

/** Map sheet columns → subjects: from the template's hidden map, else by header text. */
const mapColumns = (wb, ws, ctx) => {
  const bySchedule = new Map(ctx.subjects.map((s) => [s.scheduleId, s]));
  const meta = wb.getWorksheet(MAP_SHEET);
  const cols = new Map();
  if (meta) {
    const examId = text(meta.getCell('B1').value);
    const courseId = text(meta.getCell('B2').value);
    if (examId && examId !== ctx.exam.id) throw new ValidationError('This template is for a different exam — download the template for this exam and use that');
    if (courseId && courseId !== ctx.course.id) throw new ValidationError('This template is for a different class — download the template for this class and use that');
    meta.eachRow((row) => {
      if (text(row.getCell(1).value) !== 'col') return;
      const s = bySchedule.get(text(row.getCell(3).value));
      if (s) cols.set(Number(text(row.getCell(2).value)), s);
    });
  }
  // header row: Roll / Admission columns + (no map) subjects by name or code
  let rollCol = 0; let admCol = 0;
  const byName = new Map();
  ctx.subjects.forEach((s) => { byName.set(subjectKey(s.name), s); if (s.code) byName.set(subjectKey(s.code), s); });
  ws.getRow(1).eachCell({ includeEmpty: false }, (cell, c) => {
    const h = subjectKey(text(cell.value));
    if (!rollCol && h.startsWith('roll')) { rollCol = c; return; }
    if (!admCol && (h.startsWith('admission') || h.startsWith('admno'))) { admCol = c; return; }
    if (!meta && byName.has(h) && ![...cols.values()].includes(byName.get(h))) cols.set(c, byName.get(h));
  });
  if (!rollCol && !admCol) throw new ValidationError('The sheet needs a "Roll No" or "Admission No" column in the first row — download the template to get the right layout');
  if (!cols.size) throw new ValidationError(`No subject columns recognised. The headers must be this exam's subjects for ${ctx.course.name} (${ctx.subjects.map((s) => s.name).join(', ')}) — download the template to get the right layout`);
  return { cols, rollCol, admCol };
};

/**
 * @returns preview: { subjects:[{ scheduleId, name, maxMarks, locked, lockReason, filled, absent, changed }],
 *   rows:[{ studentId, name, rollNumber, admissionNumber, section, cells:{ [scheduleId]: { marks, isAbsent, before, changed } } }],
 *   entries:[{ scheduleId, studentId, marksObtained, isAbsent }]  (changed cells only),
 *   errors:[{ rowNumber, who, subject, reason }], unchanged, students }
 */
const parseClassSheet = async ({ buffer, originalName, ctx }) => {
  const wb = new ExcelJS.Workbook();
  try {
    if (/\.csv$/i.test(originalName || '')) await wb.csv.read(Readable.from(buffer));
    else await wb.xlsx.load(buffer);
  } catch (e) {
    throw new ValidationError(/\.xls$/i.test(originalName || '') ? 'Old .xls files can\'t be read — "Save As" .xlsx in Excel and upload again' : 'This file could not be read as Excel (.xlsx) or CSV');
  }
  const ws = wb.getWorksheet('Marks') || wb.worksheets.find((w) => w.name !== MAP_SHEET && w.rowCount > 0);
  if (!ws) throw new ValidationError('The uploaded file has no sheet');
  const { cols, rollCol, admCol } = mapColumns(wb, ws, ctx);

  const byAdm = new Map(ctx.students.filter((s) => s.admissionNumber).map((s) => [key(s.admissionNumber), s]));
  const byRoll = new Map();
  ctx.students.forEach((s) => { if (s.rollNumber) { const k = key(s.rollNumber); byRoll.set(k, [...(byRoll.get(k) || []), s]); } });

  const errors = [];
  const rows = [];
  const entries = [];
  const seen = new Map();
  const stats = new Map(ctx.subjects.map((s) => [s.scheduleId, { filled: 0, absent: 0, changed: 0 }]));
  let unchanged = 0;

  for (let r = 2; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const adm = admCol ? text(row.getCell(admCol).value) : '';
    const roll = rollCol ? text(row.getCell(rollCol).value) : '';
    const anyMark = [...cols.keys()].some((c) => text(row.getCell(c).value));
    if (!adm && !roll && !anyMark) continue;
    const who = adm || roll || '(blank)';

    let st = adm ? byAdm.get(key(adm)) : null;
    if (!st && roll) {
      const hits = byRoll.get(key(roll)) || [];
      if (hits.length > 1) { errors.push({ rowNumber: r, who, subject: null, reason: `Roll No ${roll} belongs to ${hits.length} students (${hits.map((h) => h.section?.name || h.admissionNumber).join(', ')}) — add the Admission No` }); continue; }
      [st] = hits;
    }
    if (!st) { errors.push({ rowNumber: r, who, subject: null, reason: `No active student with ${adm ? `Admission No ${adm}` : `Roll No ${roll}`} in ${ctx.course.name}${ctx.section ? ` ${ctx.section.name}` : ''}` }); continue; }
    if (seen.has(st.id)) { errors.push({ rowNumber: r, who, subject: null, reason: `${fullName(st)} is also on row ${seen.get(st.id)} — keep one row per student` }); continue; }
    seen.set(st.id, r);

    const out = { studentId: st.id, name: fullName(st), rollNumber: st.rollNumber, admissionNumber: st.admissionNumber, section: st.section?.name || null, cells: {} };
    for (const [c, sub] of cols) {
      const raw = plain(row.getCell(c).value);
      const t = text(raw);
      if (!t || SKIP.test(t)) continue;
      const fail = (reason) => errors.push({ rowNumber: r, who: `${fullName(st)} (${who})`, subject: sub.name, reason });
      if (!sub.takers.has(st.id)) { fail(`doesn't take ${sub.name} (elective not allotted) — leave it as —`); continue; }
      const isAbsent = ABSENT.test(t);
      let value = 0;
      if (!isAbsent) {
        value = typeof raw === 'number' ? raw : Number(t.replace(/,/g, ''));
        if (!Number.isFinite(value)) { fail(`"${t}" is not a number (use AB for absent)`); continue; }
        if (value < 0 || value > sub.maxMarks) { fail(`${value} must be between 0 and ${sub.maxMarks}`); continue; }
        value = round2(value);
      }
      const before = ctx.marks.get(`${sub.scheduleId}:${st.id}`) || null;
      const changed = !before || before.isAbsent !== isAbsent || (!isAbsent && Number(before.marksObtained) !== value);
      if (changed && sub.locked) { fail(`${sub.name} is ${sub.lockReason} — it can't be changed here`); continue; }
      const s = stats.get(sub.scheduleId);
      s.filled += 1; if (isAbsent) s.absent += 1;
      out.cells[sub.scheduleId] = { marks: isAbsent ? null : value, isAbsent, before: before ? (before.isAbsent ? 'AB' : Number(before.marksObtained)) : null, changed };
      if (changed) { s.changed += 1; entries.push({ scheduleId: sub.scheduleId, studentId: st.id, marksObtained: value, isAbsent }); } else unchanged += 1;
    }
    rows.push(out);
  }

  const subjects = ctx.subjects.map((s) => ({ scheduleId: s.scheduleId, name: s.name, maxMarks: s.maxMarks, locked: s.locked, lockReason: s.lockReason, inSheet: [...cols.values()].includes(s), ...stats.get(s.scheduleId) }));
  return { subjects, rows, entries, errors, unchanged, students: ctx.students.length };
};

/** Saves confirmed entries — re-validated against the database, not the browser. */
const saveClassMarks = async (db, { institutionId, userId, ctx, entries }) => {
  if (!Array.isArray(entries) || !entries.length) throw new ValidationError('Nothing to save');
  if (entries.length > 20000) throw new ValidationError('Too many marks in one save');
  const bySchedule = new Map(ctx.subjects.map((s) => [s.scheduleId, s]));
  const students = new Set(ctx.students.map((s) => s.id));
  const scale = await getGradeScale(institutionId);
  const problems = [];
  const ops = [];
  const seen = new Set();
  entries.forEach((e, i) => {
    const sub = bySchedule.get(e?.scheduleId);
    const where = `entry ${i + 1}`;
    if (!sub) { problems.push(`${where}: subject is not part of this exam for ${ctx.course.name}`); return; }
    if (sub.locked) { problems.push(`${sub.name} is ${sub.lockReason}`); return; }
    if (!students.has(e.studentId) || !sub.takers.has(e.studentId)) { problems.push(`${where}: student doesn't take ${sub.name} in this class`); return; }
    const k = `${e.scheduleId}:${e.studentId}`;
    if (seen.has(k)) { problems.push(`${where}: the same mark twice`); return; }
    seen.add(k);
    const isAbsent = !!e.isAbsent;
    const marksObtained = isAbsent ? 0 : Number(e.marksObtained);
    if (!isAbsent && (!Number.isFinite(marksObtained) || marksObtained < 0 || marksObtained > sub.maxMarks)) { problems.push(`${where}: ${sub.name} marks must be between 0 and ${sub.maxMarks}`); return; }
    const grade = isAbsent ? 'AB' : resolveGrade(scale, marksObtained, sub.maxMarks);
    ops.push(db.studentMark.upsert({
      where: { examScheduleId_studentId: { examScheduleId: e.scheduleId, studentId: e.studentId } },
      create: { examScheduleId: e.scheduleId, studentId: e.studentId, marksObtained, grade, isAbsent },
      update: { marksObtained, grade, isAbsent }, // remarks untouched
    }));
  });
  if (problems.length) {
    const err = new BusinessRuleError(`Nothing was saved — ${problems.length} problem(s): ${[...new Set(problems)].slice(0, 5).join('; ')}${problems.length > 5 ? '…' : ''}. Upload the sheet again to refresh the preview.`);
    err.details = { problems };
    throw err;
  }
  await db.$transaction(ops);
  const perSubject = {};
  entries.forEach((e) => { const n = bySchedule.get(e.scheduleId).name; perSubject[n] = (perSubject[n] || 0) + 1; });
  await db.auditLog.create({
    data: {
      institutionId, userId, action: 'CLASS_MARKS_UPLOAD', module: 'EXAM', entity: 'Exam', entityId: ctx.exam.id,
      newValues: { exam: ctx.exam.name, class: ctx.course.name, section: ctx.section?.name || null, saved: ops.length, perSubject },
    },
  }).catch(() => {});
  return { saved: ops.length, perSubject };
};

module.exports = { loadClassContext, buildClassTemplate, parseClassSheet, saveClassMarks };
