import React, { useState, useEffect } from 'react';
import FormSection from '../../components/common/FormSection';
import ReceiptTemplate from '../../components/print/ReceiptTemplate';
import { useNotification } from '../../context/NotificationContext';
import { Search, CreditCard, CheckCircle2, Loader2, Printer } from 'lucide-react';
import feeEngineService from '../../services/feeEngineService';
import studentService from '../../services/studentService';
import { useAcademic } from '../../context/InstitutionContext';
import feePolicyService from '../../services/feePolicyService';
import StudentFeeStatusPanel from '../../components/fee/StudentFeeStatusPanel';
import RecalcStudentFees from '../../components/fee/RecalcStudentFees';

const PAYMENT_MODES = ['CASH', 'UPI_MANUAL', 'ONLINE_CARD', 'BANK_TRANSFER', 'CHEQUE', 'DD'];

export const FeeCollectionV2Page = () => {
  const academic = useAcademic();
  const { notifySuccess, notifyError } = useNotification();
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [matches, setMatches] = useState([]); // several students matched the search
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [items, setItems] = useState([]); // flattened StudentFeeItem rows, each carrying its parent structure name
  const [payingMap, setPayingMap] = useState({});
  const [paymentMode, setPaymentMode] = useState('CASH');
  const [txnRef, setTxnRef] = useState('');
  const [remarks, setRemarks] = useState('');
  const [collecting, setCollecting] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [reprinting, setReprinting] = useState(false);
  // Fee Policy: late fee paid with the fee (FIRST / LAST), and the admin's override reason
  const [policy, setPolicy] = useState(null);
  const [lateByAssignment, setLateByAssignment] = useState({});
  const [lateFeeAmount, setLateFeeAmount] = useState('');
  const [override, setOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [statusKey, setStatusKey] = useState(0);
  useEffect(() => { feePolicyService.getPolicy().then((r) => setPolicy(r.data.policy)).catch(() => {}); }, []);

  const loadItems = async (studentId) => {
    const res = await feeEngineService.getStudentFeeItems(studentId);
    const late = {};
    (res.data || []).forEach((a) => { late[a.id] = { due: a.lateFee?.due || 0, name: a.feeStructure?.name }; });
    setLateByAssignment(late);
    setStatusKey((k) => k + 1);
    const flattened = (res.data || []).flatMap((assignment) =>
      (assignment.items || [])
        .filter((item) => item.dueAmount > 0)
        .map((item) => ({ ...item, structureName: assignment.feeStructure?.name }))
    );
    setItems(flattened);
    const initial = {};
    flattened.forEach((item) => { initial[item.id] = item.dueAmount; });
    setPayingMap(initial);
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    setSearching(true);
    setReceipt(null);
    try {
      const res = await studentService.getAll({ search: searchQuery.trim(), page: 1, limit: 20 });
      const list = res.data || [];
      const q = searchQuery.trim().toLowerCase();
      const exact = list.filter((s) => [s.admissionNumber, s.rollNumber].some((v) => v && String(v).toLowerCase() === q));
      const found = exact.length === 1 ? exact[0] : list.length === 1 ? list[0] : null;
      if (!list.length) {
        notifyError('No student found for that roll number / name.');
        setSelectedStudent(null);
        setMatches([]);
        return;
      }
      if (!found) {
        // several students match (e.g. two with the same name) — let the cashier choose
        setSelectedStudent(null);
        setMatches(list);
        return;
      }
      await pickStudent(found);
    } catch (error) {
      notifyError(`Search failed: ${error.message}`);
    } finally {
      setSearching(false);
    }
  };

  const pickStudent = async (found) => {
    setMatches([]);
    try {
      setSelectedStudent(found);
      await loadItems(found.id);
    } catch (error) {
      notifyError(`Failed to load fees: ${error.message}`);
    }
  };

  // the fee this payment is for (one fee per payment) and its late fee
  const payingItems = items.filter((item) => Number(payingMap[item.id]) > 0);
  const payingAssignment = payingItems[0]?.studentFeeAssignmentId;
  const lateDue = payingAssignment ? lateByAssignment[payingAssignment]?.due || 0 : 0;
  const lateWithFee = policy && policy.lateFeeOrder !== 'SEPARATE' && lateDue > 0;
  useEffect(() => { setLateFeeAmount(lateWithFee && policy.lateFeeOrder === 'FIRST' ? String(lateDue) : ''); }, [lateWithFee, lateDue, policy]);

  const totalPaying = items.reduce((acc, item) => acc + Number(payingMap[item.id] || 0), 0);
  const totalBalanceLeft = items.reduce((acc, item) => acc + Math.max(0, item.dueAmount - Number(payingMap[item.id] || 0)), 0);

  const handleCollect = async (e) => {
    e.preventDefault();
    const allocations = items
      .filter((item) => Number(payingMap[item.id]) > 0)
      .map((item) => ({ studentFeeItemId: item.id, amount: Number(payingMap[item.id]) }));
    if (allocations.length === 0) return;
    setCollecting(true);
    try {
      const res = await feeEngineService.collectPayment({
        studentId: selectedStudent.id,
        allocations,
        paymentMode,
        transactionReference: txnRef,
        remarks,
        ...(lateWithFee && Number(lateFeeAmount) > 0 && { lateFeeAmount: Number(lateFeeAmount) }),
        ...(override && overrideReason.trim() && { overrideReason: overrideReason.trim() }),
      });
      if (res.data.lateFeeReceipt) notifySuccess(`Late fee ₹${res.data.lateFeePaid} collected — receipt ${res.data.lateFeeReceipt}`);
      setOverride(false);
      setOverrideReason('');
      const { receipt: receiptRow, allocations: paidAllocations } = res.data;
      notifySuccess(`Collected ₹${totalPaying.toLocaleString()} from ${selectedStudent.firstName} ${selectedStudent.lastName}! Receipt generated.`, 'Fee Collected');
      setReceipt({
        id: receiptRow.id,
        receiptNo: receiptRow.receiptNumber,
        date: new Date().toISOString().split('T')[0],
        studentName: `${selectedStudent.firstName} ${selectedStudent.lastName}`,
        rollNo: selectedStudent.rollNumber,
        regNo: selectedStudent.admissionNumber,
        course: selectedStudent.course?.name || '',
        academicYear: '',
        semester: selectedStudent.section?.name || '',
        items: paidAllocations.map((a) => ({ name: a.feeHeadName, amount: Number(a.amount) })),
        totalAmount: totalPaying,
        amountInWords: `${totalPaying.toLocaleString()} Rupees Only`,
        paymentMode,
        transactionId: txnRef || receiptRow.receiptNumber,
        collectedBy: 'Fee Counter',
      });
      await loadItems(selectedStudent.id);
    } catch (error) {
      notifyError(`Failed to collect fee: ${error.message}`);
    } finally {
      setCollecting(false);
    }
  };

  const handleReprint = async () => {
    if (!receipt?.id) return;
    setReprinting(true);
    try {
      await feeEngineService.reprintReceipt(receipt.id);
      notifySuccess('Receipt reprint logged.');
      window.print();
    } catch (error) {
      notifyError(`Reprint failed: ${error.message}`);
    } finally {
      setReprinting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Fee Collection (Dynamic Engine)</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Collect against per-head fee items from a published, assigned Fee Structure — supports partial, multi-head payments in one receipt</p>
      </div>

      <div className="flex gap-3 p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs glass-card">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            placeholder="Enter Student Roll No, Admission No, or Name..."
            className="w-full pl-9 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>
        <button onClick={handleSearch} disabled={searching} className="px-6 py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold shadow-md disabled:opacity-50">
          {searching ? 'Searching...' : 'Search Student'}
        </button>
      </div>

      {matches.length > 0 && !selectedStudent && (
        <div className="bg-white dark:bg-slate-900 border border-warning-200 dark:border-warning-800 rounded-2xl p-4 text-xs">
          <p className="font-bold text-warning-800 dark:text-warning-300 mb-2">
            {matches.length === 20 ? 'More than 20' : matches.length} students match "{searchQuery.trim()}" — choose the right one{matches.length === 20 ? ', or type the roll / admission number' : ''}:
          </p>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {matches.map((s) => (
              <button key={s.id} type="button" onClick={() => pickStudent(s)} className="w-full text-left py-2 px-2 rounded-lg hover:bg-brand-50 dark:hover:bg-slate-800 flex flex-wrap items-center gap-x-3">
                <span className="font-bold text-slate-900 dark:text-white">{s.firstName} {s.lastName}</span>
                <span className="font-mono text-slate-500">Roll {s.rollNumber || '—'} · Adm {s.admissionNumber}</span>
                <span className="text-slate-400">{[s.course?.name, s.section?.semester?.name, s.section?.name].filter(Boolean).join(' / ')}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {selectedStudent && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div>
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">{selectedStudent.firstName} {selectedStudent.lastName}</h3>
            <p className="font-mono text-brand-600 dark:text-brand-400 font-semibold">Roll: {selectedStudent.rollNumber} | Adm: {selectedStudent.admissionNumber}</p>
            <p className="text-slate-500">{selectedStudent.course?.name}</p>
          </div>
          <div>
            <p className="text-slate-400 font-semibold">{academic.label('section')}</p>
            <p className="font-semibold text-slate-800 dark:text-slate-200">{selectedStudent.section?.name || '—'}</p>
          </div>
          <div>
            <p className="text-slate-400 font-semibold">Pending Fee Items</p>
            <p className="font-bold text-danger-600">{items.length}</p>
          </div>
        </div>
      )}

      {selectedStudent && (
        <div className="flex justify-end">
          <RecalcStudentFees studentId={selectedStudent.id} onChanged={() => loadItems(selectedStudent.id)} />
        </div>
      )}
      {selectedStudent && <StudentFeeStatusPanel studentId={selectedStudent.id} refreshKey={statusKey} onChanged={() => loadItems(selectedStudent.id)} />}

      {selectedStudent && items.length > 0 && (
        <form onSubmit={handleCollect} className="space-y-6">
          <FormSection title="Fee Head Breakdown & Collecting Amount">
            <table className="w-full text-xs text-left mb-4 border border-slate-200 dark:border-slate-800">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800 border-b font-bold uppercase text-[10px] text-slate-600 dark:text-slate-300">
                  <th className="p-3 border-r">Fee Structure</th>
                  <th className="p-3 border-r">Fee Head</th>
                  <th className="p-3 border-r text-right">Already Paid (₹)</th>
                  <th className="p-3 border-r text-right">Balance Due (₹)</th>
                  <th className="p-3 text-right w-40">Amount Paying Now (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="p-3 text-slate-500 border-r">{item.structureName}</td>
                    <td className="p-3 font-semibold text-slate-900 dark:text-white border-r">{item.feeHeadName}</td>
                    <td className="p-3 text-right font-mono text-success-600 font-semibold border-r">₹{item.paidAmount.toLocaleString()}</td>
                    <td className="p-3 text-right font-mono text-danger-600 font-semibold border-r">₹{item.dueAmount.toLocaleString()}</td>
                    <td className="p-3 text-right">
                      <input
                        type="number"
                        max={item.dueAmount}
                        min={0}
                        value={payingMap[item.id] ?? ''}
                        onChange={(e) => setPayingMap((prev) => ({ ...prev, [item.id]: e.target.value }))}
                        className="w-full p-2 bg-slate-50 dark:bg-slate-800 border rounded font-mono font-bold text-right text-xs"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="p-4 bg-brand-50 dark:bg-brand-950/60 rounded-xl border border-brand-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
              <div>
                <p className="text-slate-500">Total Paying Amount Now:</p>
                <p className="text-2xl font-black font-mono text-brand-900 dark:text-brand-200">₹{totalPaying.toLocaleString()}</p>
              </div>
              <div className="text-right">
                <p className="text-slate-500">Remaining Outstanding Balance After Payment:</p>
                <p className={`text-lg font-bold font-mono ${totalBalanceLeft > 0 ? 'text-danger-600' : 'text-success-600'}`}>₹{totalBalanceLeft.toLocaleString()}</p>
              </div>
            </div>
          </FormSection>

          <FormSection title="Select Payment Mode & Transaction Reference" icon={CreditCard}>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 mb-4">
              {PAYMENT_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPaymentMode(mode)}
                  className={`p-3 rounded-xl border text-xs font-bold transition-all text-center ${
                    paymentMode === mode ? 'bg-brand-600 text-white border-brand-600 shadow-md' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {mode.replace('_', ' ')}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Transaction Ref / Cheque / DD No</label>
                <input type="text" value={txnRef} onChange={(e) => setTxnRef(e.target.value)} placeholder="e.g. UPI/8492019482" className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono font-medium" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Accounts Remarks / Note</label>
                <input type="text" value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Remarks..." className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium" />
              </div>
            </div>
          </FormSection>

          {(lateWithFee || policy) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {lateWithFee && (
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Late fee paying now (due ₹{lateDue.toLocaleString()}{policy.lateFeeOrder === 'FIRST' ? ' — your policy collects it first' : ' — only once the fee is fully paid'})
                  <input type="number" min="0" max={lateDue} value={lateFeeAmount} onChange={(e) => setLateFeeAmount(e.target.value)} className="mt-1 w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono" />
                </label>
              )}
              <div>
                <label className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
                  <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} className="w-4 h-4 rounded" />
                  Bypass the Fee Policy for this payment
                </label>
                {override && <input required value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} placeholder="Reason (recorded in the audit log)" className="mt-1 w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg" />}
              </div>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button type="submit" disabled={collecting || totalPaying <= 0} className="flex items-center gap-2 px-8 py-3 bg-success-600 hover:bg-success-700 text-white font-extrabold text-xs rounded-xl shadow-xl transition-all active:scale-95 disabled:opacity-50">
              {collecting ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />}
              <span>{collecting ? 'Processing...' : 'Process Payment & Generate Receipt'}</span>
            </button>
          </div>
        </form>
      )}

      {selectedStudent && items.length === 0 && !receipt && (
        <div className="p-8 text-center text-xs text-slate-500 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
          No pending dynamic-engine fee items for this student — either nothing is assigned yet, or everything is fully paid.
        </div>
      )}

      {receipt && (
        <div className="pt-6 border-t-2 border-dashed border-brand-300">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-success-600 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5" /> Official Fee Receipt Generated Successfully
            </h3>
            <button onClick={handleReprint} disabled={reprinting} className="flex items-center gap-2 px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-semibold disabled:opacity-50">
              <Printer className="w-3.5 h-3.5" /> {reprinting ? 'Logging...' : 'Reprint'}
            </button>
          </div>
          <ReceiptTemplate receiptData={receipt} />
        </div>
      )}
    </div>
  );
};

export default FeeCollectionV2Page;
