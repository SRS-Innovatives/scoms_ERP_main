// Export what a DataTable shows to Excel (.xlsx) or PDF (print dialog → "Save as PDF").
// Cell text comes from the column itself: `exportValue(row)` if given, else the plain value,
// else the readable text of whatever `render` draws (badges, names, amounts …).
import React from 'react';

const ACTION_HEADERS = /^(actions?|#|select)?$/i;

/** Plain text of a React node: strings/numbers as-is, elements by their children. */
export const nodeText = (node) => {
  if (node === null || node === undefined || node === false || node === true) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).filter((t) => t !== '').join(' ').replace(/\s+/g, ' ').trim();
  if (React.isValidElement(node)) {
    if (node.props?.['aria-hidden']) return '';
    if (node.props?.children !== undefined) return nodeText(node.props.children);
    if (typeof node.type === 'function') {
      // a small component such as <StatusBadge status=… /> — draw it; if it needs hooks, use its text-like props
      try { return nodeText(node.type(node.props)); } catch { /* fall through */ }
      const p = node.props || {};
      return String(p.text ?? p.label ?? p.status ?? p.value ?? '');
    }
    return '';
  }
  return '';
};

/** Columns worth exporting (skips the Actions column and columns with no heading). */
export const exportableColumns = (columns) =>
  columns.filter((c) => c.exportable !== false && typeof c.header === 'string' && !ACTION_HEADERS.test(c.header.trim()) && c.key !== 'actions' && c.key !== 'action');

const cellValue = (col, row, index) => {
  if (col.exportValue) return col.exportValue(row, index);
  const raw = row[col.key];
  if (col.render) {
    const out = col.render(raw, row, index);
    return typeof out === 'number' ? out : nodeText(out);
  }
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date) return raw;
  if (typeof raw === 'number' || typeof raw === 'string' || typeof raw === 'boolean') return raw;
  return '';
};

export const buildRows = (columns, data) => {
  const cols = exportableColumns(columns);
  return { headers: cols.map((c) => c.header), rows: data.map((row, i) => cols.map((c) => cellValue(c, row, i))) };
};

const safeName = (s) => (s || 'export').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'export';

export const exportExcel = async (columns, data, title) => {
  const { headers, rows } = buildRows(columns, data);
  const { default: ExcelJS } = await import('exceljs'); // loaded only when someone clicks Export
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(safeName(title).slice(0, 31) || 'Sheet1');
  ws.addRow(headers).eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
  });
  rows.forEach((r) => ws.addRow(r));
  ws.columns.forEach((col, i) => {
    const longest = Math.max(String(headers[i] ?? '').length, ...rows.slice(0, 200).map((r) => String(r[i] ?? '').length));
    col.width = Math.min(Math.max(longest + 2, 10), 50);
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName(title)}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const exportPdf = (columns, data, title, institutionName = '') => {
  const { headers, rows } = buildRows(columns, data);
  const w = window.open('', '_blank');
  if (!w) throw new Error('Allow pop-ups for this site to export a PDF.');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font-family:Arial,sans-serif;font-size:11px;color:#111;margin:16px}
    h1{font-size:16px;margin:0 0 2px}p{margin:0 0 10px;color:#555}
    table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}
    th{background:#eef0ff}tr:nth-child(even) td{background:#fafafa}thead{display:table-header-group}tr{page-break-inside:avoid}
    @page{size:A4 landscape;margin:10mm}</style></head><body>
    <h1>${esc(title)}</h1><p>${esc(institutionName)} ${institutionName ? '· ' : ''}${rows.length} rows · ${new Date().toLocaleString('en-IN')}</p>
    <table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v instanceof Date ? v.toLocaleDateString('en-IN') : v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <script>window.onload=function(){window.print()}</script></body></html>`);
  w.document.close();
};
