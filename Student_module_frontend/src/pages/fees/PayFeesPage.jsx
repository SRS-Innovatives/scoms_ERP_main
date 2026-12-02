import React, { useState, useEffect, useCallback, useRef } from 'react';
import PageHeader from '../../components/common/PageHeader';
import { useNotification } from '../../context/NotificationContext';
import { Loader2, ShieldAlert, ShieldCheck, Wallet, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import feeService from '../../services/feeService';
import { useStudentAuth } from '../../context/StudentAuthContext';
import { useInstitution } from '../../context/InstitutionContext';
import ErrorState from '../../components/common/ErrorState';

/**
 * Online fee payment through the institution's OWN gateway (set up by the Super Admin):
 *   Razorpay → its pop-up on this page; PhonePe / Paytm → their secure payment page, then back here
 *   with ?payment=<id>, where the result is asked from the server (which asks the gateway itself).
 * A test payment (no gateway, development servers only) is confirmed straight away.
 */

// Lazily loads Razorpay's Checkout widget script exactly once, however many times a
// student opens this page — only needed when the institution's gateway is Razorpay.
let razorpayScriptPromise = null;
const loadRazorpayScript = () => {
  if (window.Razorpay) return Promise.resolve(true);
  if (razorpayScriptPromise) return razorpayScriptPromise;
  razorpayScriptPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
  return razorpayScriptPromise;
};

/** What to pre-fill: the full amount payable (fee + late fee when the policy collects it with the fee). */
const defaultAmount = (a, status) => {
  const r = status?.fees?.find((f) => f.assignmentId === a.id);
  return r ? r.maxAmount : a.dueAmount;
};

export const PayFeesPage = () => {
  const { success, error: showError } = useNotification();
  const navigate = useNavigate();
  const { student } = useStudentAuth();
  const { institution } = useInstitution();
  const [assignments, setAssignments] = useState([]);
  const [assignmentId, setAssignmentId] = useState('');
  const [amount, setAmount] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  // { state: 'checking' | 'PAID' | 'PENDING' | 'FAILED' | 'EXPIRED', message, receipt } — 'checking' straight away when back from the gateway
  const [returned, setReturned] = useState(() => (searchParams.get('payment') ? { state: 'checking' } : null));
  const pollRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [status, setStatus] = useState(null); // Fee Policy: accepted amounts, credit, holds

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    Promise.all([feeService.getFees(), feeService.getFeeStatus().catch(() => ({ data: null }))])
      .then(([res, st]) => {
        const due = (res.data || []).filter((a) => a.dueAmount > 0);
        setAssignments(due);
        setStatus(st.data);
        if (due.length > 0) {
          // start on a fee that can be paid now (not one blocked by previous-year dues)
          const blocked = new Set((st.data?.fees || []).filter((f) => f.payable === false).map((f) => f.assignmentId));
          const first = due.find((a) => !blocked.has(a.id)) || due[0];
          setAssignmentId(first.id);
          setAmount(String(defaultAmount(first, st.data)));
        }
      })
      .catch((err) => { showError(err.message || 'Failed to load fee dues', 'Load Failed'); setError(true); })
      .finally(() => setLoading(false));
  }, [showError]);

  useEffect(() => { load(); }, [load]);

  // back from PhonePe / Paytm: ?payment=<id> — ask the server (it asks the gateway) a few times while waiting
  const returnedId = searchParams.get('payment');
  useEffect(() => {
    if (!returnedId) return undefined;
    let cancelled = false;
    pollRef.current = 0;
    const check = async () => {
      try {
        const r = await feeService.getPaymentOrder(returnedId);
        if (cancelled) return;
        const st = r.data.status;
        if (st === 'PAID') {
          setReturned({ state: 'PAID', receipt: r.data.receipt?.receiptNumber || r.data.order?.receiptNumber, amount: r.data.order?.amount });
          load();
          return;
        }
        if (st === 'CREATED' || st === 'PENDING') {
          pollRef.current += 1;
          if (pollRef.current < 8) { setReturned({ state: 'checking' }); setTimeout(check, 4000); return; }
          setReturned({ state: 'PENDING', message: r.message });
          return;
        }
        setReturned({ state: st, message: r.data.order?.failureReason || r.message });
      } catch (err) {
        if (!cancelled) setReturned({ state: 'FAILED', message: err.message });
      }
    };
    check();
    return () => { cancelled = true; };
  }, [returnedId, load]);
  const dismissReturned = () => { setReturned(null); searchParams.delete('payment'); searchParams.delete('status'); setSearchParams(searchParams, { replace: true }); };

  const gw = status?.gateway || null; // the institution's own gateway: { ready, provider, label, environment, simulated }
  const selected = assignments.find((a) => a.id === assignmentId);
  const rules = status?.fees?.find((f) => f.assignmentId === assignmentId) || null;
  const maxAmount = rules ? rules.maxAmount : selected?.dueAmount || 0;
  const n = Number(amount || 0);
  const prevDues = rules?.previousYearDues || null; // Fee Policy → previous year dues
  const blockedByPrevious = prevDues?.mode === 'BLOCK';
  const adjustedToPrevious = prevDues?.mode === 'AUTO_ADJUST' ? Math.min(n, prevDues.total) : 0;
  const amountProblem = !n || n <= 0 ? 'Enter an amount'
    : rules?.allowedAmounts && !rules.allowedAmounts.some((x) => Math.abs(x - n) < 0.01) && n < maxAmount ? 'Choose one of the amounts above'
      : rules?.minimumAmount > 0 && n < rules.minimumAmount ? `The minimum payment is ₹${rules.minimumAmount.toLocaleString()}`
        : n > maxAmount + 0.009 && !rules?.extraAllowed ? `You can pay at most ₹${maxAmount.toLocaleString()}` : null;

  const handleAssignmentChange = (id) => {
    setAssignmentId(id);
    const a = assignments.find((x) => x.id === id);
    if (a) setAmount(String(defaultAmount(a, status)));
  };

  // paymentOrderId: the server's record of this payment (who, which fee, how much) — it credits that amount,
  // and only after the gateway's own API confirms the payment
  const finishPayment = async ({ paymentOrderId, razorpayOrderId, razorpayPaymentId, razorpaySignature }) => {
    try {
      const verifyRes = await feeService.verifyPayment({
        studentFeeAssignmentId: assignmentId,
        paymentOrderId,
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
      });
      if (verifyRes.data.pending) {
        success('Your payment is being confirmed by the gateway. The receipt appears here in a few minutes.', 'Payment received — confirming');
        setReturned({ state: 'checking' });
        setSearchParams({ payment: paymentOrderId }, { replace: true });
        return;
      }
      const prev = verifyRes.data.previousDuesPayments || [];
      const prevText = prev.length ? ` (₹${prev.reduce((t, p) => t + p.amount, 0).toLocaleString()} went to previous year dues — ${prev.length + (verifyRes.data.split?.fee > 0 ? 1 : 0)} receipts)` : '';
      success(`Payment of ₹${Number(amount).toLocaleString()} received — Receipt ${verifyRes.data.receipt.receiptNumber}${prevText}`, 'Fee Payment Successful');
      navigate('/student/fees/receipts');
    } catch (err) {
      showError(err.message || 'Payment failed', 'Payment Failed');
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePay = async () => {
    if (!assignmentId || !amount) return;
    setIsProcessing(true);
    try {
      // PhonePe / Paytm bring the payer back to this very page with ?payment=<id>
      const returnUrl = `${window.location.origin}${window.location.pathname}`;
      const initRes = await feeService.initiatePayment({ studentFeeAssignmentId: assignmentId, amount: Number(amount), returnUrl });
      const order = initRes.data;
      const checkout = order.checkout || {};

      if (checkout.type === 'REDIRECT') {
        // the gateway's own secure payment page (UPI apps, cards, net banking are chosen there)
        window.location.assign(checkout.url);
        return;
      }

      if (checkout.type === 'RAZORPAY') {
        // the institution's own Razorpay account: open its Checkout widget on the order just created
        const scriptLoaded = await loadRazorpayScript();
        if (!scriptLoaded || !window.Razorpay) {
          showError('Could not load the payment gateway. Check your connection and try again.', 'Payment Unavailable');
          setIsProcessing(false);
          return;
        }

        const razorpay = new window.Razorpay({
          key: checkout.key,
          amount: Math.round(Number(order.amount) * 100),
          currency: order.currency || 'INR',
          name: institution?.name || 'Fee Payment',
          description: selected?.feeStructure?.name || 'Fee Payment',
          order_id: checkout.orderId,
          prefill: {
            name: student?.name || undefined,
            email: student?.email || undefined,
            contact: student?.phone || undefined,
          },
          theme: { color: '#4f46e5' },
          handler: (response) => {
            finishPayment({
              paymentOrderId: order.paymentOrderId,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
          },
          modal: {
            ondismiss: () => setIsProcessing(false),
          },
        });
        razorpay.on('payment.failed', (resp) => {
          showError(resp.error?.description || 'Payment failed at the gateway', 'Payment Failed');
          setIsProcessing(false);
        });
        razorpay.open();
        return;
      }

      // Test payment (no gateway — development servers only): the server already made a
      // payment id + signature only it can make, so confirm straight away.
      await finishPayment({
        paymentOrderId: order.paymentOrderId,
        razorpayOrderId: checkout.orderId,
        razorpayPaymentId: checkout.paymentId,
        razorpaySignature: checkout.signature,
      });
    } catch (err) {
      showError(err.message || 'Payment failed', 'Payment Failed');
      setIsProcessing(false);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;
  }

  if (error) {
    return <ErrorState onRetry={load} />;
  }

  return (
    <div className="space-y-6 max-w-2xl mx-auto">
      <PageHeader title="Online Fee Payment" subtitle={gw?.ready && !gw.simulated ? `Secure checkout — ${gw.label}${gw.environment === 'TEST' ? ' (test mode)' : ''}` : 'Pay your fees online'} />

      {returned && (
        <div className={`p-4 rounded-2xl border text-xs flex items-start gap-3 ${returned.state === 'PAID' ? 'border-success-200 dark:border-success-900 bg-success-50 dark:bg-success-950/40 text-success-800 dark:text-success-200' : returned.state === 'checking' || returned.state === 'PENDING' ? 'border-warning-200 dark:border-warning-900 bg-warning-50 dark:bg-warning-950/40 text-warning-800 dark:text-warning-200' : 'border-danger-200 dark:border-danger-900 bg-danger-50 dark:bg-danger-950/40 text-danger-800 dark:text-danger-200'}`}>
          {returned.state === 'PAID' ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : returned.state === 'checking' ? <Loader2 className="w-5 h-5 shrink-0 animate-spin" /> : returned.state === 'PENDING' ? <Clock className="w-5 h-5 shrink-0" /> : <XCircle className="w-5 h-5 shrink-0" />}
          <div className="flex-1 space-y-1">
            {returned.state === 'checking' && <p className="font-bold">Confirming your payment with the gateway…</p>}
            {returned.state === 'PAID' && <p className="font-bold">Payment received{returned.amount ? ` — ₹${Number(returned.amount).toLocaleString('en-IN')}` : ''}{returned.receipt ? `. Receipt ${returned.receipt}` : ''}.</p>}
            {returned.state === 'PENDING' && <p className="font-bold">Not confirmed yet. If money was taken from your account it is recorded automatically within a few minutes — please do not pay again.</p>}
            {(returned.state === 'FAILED' || returned.state === 'EXPIRED') && <p className="font-bold">The payment did not go through{returned.message ? ` — ${returned.message}` : ''}. If money was taken, your bank returns it automatically.</p>}
            <div className="flex gap-2 pt-1">
              {returned.state === 'PAID' && <button type="button" onClick={() => navigate('/student/fees/receipts')} className="px-3 py-1.5 rounded-xl bg-success-600 text-white font-bold">View receipts</button>}
              {returned.state !== 'checking' && <button type="button" onClick={dismissReturned} className="px-3 py-1.5 rounded-xl border border-current font-bold">Close</button>}
            </div>
          </div>
        </div>
      )}

      {status?.onlinePaymentsEnabled === false && (
        <div className="p-4 rounded-2xl border border-warning-200 dark:border-warning-900 bg-warning-50 dark:bg-warning-950/40 text-xs text-warning-800 dark:text-warning-200">
          {gw && !gw.ready ? (gw.message || 'Online payment is not set up for your institution yet. Please pay at the fee office.') : 'Online payments are switched off right now. Please pay at the fee office.'}
        </div>
      )}
      {status?.holds?.blocked?.length > 0 && (
        <div className="p-4 rounded-2xl border border-danger-200 dark:border-danger-900 bg-danger-50 dark:bg-danger-950/40 text-xs text-danger-800 dark:text-danger-200 flex gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>Your {status.holds.blocked.map((b) => b.label).join(', ')} {status.holds.blocked.length > 1 ? 'are' : 'is'} on hold for unpaid fees. Paying ₹{status.holds.amountToClear.toLocaleString()} releases {status.holds.blocked.length > 1 ? 'them' : 'it'}.</span>
        </div>
      )}
      {status?.credit?.balance > 0 && (
        <div className="p-4 rounded-2xl border border-success-200 dark:border-success-900 bg-success-50 dark:bg-success-950/30 text-xs text-success-800 dark:text-success-200 flex gap-2">
          <Wallet className="w-4 h-4 shrink-0" />
          <span>You have ₹{status.credit.balance.toLocaleString()} fee credit. {status.credit.autoUse ? 'It is used on your dues automatically.' : 'The fee office can use it towards your dues.'}</span>
        </div>
      )}

      {assignments.length === 0 ? (
        <div className="glass-card p-8 rounded-3xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
          No pending fee dues. You're all caught up!
        </div>
      ) : (
        <div className="glass-card p-6 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-6">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">Fee to Pay</label>
            <select
              value={assignmentId}
              onChange={(e) => handleAssignmentChange(e.target.value)}
              className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold"
            >
              {assignments.map((a) => (
                <option key={a.id} value={a.id}>{a.feeStructure?.name} — Due ₹{a.dueAmount.toLocaleString()}</option>
              ))}
            </select>
          </div>

          <div className="p-4 bg-brand-50 dark:bg-brand-950/40 rounded-2xl flex justify-between items-center text-xs">
            <div className="flex-1">
              <p className="text-slate-500 mb-1">Amount to Pay:</p>
              <input
                type="number"
                min="1"
                max={rules?.extraAllowed ? undefined : maxAmount}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="text-2xl font-black text-brand-600 bg-transparent border-b-2 border-brand-300 focus:outline-none w-40"
              />
            </div>
            {selected && (
              <span className="px-3 py-1 bg-warning-100 dark:bg-warning-950 text-warning-800 font-bold rounded-xl text-xs whitespace-nowrap">
                Due {new Date(selected.feeStructure?.dueDate).toLocaleDateString('en-IN')}
              </span>
            )}
          </div>

          {blockedByPrevious && (
            <div className="p-4 rounded-2xl border border-danger-200 dark:border-danger-900 bg-danger-50 dark:bg-danger-950/40 text-xs text-danger-800 dark:text-danger-200 space-y-2">
              <p className="flex gap-2 font-semibold"><ShieldAlert className="w-4 h-4 shrink-0" /> {prevDues.message}.</p>
              <ul className="pl-6 list-disc">
                {prevDues.fees.map((f) => <li key={f.assignmentId}>{f.feeName} ({f.yearName}) — ₹{f.dueAmount.toLocaleString()} due</li>)}
              </ul>
              {assignments.some((a) => a.id === prevDues.fees[0]?.assignmentId) && (
                <button type="button" onClick={() => handleAssignmentChange(prevDues.fees[0].assignmentId)} className="px-3 py-1.5 rounded-xl bg-danger-600 hover:bg-danger-700 text-white font-bold">
                  Pay previous dues ({prevDues.fees[0].yearName})
                </button>
              )}
            </div>
          )}
          {prevDues?.mode === 'AUTO_ADJUST' && (
            <div className="p-4 rounded-2xl border border-warning-200 dark:border-warning-900 bg-warning-50 dark:bg-warning-950/40 text-xs text-warning-800 dark:text-warning-200">
              You have previous year dues of ₹{prevDues.total.toLocaleString()} ({prevDues.years.join(', ')}). Your payment clears them first
              {adjustedToPrevious > 0 ? ` — ₹${adjustedToPrevious.toLocaleString()} goes to them${n > prevDues.total ? ` and ₹${(n - prevDues.total).toLocaleString()} to this fee` : ''}` : ''}. You get a receipt for each.
            </div>
          )}

          {rules && (
            <div className="space-y-2 text-xs">
              {rules.allowedAmounts && (
                <div>
                  <p className="text-slate-500 mb-1">Your institution accepts whole instalments online:</p>
                  <div className="flex flex-wrap gap-2">
                    {rules.allowedAmounts.map((x, i) => (
                      <button key={x} type="button" onClick={() => setAmount(String(x))} className={`px-3 py-1.5 rounded-xl border font-bold ${Math.abs(x - n) < 0.01 ? 'bg-brand-600 text-white border-brand-600' : 'border-slate-200 dark:border-slate-700'}`}>
                        ₹{x.toLocaleString()} {rules.allowedAmounts.length > 1 ? `(${i + 1} instalment${i ? 's' : ''})` : ''}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {rules.minimumAmount > 0 && <p className="text-slate-500">Minimum payment: ₹{rules.minimumAmount.toLocaleString()}</p>}
              {rules.lateFeeIncluded && rules.lateFeeDue > 0 && <p className="text-warning-700 dark:text-warning-400">Includes a late fee of ₹{rules.lateFeeDue.toLocaleString()} ({rules.lateFeeOrder === 'FIRST' ? 'paid first' : 'paid after the fee'}).</p>}
              {!rules.lateFeeIncluded && rules.lateFeeDue > 0 && <p className="text-warning-700 dark:text-warning-400">A late fee of ₹{rules.lateFeeDue.toLocaleString()} is payable at the fee office.</p>}
              {rules.extraAllowed && <p className="text-slate-500">Anything you pay above the amount due is kept as fee credit.</p>}
              {amountProblem && n > 0 && <p className="text-danger-600 font-semibold">{amountProblem}</p>}
            </div>
          )}

          {gw?.ready && (
            <p className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 text-success-600" />
              {gw.simulated
                ? 'Test payment — this server is not connected to a payment gateway, so no money is taken.'
                : `You pay on ${gw.label}'s secure ${gw.provider === 'RAZORPAY' ? 'window' : 'page'} — UPI apps (GPay, PhonePe, Paytm…), cards or net banking. Money goes directly to your institution, and your receipt appears here.`}
            </p>
          )}

          <button
            onClick={handlePay}
            disabled={isProcessing || !!amountProblem || blockedByPrevious || status?.onlinePaymentsEnabled === false}
            className="w-full py-3.5 font-bold text-white bg-success-600 hover:bg-success-700 rounded-2xl shadow-lg transition-all flex items-center justify-center gap-2 text-sm disabled:opacity-50"
          >
            {isProcessing ? 'Processing Payment...' : `Proceed & Pay ₹${Number(amount || 0).toLocaleString()}`}
          </button>
        </div>
      )}
    </div>
  );
};

export default PayFeesPage;
