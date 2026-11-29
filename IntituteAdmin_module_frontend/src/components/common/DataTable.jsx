import React, { useState } from 'react';
import Pagination from './Pagination';
import EmptyState from './EmptyState';
import { ArrowUpDown, ChevronDown, ChevronUp, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { useNotification } from '../../context/NotificationContext';
import { exportExcel, exportPdf, exportableColumns } from './tableExport';

export const DataTable = ({
  columns = [],
  data = [],
  loading = false,
  pageSize = 10,
  selectable = false,
  selectedIds = [],
  onSelectRow,
  onSelectAll,
  keyField = 'id',
  onRowClick,
  rowClassName,
  // Server-side paging: { page, pageSize, total, onPageChange, onPageSizeChange }. `data` is then
  // only the current page from the API, so it is shown as-is (not sliced) and the footer counts
  // the server's total. Without it, the table pages through `data` in the browser as before.
  serverPagination = null,
  // Excel / PDF buttons above the table (on by default). exportName = file + heading, e.g. "Pending Fees";
  // without it the page's own heading is used. Per column: exportValue(row) to control the cell text,
  // exportable:false to leave a column out. Server-paged tables export the page being shown.
  exportable = true,
  exportName = ''
}) => {
  const { error: showError } = useNotification();
  const [exporting, setExporting] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(pageSize);
  const [sortColumn, setSortColumn] = useState(null);
  const [sortDirection, setSortDirection] = useState('asc');

  const handleSort = (key) => {
    if (sortColumn === key) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(key);
      setSortDirection('asc');
    }
  };

  let sortedData = [...data];
  if (sortColumn) {
    sortedData.sort((a, b) => {
      const valA = a[sortColumn];
      const valB = b[sortColumn];
      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }

  const sp = serverPagination;
  const totalPages = sp ? Math.max(1, Math.ceil(sp.total / sp.pageSize)) : Math.ceil(sortedData.length / itemsPerPage);
  const paginatedData = sp ? sortedData : sortedData.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const runExport = async (kind) => {
    const title = exportName || document.querySelector('main h1, main h2')?.textContent?.trim() || 'Export';
    setExporting(kind);
    try {
      if (kind === 'excel') await exportExcel(columns, sortedData, title);
      else exportPdf(columns, sortedData, title);
    } catch (err) {
      showError(err.message || 'Could not export this list');
    } finally {
      setExporting(null);
    }
  };
  const canExport = exportable && !loading && sortedData.length > 0 && exportableColumns(columns).length > 0;

  const allSelected = paginatedData.length > 0 && paginatedData.every((item) => selectedIds.includes(item[keyField]));

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
      {canExport && (
        <div className="flex items-center justify-end gap-2 border-b border-slate-100 px-3 py-2 no-print dark:border-slate-800">
          <span className="mr-auto text-[11px] text-slate-400">{sp ? 'Export this page' : `Export all ${sortedData.length} rows`}</span>
          <button type="button" onClick={() => runExport('excel')} disabled={!!exporting} className="inline-flex items-center gap-1.5 rounded-lg border border-success-200 px-2.5 py-1.5 text-[11px] font-semibold text-success-700 hover:bg-success-50 disabled:opacity-50 dark:border-success-900 dark:text-success-300 dark:hover:bg-success-950/40">
            {exporting === 'excel' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />} Excel
          </button>
          <button type="button" onClick={() => runExport('pdf')} disabled={!!exporting} className="inline-flex items-center gap-1.5 rounded-lg border border-danger-200 px-2.5 py-1.5 text-[11px] font-semibold text-danger-700 hover:bg-danger-50 disabled:opacity-50 dark:border-danger-900 dark:text-danger-300 dark:hover:bg-danger-950/40">
            <FileText className="h-3.5 w-3.5" /> PDF
          </button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs sm:text-sm">
          <thead>
            <tr className="bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
              {selectable && (
                <th className="py-3.5 px-4 w-10 text-center">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={(e) => onSelectAll && onSelectAll(e.target.checked, paginatedData)}
                    className="w-4 h-4 rounded text-brand-600 border-slate-300 focus:ring-brand-500 cursor-pointer"
                  />
                </th>
              )}
              {columns.map((col, idx) => (
                <th
                  key={idx}
                  onClick={() => col.sortable !== false && handleSort(col.key)}
                  className={`py-3.5 px-4 ${col.sortable !== false ? 'cursor-pointer select-none hover:text-slate-900 dark:hover:text-white' : ''} ${col.className || ''}`}
                >
                  <div className="flex items-center gap-1.5">
                    <span>{col.header}</span>
                    {col.sortable !== false && (
                      <span className="text-slate-400">
                        {sortColumn === col.key ? (
                          sortDirection === 'asc' ? (
                            <ChevronUp className="w-3.5 h-3.5 text-brand-600" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-brand-600" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-40" />
                        )}
                      </span>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
            {loading ? (
              Array.from({ length: 5 }).map((_, rIdx) => (
                <tr key={rIdx} className="animate-pulse">
                  {selectable && (
                    <td className="p-4 text-center">
                      <div className="w-4 h-4 bg-slate-200 dark:bg-slate-800 rounded mx-auto" />
                    </td>
                  )}
                  {columns.map((_, cIdx) => (
                    <td key={cIdx} className="p-4">
                      <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-3/4" />
                    </td>
                  ))}
                </tr>
              ))
            ) : paginatedData.length === 0 ? (
              <tr>
                <td colSpan={columns.length + (selectable ? 1 : 0)} className="p-0">
                  <EmptyState />
                </td>
              </tr>
            ) : (
              paginatedData.map((row, rIdx) => {
                const isSelected = selectedIds.includes(row[keyField]);
                return (
                  <tr
                    key={row[keyField] || rIdx}
                    onClick={() => onRowClick && onRowClick(row)}
                    className={`transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                      isSelected ? 'bg-brand-50/50 dark:bg-brand-950/20' : (rowClassName ? rowClassName(row) : '')
                    } ${onRowClick ? 'cursor-pointer' : ''}`}
                  >
                    {selectable && (
                      <td className="py-3 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => onSelectRow && onSelectRow(row[keyField], e.target.checked, row)}
                          className="w-4 h-4 rounded text-brand-600 border-slate-300 focus:ring-brand-500 cursor-pointer"
                        />
                      </td>
                    )}
                    {columns.map((col, cIdx) => (
                      <td key={cIdx} className={`py-3.5 px-4 font-normal ${col.cellClassName || ''}`}>
                        {col.render ? col.render(row[col.key], row, rIdx) : row[col.key] ?? '-'}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {!loading && sp && sp.total > 0 && (
        <Pagination
          currentPage={sp.page}
          totalPages={totalPages}
          pageSize={sp.pageSize}
          totalItems={sp.total}
          onPageChange={sp.onPageChange}
          onPageSizeChange={sp.onPageSizeChange}
        />
      )}
      {!loading && !sp && sortedData.length > 0 && (
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          pageSize={itemsPerPage}
          totalItems={sortedData.length}
          onPageChange={setCurrentPage}
          onPageSizeChange={(sz) => {
            setItemsPerPage(sz);
            setCurrentPage(1);
          }}
        />
      )}
    </div>
  );
};

export default DataTable;
