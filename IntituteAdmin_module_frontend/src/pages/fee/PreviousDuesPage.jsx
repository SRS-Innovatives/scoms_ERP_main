import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, BellRing, MessageSquare, MoveRight, History } from 'lucide-react';
import DataTable from '../../components/common/DataTable';
import EmptyState from '../../components/common/EmptyState';
import ErrorState from '../../components/common/ErrorState';
import { useNotification } from '../../context/NotificationContext';
import apiCall from '../../services/api';
import feePolicyService from '../../services/feePolicyService';
import courseService from '../../services/courseService';
import sectionService from '../../services/sectionService';
import academicYearService from '../../services/academicYearService';
import { useAcademic } from '../../context/InstitutionContext';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const field = 'p-2.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl';

/**
 * Fees → Previous Year Dues: students who still owe on fees of earlier academic years, by class,
 * with the years, balance and unpaid late fee. Select students to send a reminder (in-app, or with
 * SMS) or — when the Fee Policy moves unpaid fees to the new year — carry their dues forward.
 */
export const PreviousDuesPage = () => {
  const academic = useAcademic();
  const { notifySuccess, notifyError, notifyInfo } = useNotification();
  const [years, setYears] = useState([]);
  const [courses, setCourses] = useState([]);
  const [sections, setSections] = useState([]);
  const [filters, setFilters] = useState({ toYearId: '', courseId: '', sectionId: '', minDue: '' });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(null);
  const [confirmMove, setConfirmMove] = useState(false);

  useEffect(() => {
    academicYearService.getAll().then((r) => {
      const list = r.data || [];
      setYears(list);
      const current = list.find((y) => y.isCurrent) || list[0];
      setFilters((f) => ({ ...f, toYearId: f.toYearId || current?.id || '' }));
    }).catch(() => {});
    courseService.getAll().then((r) => setCourses(r.data || [])).catch(() => {});
    sectionService.getAll().then((r) => setSections(r.data || [])).catch(() => {});
  }, []);

  const load = useCallback(() => {
    if (!filters.toYearId) return;
    setLoading(true);
    setError(false);
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== ''))).toString();
    apiCall(`/fees/previous-dues?${qs}`)
      .then((r) => { setData(r.data); setSelected([]); setConfirmMove(false); })
      .catch((e) => { notifyError(e.message); setError(true); })
      .finally(() => setLoading(false));
  }, [filters, notifyError]);
  useEffect(() => { load(); }, [load]);

  const setF = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value, ...(k === 'courseId' ? { sectionId: '' } : {}) }));
  const sectionChoices = sections.filter((s) => !filters.courseId || (s.semester?.course?.id || s.semester?.courseId) === filters.courseId);
  const rows = data?.rows || [];
  const chosen = rows.filter((r) => selected.includes(r.studentId));
  const chosenTotal = chosen.reduce((t, r) => t + r.total, 0);

  const remind = async (sms) => {
    setBusy(sms ? 'sms' : 'remind');
    try {
      const res = await feePolicyService.sendReminders(chosen.flatMap((r) => r.assignmentIds), sms);
      notifySuccess(res.message, 'Reminders');
    } catch (e) { notifyError(e.message); } finally { setBusy(null); }
  };

  const carry = async () => {
    setBusy('move');
    try {
      const res = await apiCall('/fees/carry-forward', { method: 'POST', body: { toYearId: filters.toYearId, studentIds: selected } });
      (res.data.count ? notifySuccess : notifyInfo)(res.message, 'Carry Forward');
      load();
    } catch (e) { notifyError(e.message); } finally { setBusy(null); setConfirmMove(false); }
  };

  const columns = [
    { header: 'Student', key: 'name', render: (_v, r) => <div><p className="font-semibold text-slate-800 dark:text-slate-100">{r.name}</p><p className="text-[11px] text-slate-400">{r.admissionNumber}</p></div>, exportValue: (r) => r.name },
    { header: academic.label('course'), key: 'className' },
    { header: 'Years', key: 'years', sortable: false, render: (v) => v.join(', '), exportValue: (r) => r.years.join(', ') },
    { header: 'Fees', key: 'fees', sortable: false, render: (v) => <span title={v.map((f) => `${f.yearName} · ${f.name}: ${inr(f.balance)}`).join('\n')}>{v.length}</span>, exportValue: (r) => r.fees.map((f) => `${f.yearName} ${f.name} ${f.balance}`).join('; ') },
    { header: 'Balance', key: 'balance', render: (v) => inr(v), exportValue: (r) => r.balance },
    { header: 'Late fee', key: 'lateFee', render: (v) => (v ? inr(v) : '—'), exportValue: (r) => r.lateFee },
    { header: 'Total owed', key: 'total', render: (v) => <b className="text-danger-600">{inr(v)}</b>, exportValue: (r) => r.total },
  ];

  const moveOn = data?.policy?.carryForward === 'MOVE';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Previous Year Dues</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Students who still owe on fees of earlier academic years — remind them, or carry the dues into the new year.</p>
      </div>

      <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Owed before year
          <select value={filters.toYearId} onChange={setF('toYearId')} className={`${field} mt-1 block`}>
            {years.map((y) => <option key={y.id} value={y.id}>{y.yearName}{y.isCurrent ? ' (current)' : ''}</option>)}
          </select>
        </label>
        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{academic.label('course')}
          <select value={filters.courseId} onChange={setF('courseId')} className={`${field} mt-1 block`}>
            <option value="">All</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{academic.label('section')}
          <select value={filters.sectionId} onChange={setF('sectionId')} className={`${field} mt-1 block`}>
            <option value="">All</option>
            {sectionChoices.map((s) => <option key={s.id} value={s.id}>{[s.semester?.course?.name, s.name].filter(Boolean).join(' — ')}</option>)}
          </select>
        </label>
        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">At least (₹)
          <input type="number" min="0" value={filters.minDue} onChange={setF('minDue')} placeholder="0" className={`${field} mt-1 block w-28`} />
        </label>
        {loading && <Loader2 className="mb-3 h-4 w-4 animate-spin text-brand-600" />}
      </div>

      {error ? <ErrorState onRetry={load} /> : data && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-danger-200 bg-danger-50 p-4 dark:border-danger-900 dark:bg-danger-950/30">
              <p className="text-[11px] font-bold uppercase text-danger-700 dark:text-danger-300">Students owing</p>
              <p className="text-2xl font-bold text-danger-800 dark:text-danger-200">{data.count}</p>
            </div>
            <div className="rounded-xl border border-danger-200 bg-danger-50 p-4 dark:border-danger-900 dark:bg-danger-950/30">
              <p className="text-[11px] font-bold uppercase text-danger-700 dark:text-danger-300">Total owed</p>
              <p className="text-2xl font-bold text-danger-800 dark:text-danger-200">{inr(data.total)}</p>
            </div>
            <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-4 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 md:col-span-1">
              <p className="mb-1 font-bold uppercase text-slate-500">Fee Policy</p>
              <p>Paying later fees: <b>{({ ALLOW: 'allowed', BLOCK: 'blocked until cleared', AUTO_ADJUST: 'old dues cleared first' })[data.policy.previousYearDues] || data.policy.previousYearDues}</b></p>
              <p>At year end: <b>{moveOn ? 'move to the new year' : 'keep the old fee open'}</b></p>
            </div>
          </div>

          {rows.length === 0 ? (
            <EmptyState title="No previous year dues" description={`Nobody owes on a fee of a year before ${data.toYear.yearName}${filters.courseId || filters.sectionId ? ' in this class' : ''}.`} icon={History} />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/60">
                <span className="mr-auto text-slate-600 dark:text-slate-300">{chosen.length ? <><b>{chosen.length}</b> selected · {inr(chosenTotal)}</> : 'Select students to act on them'}</span>
                <button type="button" onClick={() => remind(false)} disabled={!chosen.length || !!busy} className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-white px-3 py-1.5 font-semibold text-brand-700 disabled:opacity-40 dark:border-brand-900 dark:bg-slate-900 dark:text-brand-300">
                  {busy === 'remind' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />} Send reminder
                </button>
                <button type="button" onClick={() => remind(true)} disabled={!chosen.length || !!busy} className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-white px-3 py-1.5 font-semibold text-brand-700 disabled:opacity-40 dark:border-brand-900 dark:bg-slate-900 dark:text-brand-300">
                  {busy === 'sms' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MessageSquare className="h-3.5 w-3.5" />} Reminder + SMS
                </button>
                {moveOn ? (
                  !confirmMove ? (
                    <button type="button" onClick={() => setConfirmMove(true)} disabled={!chosen.length || !!busy} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 font-bold text-white disabled:opacity-40">
                      <MoveRight className="h-3.5 w-3.5" /> Carry forward to {data.toYear.yearName}
                    </button>
                  ) : (
                    <span className="inline-flex flex-wrap items-center gap-2 rounded-lg bg-warning-50 px-2 py-1 text-warning-800 dark:bg-warning-950/40 dark:text-warning-300">
                      Move {inr(chosenTotal)} of {chosen.length} student(s) to {data.toYear.yearName} arrears? The old fees close as carried forward.
                      <button type="button" onClick={() => setConfirmMove(false)} disabled={busy === 'move'} className="rounded-md bg-white px-2 py-1 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">Cancel</button>
                      <button type="button" onClick={carry} disabled={busy === 'move'} className="inline-flex items-center gap-1 rounded-md bg-brand-600 px-2 py-1 font-bold text-white">{busy === 'move' && <Loader2 className="h-3 w-3 animate-spin" />} Yes, move</button>
                    </span>
                  )
                ) : (
                  <span className="text-[11px] text-slate-400">Carry forward: switch Fee Policy → "Unpaid fees at year end" to Move</span>
                )}
              </div>
              <DataTable
                columns={columns}
                data={rows}
                keyField="studentId"
                exportName="Previous Year Dues"
                selectable
                selectedIds={selected}
                onSelectRow={(id, on) => setSelected((p) => (on ? [...new Set([...p, id])] : p.filter((x) => x !== id)))}
                onSelectAll={(on, visible) => {
                  const ids = visible.map((r) => r.studentId);
                  setSelected((p) => (on ? [...new Set([...p, ...ids])] : p.filter((x) => !ids.includes(x))));
                }}
                pageSize={25}
              />
            </>
          )}
        </>
      )}
    </div>
  );
};

export default PreviousDuesPage;
