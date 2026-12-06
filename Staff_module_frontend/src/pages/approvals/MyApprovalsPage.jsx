import React, { useEffect, useState, useCallback } from 'react';
import { CheckCircle, XCircle, Loader2, Inbox, CalendarDays, Wallet, Award, GraduationCap, History, LogOut, ShoppingCart } from 'lucide-react';
import { useNotification } from '../../context/NotificationContext';
import ErrorState from '../../components/common/ErrorState';
import approvalsService from '../../services/approvalsService';
import { ApprovalChainBadge } from '../../../../shared/components/ApprovalChainBadge';

const TYPE_ICONS = { STAFF_LEAVE: CalendarDays, STUDENT_LEAVE: GraduationCap, EXPENSE: Wallet, FEE_CONCESSION: Award, STUDENT_EXIT: LogOut, PURCHASE_ORDER: ShoppingCart };
const fmtDate = (d) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

/**
 * My Approvals — requests in the school's approval chains (set up by the Institute Admin
 * under Workflow Engine) that are waiting at a step for my role. Approving sends it to the
 * next step; the last approval completes it. Rejecting needs a reason and ends it.
 */
export const MyApprovalsPage = () => {
  const { success, error: showError } = useNotification();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [acting, setActing] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [comment, setComment] = useState('');
  const [history, setHistory] = useState({}); // id -> log | 'loading'

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    approvalsService.getMine()
      .then((res) => setItems(res.data || []))
      .catch((err) => { showError(err.message || 'Failed to load approvals', 'Load Failed'); setError(true); })
      .finally(() => setLoading(false));
  }, [showError]);

  useEffect(() => { load(); }, [load]);

  const decide = async (item, decision, why) => {
    setActing(item.id);
    try {
      const res = await approvalsService.decide(item.id, decision, why || undefined);
      success(res.message || 'Decision recorded', decision === 'APPROVED' ? 'Approved' : 'Rejected');
      setRejecting(null);
      setComment('');
      load();
    } catch (err) {
      showError(err.message || 'Failed to record the decision', 'Not Saved');
      load();
    } finally {
      setActing(null);
    }
  };

  const toggleHistory = (item) => {
    if (history[item.id]) { setHistory((h) => ({ ...h, [item.id]: undefined })); return; }
    setHistory((h) => ({ ...h, [item.id]: 'loading' }));
    approvalsService.getHistory(item.id)
      .then((res) => setHistory((h) => ({ ...h, [item.id]: res.data?.log || [] })))
      .catch(() => setHistory((h) => ({ ...h, [item.id]: [] })));
  };

  return (
    <div className="glass-card p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
      <div>
        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">My Approvals</h3>
        <p className="text-xs text-slate-500">
          Requests waiting for your decision in the school&apos;s approval chains. Approving sends a request on to the next person; the last approval completes it. Rejecting ends it and the person who asked is told why.
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-brand-600" /></div>
      ) : error ? (
        <ErrorState onRetry={load} />
      ) : items.length === 0 ? (
        <div className="text-center py-10 text-xs text-slate-500 flex flex-col items-center gap-2">
          <Inbox className="w-8 h-8 text-slate-300" />
          Nothing is waiting for your approval.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const Icon = TYPE_ICONS[item.type] || Inbox;
            const log = history[item.id];
            return (
              <div key={item.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                <div className="flex flex-wrap items-start gap-3">
                  <span className="p-2.5 rounded-xl bg-brand-50 dark:bg-brand-950/40 text-brand-600"><Icon className="w-5 h-5" /></span>
                  <div className="flex-1 min-w-[220px]">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-brand-600">{item.typeLabel}</p>
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{item.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5 break-words">{item.detail}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <ApprovalChainBadge chain={item} showSteps />
                      <span className="text-[11px] text-slate-400">Since {fmtDate(item.startedAt)}</span>
                      {item.step > 1 && (
                        <button onClick={() => toggleHistory(item)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:underline">
                          <History className="w-3.5 h-3.5" /> {log ? 'Hide' : 'Earlier decisions'}
                        </button>
                      )}
                    </div>
                    {log === 'loading' && <Loader2 className="w-4 h-4 mt-2 animate-spin text-brand-600" />}
                    {Array.isArray(log) && (
                      <div className="mt-2 space-y-1">
                        {log.map((l, i) => (
                          <p key={i} className="text-[11px] text-slate-600 dark:text-slate-300">
                            <span className={l.decision === 'APPROVED' ? 'text-success-600 font-bold' : 'text-danger-600 font-bold'}>{l.decision === 'APPROVED' ? 'Approved' : 'Rejected'}</span>
                            {' '}by {l.decidedBy || l.role} · {fmtDate(l.decidedAt)}{l.comment ? ` — “${l.comment}”` : ''}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {rejecting === item.id ? (
                  <div className="mt-3 flex flex-wrap gap-2 items-center">
                    <input
                      autoFocus
                      maxLength={500}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Reason for rejecting (the person who asked will see it)"
                      className="flex-1 min-w-[220px] px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800"
                    />
                    <button disabled={!comment.trim() || acting === item.id} onClick={() => decide(item, 'REJECTED', comment.trim())} className="px-3 py-2 text-xs font-bold text-white bg-danger-600 hover:bg-danger-700 rounded-lg disabled:opacity-50">Confirm reject</button>
                    <button onClick={() => { setRejecting(null); setComment(''); }} className="px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg">Cancel</button>
                  </div>
                ) : (
                  <div className="mt-3 flex gap-2">
                    <button disabled={acting === item.id} onClick={() => decide(item, 'APPROVED')} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-success-600 hover:bg-success-700 rounded-lg disabled:opacity-50">
                      {acting === item.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                      {item.step < item.totalSteps ? 'Approve & send on' : 'Approve'}
                    </button>
                    <button disabled={acting === item.id} onClick={() => { setRejecting(item.id); setComment(''); }} className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-danger-600 bg-danger-50 hover:bg-danger-100 dark:bg-danger-950/40 rounded-lg">
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default MyApprovalsPage;
