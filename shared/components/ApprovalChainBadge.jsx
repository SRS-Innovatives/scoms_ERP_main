import React from 'react';
import { GitBranch } from 'lucide-react';

/**
 * Where a request is in the school's approval chain (shared/workflow/engine.js) — the lists
 * get it as `approvalChain` on each row. Renders nothing for a request not in a chain.
 *   <ApprovalChainBadge chain={row.approvalChain} />            → "Step 2 of 3 · waiting for Principal"
 *   <ApprovalChainBadge chain={row.approvalChain} showSteps />  → also HOD → Principal → …
 */
export const ApprovalChainBadge = ({ chain, showSteps = false, className = '' }) => {
  if (!chain) return null;
  return (
    <div className={`inline-flex flex-col gap-1 ${className}`}>
      <span
        title={chain.chainName ? `Approval chain: ${chain.chainName}` : 'Approval chain'}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300 whitespace-nowrap"
      >
        <GitBranch className="w-3 h-3 shrink-0" />
        Step {chain.step} of {chain.totalSteps} · waiting for {chain.waitingForLabel}
      </span>
      {showSteps && Array.isArray(chain.steps) && (
        <span className="text-[10px] text-slate-500 dark:text-slate-400">
          {chain.steps.map((s, i) => (
            <span key={i} className={i + 1 === chain.step ? 'font-bold text-slate-700 dark:text-slate-200' : i + 1 < chain.step ? 'line-through' : ''}>
              {i > 0 && ' → '}{s.label}
            </span>
          ))}
        </span>
      )}
    </div>
  );
};

export default ApprovalChainBadge;
