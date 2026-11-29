/**
 * A whole class's marksheets for one exam as ONE PDF: a class result summary first, then one A4
 * page per student (the same numbers as the single marksheet — shared/exams/marksheet.js — so the
 * two can never differ). Students with no marks in the exam get no page and are listed on the
 * summary. Built with pdfkit (no browser needed on the server).
 */
const PDFDocument = require('pdfkit');
const prisma = require('../database/client');
const { buildMarksheet } = require('./marksheet');
const { getInstitutionAcademicStructure } = require('../academic/institutionAcademic');

const MAX_STUDENTS = 500;
const M = 40; // page margin
const W = 595.28 - M * 2; // A4 width inside the margins
const INK = '#0f172a';
const MUTED = '#64748b';
const LINE = '#cbd5e1';
const HEAD = '#eef2ff';

/** The students and their marksheets (no PDF yet) — also used by tests. */
const collect = async ({ institutionId, examId, sectionId, publishedOnly = false }) => {
  const [institution, exam, section] = await Promise.all([
    prisma.institution.findUnique({ where: { id: institutionId }, select: { name: true, address: true, city: true, state: true, logo: true, phone: true, email: true } }),
    prisma.exam.findFirst({ where: { id: examId, institutionId }, select: { id: true, name: true, examType: true, assessmentType: true, internalExamIds: true, startDate: true, endDate: true } }),
    prisma.section.findFirst({ where: { id: sectionId, semester: { course: { institutionId } } }, select: { id: true, name: true, semester: { select: { name: true, course: { select: { name: true } } } } } }),
  ]);
  if (!exam) return { error: 'Exam not found' };
  if (!section) return { error: 'Section not found' };
  const students = await prisma.student.findMany({
    where: { institutionId, sectionId, deletedAt: null, status: 'ACTIVE' },
    select: { id: true, firstName: true, lastName: true, rollNumber: true, admissionNumber: true },
    orderBy: [{ rollNumber: 'asc' }, { firstName: 'asc' }],
    take: MAX_STUDENTS + 1,
  });
  if (students.length > MAX_STUDENTS) return { error: `A class of more than ${MAX_STUDENTS} students — split it by section` };

  const sheets = [];
  const noMarks = [];
  for (const s of students) {
    const sheet = await buildMarksheet({ institutionId, studentId: s.id, examId, publishedOnly });
    if (!sheet || !sheet.subjects.length) noMarks.push(s);
    else sheets.push({ student: s, ...sheet });
  }
  // rank by total percentage across the exam (ties share a rank)
  const pct = (sh) => {
    const rows = sh.subjects.filter((x) => x.result !== 'ABSENT' && x.maxMarks > 0);
    const got = rows.reduce((t, x) => t + (x.finalPercent ?? (x.marksObtained / x.maxMarks) * 100), 0);
    return rows.length ? Math.round((got / rows.length) * 100) / 100 : 0;
  };
  sheets.forEach((sh) => { sh.percent = pct(sh); sh.passed = sh.subjects.every((x) => x.result === 'PASS'); });
  const ordered = [...sheets].sort((a, b) => b.percent - a.percent);
  ordered.forEach((sh, i) => { sh.rank = i > 0 && sh.percent === ordered[i - 1].percent ? ordered[i - 1].rank : i + 1; });

  const { labels } = await getInstitutionAcademicStructure(institutionId).catch(() => ({ labels: {} }));
  const combined = sheets.some((sh) => sh.subjects.some((x) => x.finalPercent !== undefined && x.finalPercent !== null));
  const passed = sheets.filter((sh) => sh.passed).length;
  return {
    institution, exam, section, sheets, noMarks, combined,
    labels: { course: labels?.course || 'Class', semester: labels?.semester || 'Term', section: labels?.section || 'Section' },
    summary: {
      students: students.length, withMarks: sheets.length, passed, failed: sheets.length - passed,
      passPercent: sheets.length ? Math.round((passed / sheets.length) * 1000) / 10 : 0,
      classAverage: sheets.length ? Math.round((sheets.reduce((t, sh) => t + sh.percent, 0) / sheets.length) * 100) / 100 : 0,
      toppers: ordered.slice(0, 3).map((sh) => ({ name: `${sh.student.firstName} ${sh.student.lastName}`.trim(), percent: sh.percent, rank: sh.rank })),
    },
  };
};

// ------------------------------------------------------------------ drawing helpers
const logoBuffer = (logo) => {
  const m = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(logo || '');
  return m ? Buffer.from(m[2], 'base64') : null;
};

const header = (doc, data, title) => {
  const { institution } = data;
  const logo = logoBuffer(institution?.logo);
  let x = M;
  if (logo) {
    try { doc.image(logo, M, M, { fit: [46, 46] }); x = M + 56; } catch { /* unreadable image — skip it */ }
  }
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(15).text(institution?.name || '', x, M, { width: W - (x - M) });
  const addr = [institution?.address, institution?.city, institution?.state].filter(Boolean).join(', ');
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(addr, x, doc.y + 1, { width: W - (x - M) });
  const contact = [institution?.phone, institution?.email].filter(Boolean).join('  ·  ');
  if (contact) doc.text(contact, x, doc.y, { width: W - (x - M) });
  const y = Math.max(doc.y, M + 48) + 6;
  doc.moveTo(M, y).lineTo(M + W, y).lineWidth(1.2).strokeColor(INK).stroke();
  doc.font('Helvetica-Bold').fontSize(12).fillColor(INK).text(title, M, y + 8, { width: W, align: 'center' });
  doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(data.exam.name, M, doc.y + 1, { width: W, align: 'center' });
  doc.y += 8;
};

/** A simple bordered table; columns: [{ label, width, align, bold }]. Returns the y after it. */
const table = (doc, columns, rows, y) => {
  const rowH = 18;
  const draw = (cells, yy, head) => {
    let x = M;
    if (head) doc.rect(M, yy, W, rowH).fill(HEAD);
    columns.forEach((c, i) => {
      doc.font(head || c.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5).fillColor(INK)
        .text(String(cells[i] ?? ''), x + 4, yy + 5, { width: c.width - 8, align: c.align || 'left', lineBreak: false, ellipsis: true });
      x += c.width;
    });
    doc.rect(M, yy, W, rowH).lineWidth(0.5).strokeColor(LINE).stroke();
  };
  draw(columns.map((c) => c.label), y, true);
  rows.forEach((r, i) => draw(r, y + rowH * (i + 1), false));
  return y + rowH * (rows.length + 1);
};

const scale = (cols) => {
  const total = cols.reduce((t, c) => t + c.width, 0);
  return cols.map((c) => ({ ...c, width: (c.width / total) * W }));
};

const studentPage = (doc, data, sh) => {
  header(doc, data, 'GRADE SHEET / MARKSHEET');
  const s = sh.student;
  const top = doc.y + 4;
  const left = [['Student', `${s.firstName} ${s.lastName}`.trim()], ['Admission No', s.admissionNumber], ['Roll No', s.rollNumber || '—']];
  const right = [[data.labels.course, data.section.semester?.course?.name || '—'], [data.labels.semester, data.section.semester?.name || '—'], [data.labels.section, data.section.name]];
  const pair = (k, v, x, y, width) => {
    doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(`${k}:`, x, y, { width: 90, lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text(String(v ?? '—'), x + 90, y, { width: width - 90, lineBreak: false, ellipsis: true });
  };
  left.forEach(([k, v], i) => pair(k, v, M, top + i * 14, W / 2));
  right.forEach(([k, v], i) => pair(k, v, M + W / 2 + 20, top + i * 14, W / 2 - 20));

  const cols = scale([
    { label: 'Code', width: 60 }, { label: 'Subject', width: 150 }, { label: 'Credit', width: 40, align: 'center' }, { label: 'Marks', width: 60, align: 'center' },
    ...(data.combined ? [{ label: 'Internal %', width: 55, align: 'center' }, { label: 'External %', width: 55, align: 'center' }, { label: 'Final %', width: 50, align: 'center', bold: true }] : []),
    { label: 'Grade', width: 42, align: 'center', bold: true }, { label: 'GP', width: 34, align: 'center' }, { label: 'Result', width: 48, align: 'center', bold: true },
  ]);
  const rows = sh.subjects.map((m) => [
    m.code || '', m.title || '', m.credit ?? '', m.result === 'ABSENT' ? 'AB' : `${m.marksObtained}/${m.maxMarks}`,
    ...(data.combined ? [m.internalPercent ?? '—', m.externalPercent ?? '—', m.finalPercent ?? '—'] : []),
    m.grade || '—', m.gradePoint ?? '—', m.result,
  ]);
  let y = table(doc, cols, rows, top + 52) + 14;

  doc.rect(M, y, W, 40).fill('#f8fafc').rect(M, y, W, 40).lineWidth(0.5).strokeColor(LINE).stroke();
  const facts = [
    ['Percentage', `${sh.percent}%`], ['SGPA', sh.sgpa !== null ? `${sh.sgpa} / 10` : '—'], ['CGPA', sh.cgpa !== null ? `${sh.cgpa} / 10` : '—'],
    ['Rank', `${sh.rank} of ${data.sheets.length}`], ['Result', sh.passed ? 'PASS' : 'FAIL'],
  ];
  facts.forEach(([k, v], i) => {
    const x = M + (W / facts.length) * i;
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text(k.toUpperCase(), x, y + 8, { width: W / facts.length, align: 'center' });
    doc.font('Helvetica-Bold').fontSize(11).fillColor(k === 'Result' ? (sh.passed ? '#047857' : '#be123c') : INK).text(v, x, y + 20, { width: W / facts.length, align: 'center' });
  });
  y += 50;
  // the class (First Class …) only for a pass — a fail is already shown in the Result box
  if (sh.classification && sh.passed) doc.font('Helvetica-Bold').fontSize(9).fillColor('#047857').text(sh.classification, M, y, { width: W, align: 'center' });

  const sigY = 841.89 - M - 60;
  [['Class Teacher', M], ['Verified By', M + W / 2 - 60], ['Controller of Examinations', M + W - 150]].forEach(([label, x]) => {
    doc.moveTo(x, sigY).lineTo(x + 140, sigY).lineWidth(0.6).strokeColor(MUTED).stroke();
    doc.font('Helvetica').fontSize(8).fillColor(INK).text(label, x, sigY + 4, { width: 140, align: 'center' });
  });
};

const summaryPage = (doc, data) => {
  header(doc, data, 'CLASS RESULT SUMMARY');
  const sec = data.section;
  doc.font('Helvetica').fontSize(9.5).fillColor(INK)
    .text(`${data.labels.course}: ${sec.semester?.course?.name || '—'}   ·   ${data.labels.semester}: ${sec.semester?.name || '—'}   ·   ${data.labels.section}: ${sec.name}`, M, doc.y + 4, { width: W, align: 'center' });
  const s = data.summary;
  const facts = [['Students', s.students], ['With marks', s.withMarks], ['Passed', s.passed], ['Failed', s.failed], ['Pass %', `${s.passPercent}%`], ['Class average', `${s.classAverage}%`]];
  let y = doc.y + 14;
  facts.forEach(([k, v], i) => {
    const x = M + (W / facts.length) * i;
    doc.rect(x + 3, y, W / facts.length - 6, 44).lineWidth(0.5).strokeColor(LINE).stroke();
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text(k.toUpperCase(), x, y + 8, { width: W / facts.length, align: 'center' });
    doc.font('Helvetica-Bold').fontSize(13).fillColor(INK).text(String(v), x, y + 21, { width: W / facts.length, align: 'center' });
  });
  y += 60;
  const cols = scale([{ label: 'Rank', width: 40, align: 'center' }, { label: 'Roll', width: 50 }, { label: 'Student', width: 180 }, { label: 'Percentage', width: 70, align: 'center' }, { label: 'SGPA', width: 50, align: 'center' }, { label: 'Result', width: 60, align: 'center', bold: true }]);
  const ranked = [...data.sheets].sort((a, b) => a.rank - b.rank);
  // as many rows as fit on this page; the rest continue on the next page
  const perPage = Math.floor((841.89 - M - y - 30) / 18) - 1;
  let start = 0;
  while (start < ranked.length) {
    const chunk = ranked.slice(start, start + (start === 0 ? perPage : 40));
    y = table(doc, cols, chunk.map((sh) => [sh.rank, sh.student.rollNumber || '—', `${sh.student.firstName} ${sh.student.lastName}`.trim(), `${sh.percent}%`, sh.sgpa ?? '—', sh.passed ? 'PASS' : 'FAIL']), y);
    start += chunk.length;
    if (start < ranked.length) { doc.addPage(); y = M; }
  }
  if (data.noMarks.length) {
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#b45309').text(`No marks entered (no marksheet page): ${data.noMarks.map((n) => `${n.firstName} ${n.lastName}`.trim()).join(', ')}`, M, y + 12, { width: W });
  }
};

/** Streams the PDF into `out` (an HTTP response). Resolves with { pages, students, noMarks }. */
const writeClassMarksheetsPdf = (data, out) => new Promise((resolve, reject) => {
  const doc = new PDFDocument({ size: 'A4', margin: M, bufferPages: true, info: { Title: `${data.exam.name} — ${data.section.name} marksheets`, Author: data.institution?.name || 'SCOMS' } });
  doc.on('error', reject);
  out.on('error', reject);
  doc.pipe(out);
  summaryPage(doc, data);
  data.sheets.forEach((sh) => { doc.addPage(); studentPage(doc, data, sh); });
  // page numbers + when it was generated, on every page
  const range = doc.bufferedPageRange();
  const stamp = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(range.start + i);
    // the footer sits in the bottom margin — lift the margin so pdfkit doesn't start a new page for it
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7).fillColor(MUTED).text(`Page ${i + 1} of ${range.count}   ·   generated ${stamp}`, M, 841.89 - M + 12, { width: W, align: 'center', lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  out.on('finish', () => resolve({ pages: range.count, students: data.sheets.length, noMarks: data.noMarks.length }));
});

module.exports = { collect, writeClassMarksheetsPdf, MAX_STUDENTS };
