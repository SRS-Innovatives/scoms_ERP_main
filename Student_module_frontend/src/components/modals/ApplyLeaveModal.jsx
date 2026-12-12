import React, { useState, useEffect, useMemo } from 'react';
import Modal from './Modal';
import FormInput from '../common/FormInput';
import Select from '../common/Select';
import FileUpload from '../common/FileUpload';
import { useNotification } from '../../context/NotificationContext';
import leaveService from '../../services/leaveService';
import { useAcademic } from '../../context/InstitutionContext';

/** local calendar date YYYY-MM-DD */
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const eachDay = (from, to) => {
  const out = [];
  for (let d = new Date(`${from}T00:00:00`), end = new Date(`${to}T00:00:00`); d <= end && out.length < 400; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) out.push(ymd(d));
  return out;
};
const pretty = (day) => new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

export const ApplyLeaveModal = ({ isOpen, onClose, onSubmitted }) => {
  const { success, error: showError } = useNotification();
  const academic = useAcademic();
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [leaveType, setLeaveType] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Sundays and the school's holidays: never a From day, and not counted as leave days
  const [offDays, setOffDays] = useState(new Map());

  useEffect(() => {
    if (!isOpen) return;
    leaveService.getLeaveTypes()
      .then((res) => {
        const types = res.data || [];
        setLeaveTypes(types);
        if (types.length > 0) setLeaveType(types[0].code);
      })
      .catch(() => {});
    const today = new Date();
    leaveService.getOffDays(ymd(today), ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 120)))
      .then((res) => setOffDays(new Map((res.data || []).map((d) => [d.date, d.label]))))
      .catch(() => {});
  }, [isOpen]);

  const fromOff = fromDate ? offDays.get(fromDate) : null;
  const span = useMemo(() => {
    if (!fromDate || !toDate || toDate < fromDate) return null;
    const all = eachDay(fromDate, toDate);
    const skipped = all.filter((d) => offDays.has(d));
    return { schoolDays: all.length - skipped.length, skipped };
  }, [fromDate, toDate, offDays]);
  const blocked = Boolean(fromOff) || (span && span.schoolDays === 0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await leaveService.apply({ type: leaveType, startDate: fromDate, endDate: toDate, reason });
      success(`Leave request submitted to your ${academic.label('classTeacher')} for approval.`, 'Leave Submitted');
      setFromDate('');
      setToDate('');
      setReason('');
      onSubmitted && onSubmitted();
      onClose();
    } catch (err) {
      showError(err.message || 'Failed to submit leave request', 'Submission Failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Apply Student Absence / Leave Request">
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <Select
          label="Leave Type"
          value={leaveType}
          onChange={setLeaveType}
          options={leaveTypes.map((t) => ({ value: t.code, label: t.label }))}
        />

        <div className="grid grid-cols-2 gap-4">
          <FormInput label="From Date" type="date" required value={fromDate} onChange={setFromDate} />
          <FormInput label="To Date" type="date" required value={toDate} onChange={setToDate} />
        </div>
        {fromOff ? (
          <p className="text-xs font-semibold text-danger-600">{pretty(fromDate)} is a holiday ({fromOff}) — pick a school day to start the leave.</p>
        ) : span ? (
          <p className={`text-xs ${span.schoolDays === 0 ? 'font-semibold text-danger-600' : 'text-slate-600 dark:text-slate-400'}`}>
            {span.schoolDays === 0
              ? 'These dates are all holidays — there is no school day to take leave from.'
              : <><span className="font-bold text-slate-900 dark:text-slate-100">{span.schoolDays} school day{span.schoolDays === 1 ? '' : 's'}</span>
                {span.skipped.length > 0 && <> · {span.skipped.map((d) => `${pretty(d)}${offDays.get(d) === 'Sunday' ? '' : ` (${offDays.get(d)})`}`).join(', ')} {span.skipped.length === 1 ? 'is a holiday' : 'are holidays'}, not counted</>}</>}
          </p>
        ) : null}

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Reason for Absence</label>
          <textarea
            rows={3}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Specify illness or OD event details..."
            className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border rounded-xl"
          ></textarea>
        </div>

        <FileUpload label="Doctor Certificate / OD Approval (not yet stored — describe it in the reason above)" />

        <div className="flex justify-end gap-2 pt-2 border-t">
          <button type="button" onClick={onClose} className="px-4 py-2 font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-xl">
            Cancel
          </button>
          <button type="submit" disabled={submitting || blocked} className="px-5 py-2 font-bold text-white bg-brand-600 hover:bg-brand-700 rounded-xl shadow-xs disabled:opacity-50">
            {submitting ? 'Submitting...' : 'Submit Leave Request'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default ApplyLeaveModal;
