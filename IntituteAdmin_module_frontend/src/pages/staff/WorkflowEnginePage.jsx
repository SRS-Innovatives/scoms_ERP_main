import React, { useState, useEffect, useCallback } from 'react';
import DataTable from '../../components/common/DataTable';
import EmptyState from '../../components/common/EmptyState';
import ErrorState from '../../components/common/ErrorState';
import Tabs from '../../components/common/Tabs';
import { useNotification } from '../../context/NotificationContext';
import { GitBranch, Plus, X, CheckCircle2, XCircle, Loader2, ArrowRight, Pencil, AlertTriangle, Info } from 'lucide-react';
import workflowService from '../../services/workflowService';
import { ApprovalChainBadge } from '../../../../shared/components/ApprovalChainBadge';

const inputCls = 'w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-medium';
const fmtDate = (d) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

/** Create a chain, or edit one (name, steps, on/off — and pick a type for an old, unlinked chain). */
const ChainModal = ({ open, chain, meta, usedTypes, onClose, onSaved }) => {
  const { notifySuccess, notifyError } = useNotification();
  const [submitting, setSubmitting] = useState(false);
  const [workflowType, setWorkflowType] = useState('');
  const [name, setName] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [minAmount, setMinAmount] = useState('');
  const [steps, setSteps] = useState([{ approverRole: '' }]);

  useEffect(() => {
    if (!open) return;
    setWorkflowType(chain?.linked ? chain.workflowType : '');
    setName(chain?.name || '');
    setIsActive(chain ? chain.isActive : true);
    setMinAmount(chain?.minAmount != null ? String(chain.minAmount) : '');
    setSteps(chain?.steps?.length ? chain.steps.map((s) => ({ approverRole: s.approverRole })) : [{ approverRole: '' }]);
  }, [open, chain]);

  if (!open) return null;
  const editing = !!chain;
  const typeLocked = editing && chain.linked;
  const amountLimit = !!(meta?.requestTypes || []).find((t) => t.key === (typeLocked ? chain.workflowType : workflowType))?.amountLimit;
  const freeTypes = (meta?.requestTypes || []).filter((t) => !usedTypes.includes(t.key) || t.key === chain?.workflowType);

  const addStep = () => setSteps((s) => [...s, { approverRole: '' }]);
  const removeStep = (idx) => setSteps((s) => s.filter((_, i) => i !== idx));
  const updateStep = (idx, role) => setSteps((s) => s.map((step, i) => (i === idx ? { approverRole: role } : step)));
  const moveStep = (idx, dir) => setSteps((s) => {
    const next = [...s];
    const j = idx + dir;
    if (j < 0 || j >= next.length) return s;
    [next[idx], next[j]] = [next[j], next[idx]];
    return next;
  });

  const handleSubmit = async () => {
    if (!workflowType) { notifyError('Choose what this chain approves'); return; }
    if (!name.trim()) { notifyError('Give the chain a name'); return; }
    if (steps.some((s) => !s.approverRole)) { notifyError('Every step needs someone to approve it'); return; }
    setSubmitting(true);
    try {
      if (amountLimit && minAmount !== '' && !(Number(minAmount) >= 0)) { notifyError('The amount limit must be a number'); setSubmitting(false); return; }
      const payload = { name: name.trim(), steps, isActive, ...(amountLimit && { minAmount: minAmount === '' ? null : Number(minAmount) }) };
      const res = editing
        ? await workflowService.updateDefinition(chain.id, { ...payload, ...(!typeLocked && { workflowType }) })
        : await workflowService.createDefinition({ ...payload, workflowType });
      const missing = res.data?.rolesWithoutPeople || [];
      notifySuccess(missing.length
        ? `Saved. Note: nobody in the school is ${missing.map((m) => m.label).join(' / ')} yet — requests would wait at that step.`
        : `"${name.trim()}" saved`);
      onSaved();
    } catch (err) {
      notifyError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">{editing ? 'Edit Approval Chain' : 'New Approval Chain'}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"><X className="w-5 h-5" /></button>
        </div>
        <div className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">What does this chain approve?</label>
            {typeLocked ? (
              <div className={`${inputCls} text-slate-600 dark:text-slate-300`}>{chain.typeLabel}</div>
            ) : (
              <select value={workflowType} onChange={(e) => setWorkflowType(e.target.value)} className={inputCls}>
                <option value="">Choose a request type…</option>
                {freeTypes.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
            )}
            {!typeLocked && freeTypes.length === 0 && <p className="mt-1 text-[11px] text-slate-500">Every request type already has a chain — edit the existing one.</p>}
          </div>
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Staff leave approval" className={inputCls} />
          </div>
          {amountLimit && (
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Only from this amount (₹) — optional</label>
              <input type="number" min="0" value={minAmount} onChange={(e) => setMinAmount(e.target.value)} placeholder="e.g. 10000 — leave empty for every amount" className={inputCls} />
              <p className="mt-1 text-[11px] text-slate-500">Smaller amounts skip the chain and are decided the usual way.</p>
            </div>
          )}
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Who approves, in order</label>
            <div className="space-y-2">
              {steps.map((step, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="font-mono text-slate-400 w-5">{idx + 1}.</span>
                  <select value={step.approverRole} onChange={(e) => updateStep(idx, e.target.value)} className="flex-1 p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-medium">
                    <option value="">Select role…</option>
                    {(meta?.roles || []).map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                  </select>
                  <button onClick={() => moveStep(idx, -1)} disabled={idx === 0} title="Move up" className="px-1.5 text-slate-400 disabled:opacity-30">↑</button>
                  <button onClick={() => moveStep(idx, 1)} disabled={idx === steps.length - 1} title="Move down" className="px-1.5 text-slate-400 disabled:opacity-30">↓</button>
                  {steps.length > 1 && (
                    <button onClick={() => removeStep(idx)} title="Remove step" className="text-danger-500 p-1"><X className="w-3.5 h-3.5" /></button>
                  )}
                </div>
              ))}
            </div>
            {steps.length < 6 && <button onClick={addStep} className="mt-2 text-brand-600 font-semibold flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Add step</button>}
          </div>
          <label className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="w-4 h-4 accent-brand-600" />
            Active — new requests go through this chain
          </label>
          {editing && chain.running > 0 && (
            <p className="flex gap-1.5 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              {chain.running} request(s) are on their way through this chain. They keep the steps they started with; changes apply to new requests.
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 mt-5">
          <button onClick={onClose} className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg font-semibold text-xs">Cancel</button>
          <button onClick={handleSubmit} disabled={submitting} className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg font-semibold text-xs disabled:opacity-50">
            {submitting ? 'Saving…' : editing ? 'Save Changes' : 'Create Chain'}
          </button>
        </div>
      </div>
    </div>
  );
};

/** Approve / reject one request, with what was decided so far. */
const DecisionModal = ({ item, onClose, onDecided }) => {
  const { notifySuccess, notifyError } = useNotification();
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState('');
  const [history, setHistory] = useState(null);

  useEffect(() => {
    if (!item) return;
    setComment('');
    setHistory(null);
    workflowService.getInstance(item.id).then((r) => setHistory(r.data)).catch(() => setHistory({ log: [] }));
  }, [item]);

  if (!item) return null;

  const decide = async (decision) => {
    if (decision === 'REJECTED' && !comment.trim()) { notifyError('Please give a reason for rejecting'); return; }
    setBusy(true);
    try {
      const res = await workflowService.decideStep(item.id, { decision, comment: comment.trim() || undefined });
      notifySuccess(res.message || 'Decision recorded');
      onDecided();
    } catch (err) {
      notifyError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 pb-4 mb-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wide text-brand-600">{item.typeLabel}</p>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">{item.title}</h3>
            <p className="text-xs text-slate-500 mt-1">{item.detail}</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"><X className="w-5 h-5" /></button>
        </div>
        <ApprovalChainBadge chain={item} showSteps />
        {!item.yourTurn && (
          <p className="flex gap-1.5 mt-3 p-2.5 rounded-lg bg-warning-50 dark:bg-warning-950/30 text-warning-700 dark:text-warning-300 text-xs">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            This step is waiting for {item.waitingForLabel}. Deciding it as Institute Admin ends the chain with your decision.
          </p>
        )}
        {history?.log?.length > 0 && (
          <div className="mt-4 space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Decided so far</p>
            {history.log.map((l, i) => (
              <div key={i} className="text-[11px] text-slate-600 dark:text-slate-300">
                <span className={l.decision === 'APPROVED' ? 'text-success-600 font-bold' : 'text-danger-600 font-bold'}>{l.decision === 'APPROVED' ? 'Approved' : 'Rejected'}</span>
                {' '}by {l.decidedBy || l.role} · step {l.step} · {fmtDate(l.decidedAt)}{l.comment ? ` — "${l.comment}"` : ''}
              </div>
            ))}
          </div>
        )}
        <label className="block font-semibold text-slate-700 dark:text-slate-300 mt-4 mb-1 text-xs">Comment (required to reject)</label>
        <textarea rows={3} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-medium" />
        <div className="flex items-center justify-end gap-2 mt-4">
          <button onClick={() => decide('REJECTED')} disabled={busy} className="flex items-center gap-1.5 px-4 py-2 bg-danger-50 dark:bg-danger-950/40 text-danger-600 rounded-lg font-semibold text-xs disabled:opacity-50"><XCircle className="w-3.5 h-3.5" />Reject</button>
          <button onClick={() => decide('APPROVED')} disabled={busy} className="flex items-center gap-1.5 px-4 py-2 bg-success-600 hover:bg-success-700 text-white rounded-lg font-semibold text-xs disabled:opacity-50"><CheckCircle2 className="w-3.5 h-3.5" />Approve</button>
        </div>
      </div>
    </div>
  );
};

export const WorkflowEnginePage = () => {
  const { notifyError } = useNotification();
  const [tab, setTab] = useState('definitions');
  const [meta, setMeta] = useState(null);
  const [definitions, setDefinitions] = useState([]);
  const [pending, setPending] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [modal, setModal] = useState(null); // { chain: null | definition }
  const [deciding, setDeciding] = useState(null);

  const fetchDefinitions = useCallback(() => {
    setLoading(true);
    setError(false);
    Promise.all([workflowService.getMeta(), workflowService.getDefinitions(), workflowService.getMyPendingApprovals()])
      .then(([m, d, p]) => { setMeta(m.data); setDefinitions(d.data || []); setPending(p.data || []); })
      .catch((err) => { notifyError(err.message); setError(true); })
      .finally(() => setLoading(false));
  }, [notifyError]);

  const fetchPending = useCallback(() => {
    setLoading(true);
    setError(false);
    workflowService.getMyPendingApprovals().then((res) => setPending(res.data || [])).catch((err) => { notifyError(err.message); setError(true); }).finally(() => setLoading(false));
  }, [notifyError]);

  const reload = useCallback(() => { tab === 'definitions' ? fetchDefinitions() : fetchPending(); }, [tab, fetchDefinitions, fetchPending]);
  useEffect(() => { reload(); }, [reload]);

  const usedTypes = definitions.filter((d) => d.linked).map((d) => d.workflowType);

  const defColumns = [
    { header: 'Name', key: 'name', render: (val) => <span className="font-bold text-slate-900 dark:text-white">{val}</span> },
    {
      header: 'Approves', key: 'workflowType',
      render: (val, row) => row.linked
        ? (
          <div>
            <span className="font-semibold text-slate-700 dark:text-slate-200">{row.typeLabel}</span>
            {row.minAmount != null && <p className="text-[10px] text-slate-500">from ₹{Number(row.minAmount).toLocaleString('en-IN')}</p>}
          </div>
        )
        : (
          <span title={`Saved as "${val}" — not linked to any request`} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-warning-100 text-warning-800 dark:bg-warning-950/40 dark:text-warning-300">
            <AlertTriangle className="w-3 h-3" />Not linked — choose a type
          </span>
        ),
    },
    {
      header: 'Steps', key: 'steps', sortable: false,
      render: (steps, row) => (
        <div className="space-y-1">
          <div className="flex items-center gap-1 flex-wrap">
            {steps.map((s, i) => (
              <React.Fragment key={i}>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-400">{s.label || s.approverRole}</span>
                {i < steps.length - 1 && <ArrowRight className="w-3 h-3 text-slate-400" />}
              </React.Fragment>
            ))}
          </div>
          {row.rolesWithoutPeople?.length > 0 && (
            <p className="text-[10px] text-warning-700 dark:text-warning-300">Nobody is {row.rolesWithoutPeople.map((r) => r.label).join(' / ')} yet — requests would wait there</p>
          )}
        </div>
      ),
    },
    { header: 'On their way', key: 'running', render: (val) => <span className="font-mono">{val || 0}</span> },
    { header: 'Status', key: 'isActive', render: (val, row) => <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${val && row.linked ? 'bg-success-100 text-success-800' : 'bg-slate-100 text-slate-600'}`}>{!row.linked ? 'Not in use' : val ? 'Active' : 'Off'}</span> },
    {
      header: '', key: 'id', sortable: false,
      render: (_, row) => <button onClick={() => setModal({ chain: row })} className="inline-flex items-center gap-1 text-brand-600 font-semibold hover:underline text-xs"><Pencil className="w-3.5 h-3.5" />Edit</button>,
    },
  ];

  const pendingColumns = [
    {
      header: 'Request', key: 'title', sortable: false,
      render: (val, row) => (
        <div className="max-w-md">
          <p className="text-[10px] font-bold uppercase tracking-wide text-brand-600">{row.typeLabel}</p>
          <p className="font-bold text-slate-900 dark:text-white">{val}</p>
          <p className="text-[11px] text-slate-500 truncate">{row.detail}</p>
        </div>
      ),
    },
    { header: 'Where it is', key: 'step', sortable: false, render: (_, row) => <ApprovalChainBadge chain={row} /> },
    { header: 'Since', key: 'startedAt', render: (val) => <span className="font-mono text-xs">{fmtDate(val)}</span> },
    {
      header: '', key: 'id', sortable: false,
      render: (_, row) => (
        <button onClick={() => setDeciding(row)} className="text-brand-600 font-semibold hover:underline text-xs">
          {row.yourTurn ? 'Review & decide' : 'Decide (override)'}
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Workflow Engine</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Multi-step approval for leave, expenses, fee concessions, student exits and purchase orders</p>
        </div>
        {tab === 'definitions' && (
          <button onClick={() => setModal({ chain: null })} className="flex items-center gap-1.5 px-4 py-2 bg-brand-600 text-white text-xs font-semibold rounded-xl shadow-xs">
            <Plus className="w-4 h-4" /><span>New Chain</span>
          </button>
        )}
      </div>

      <div className="flex gap-2 p-3 rounded-xl bg-brand-50/60 dark:bg-brand-950/20 border border-brand-100 dark:border-brand-900/40 text-xs text-slate-600 dark:text-slate-300">
        <Info className="w-4 h-4 shrink-0 text-brand-600 mt-0.5" />
        <p>
          While a chain is <b>active</b>, every new request of that type goes to its first approver, then the next, in order. Rejecting at any step ends it.
          Requests with no active chain are approved the usual single-step way. Approvers decide in the Staff portal under <b>My Approvals</b>; you can decide any step here.
        </p>
      </div>

      <Tabs tabs={[{ id: 'definitions', label: 'Approval Chains', icon: GitBranch }, { id: 'pending', label: 'Waiting Approvals', icon: CheckCircle2, badge: pending.length || undefined }]} activeTab={tab} onChange={setTab} />

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="w-7 h-7 animate-spin text-brand-600" /></div>
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : tab === 'definitions' ? (
        definitions.length === 0 ? (
          <EmptyState title="No Approval Chains Yet" description="Set up a chain, e.g. Staff leave: HOD → Principal." actionLabel="New Chain" onAction={() => setModal({ chain: null })} icon={GitBranch} />
        ) : (
          <DataTable columns={defColumns} data={definitions} />
        )
      ) : pending.length === 0 ? (
        <EmptyState title="Nothing Waiting" description="No request is on its way through an approval chain right now." icon={CheckCircle2} />
      ) : (
        <DataTable columns={pendingColumns} data={pending} />
      )}

      <ChainModal
        open={!!modal}
        chain={modal?.chain || null}
        meta={meta}
        usedTypes={usedTypes}
        onClose={() => setModal(null)}
        onSaved={() => { setModal(null); fetchDefinitions(); }}
      />
      <DecisionModal item={deciding} onClose={() => setDeciding(null)} onDecided={() => { setDeciding(null); fetchPending(); }} />
    </div>
  );
};

export default WorkflowEnginePage;
