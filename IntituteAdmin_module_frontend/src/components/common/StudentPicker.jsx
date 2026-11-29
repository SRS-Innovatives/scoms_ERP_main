import React, { useEffect, useRef, useState } from 'react';
import { Search, X, Loader2 } from 'lucide-react';
import studentService from '../../services/studentService';

/**
 * Type-to-search student picker — use it wherever a form needs ONE student.
 *
 * The student list API returns one page at a time, so a <select> filled from
 * studentService.getAll() only ever offered the newest 10 students (and loading every
 * student into a dropdown doesn't scale anyway). This asks the server for the students
 * matching what was typed (name, roll no, admission no), so every student is reachable.
 *
 *   value      selected student id ('' for none)
 *   onChange   (id, student) — student is the full row from the list API (or null when cleared)
 *   params     extra filters for the search, e.g. { sectionId }
 *   required   blocks the surrounding <form> submit until a student is chosen
 *
 * A value set from outside (edit form, ?id= in the URL) is looked up by id, so it shows
 * even when that student wouldn't be on the first page of results.
 */
const labelOf = (s) => {
  if (!s) return '';
  const code = s.rollNumber || s.admissionNumber;
  return `${s.firstName || ''} ${s.lastName || ''}`.trim() + (code ? ` (${code})` : '');
};

export const StudentPicker = ({
  value = '',
  onChange,
  params,
  required = false,
  disabled = false,
  placeholder = 'Type a name, roll no or admission no…',
  className = '',
}) => {
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const boxRef = useRef(null);
  const paramsKey = JSON.stringify(params || {});

  // Resolve a value given from outside (edit / URL) into its label
  useEffect(() => {
    if (!value) { setSelected(null); return; }
    if (selected?.id === value) return;
    let alive = true;
    studentService.getById(value)
      .then((res) => { if (alive && res.data) setSelected(res.data); })
      .catch(() => { if (alive) setSelected({ id: value, firstName: 'Selected student', lastName: '' }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // Search as the user types (debounced); an empty box lists the newest students
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setFailed(false);
      studentService.getAll({ ...(params || {}), search: query.trim(), page: 1, limit: 20 })
        .then((res) => { if (alive) setResults(res.data || []); })
        .catch(() => { if (alive) { setResults([]); setFailed(true); } })
        .finally(() => { if (alive) setLoading(false); });
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open, paramsKey]);

  // Close when clicking outside
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const choose = (s) => {
    setSelected(s);
    setOpen(false);
    setQuery('');
    onChange?.(s.id, s);
  };
  const clear = () => {
    setSelected(null);
    onChange?.('', null);
  };

  const field = 'w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white font-medium';

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      {/* keeps the browser's own "please fill in this field" check for required pickers */}
      <input
        tabIndex={-1}
        aria-hidden="true"
        required={required}
        value={value || ''}
        onChange={() => {}}
        className="absolute inset-x-0 bottom-0 h-px opacity-0 pointer-events-none"
      />
      {selected && value ? (
        <div className={`${field} flex items-center justify-between gap-2`}>
          <span className="truncate">{labelOf(selected)}</span>
          {!disabled && (
            <button type="button" onClick={clear} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0" title="Change student">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      ) : (
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            disabled={disabled}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
              if (e.key === 'Enter') { e.preventDefault(); if (results[0]) choose(results[0]); }
            }}
            placeholder={placeholder}
            className={`${field} pl-8 disabled:opacity-50`}
          />
        </div>
      )}

      {open && !(selected && value) && (
        <div className="absolute z-30 mt-1 w-full max-h-64 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl text-xs">
          {loading ? (
            <div className="p-3 flex items-center gap-2 text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Searching…</div>
          ) : failed ? (
            <div className="p-3 text-danger-600">Couldn't load students — try again.</div>
          ) : results.length === 0 ? (
            <div className="p-3 text-slate-500">{query.trim() ? `No student matches "${query.trim()}".` : 'No students yet.'}</div>
          ) : (
            <>
              {results.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  onClick={() => choose(s)}
                  className="block w-full text-left px-3 py-2 hover:bg-brand-50 dark:hover:bg-slate-800"
                >
                  <span className="font-semibold text-slate-900 dark:text-white">{s.firstName} {s.lastName}</span>
                  <span className="ml-1.5 font-mono text-[10px] text-slate-500">{s.rollNumber || '—'} · {s.admissionNumber}</span>
                  {(s.course?.name || s.section?.name) && (
                    <span className="block text-[10px] text-slate-400">{[s.course?.name, s.section?.name].filter(Boolean).join(' / ')}</span>
                  )}
                </button>
              ))}
              {results.length === 20 && (
                <div className="px-3 py-1.5 text-[10px] text-slate-400 border-t border-slate-100 dark:border-slate-800">Showing the first 20 — type more to narrow it down.</div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default StudentPicker;
