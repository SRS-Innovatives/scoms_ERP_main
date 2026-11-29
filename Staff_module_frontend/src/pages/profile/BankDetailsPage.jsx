import React, { useState, useEffect } from 'react';
import { CreditCard, Lock, Edit3, Save, Loader2, Eye, EyeOff } from 'lucide-react';
import apiCall from '../../services/api';
import { useNotification } from '../../context/NotificationContext';
import profileService from '../../services/profileService';
import ErrorState from '../../components/common/ErrorState';

const emptyForm = { bankAccountName: '', bankName: '', bankAccountNumber: '', bankIfscCode: '', panNumber: '' };

export const BankDetailsPage = () => {
  const { success, error: showError } = useNotification();
  const [details, setDetails] = useState(emptyForm);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  // account number / PAN come masked (•••• 1234); the full values load only when asked (recorded in the audit log)
  const [full, setFull] = useState(null);
  const [revealing, setRevealing] = useState(false);
  const loadFull = async () => {
    setRevealing(true);
    try {
      const r = await apiCall('/profile/me/bank');
      const d = { bankAccountName: r.data.bankAccountName || '', bankName: r.data.bankName || '', bankAccountNumber: r.data.bankAccountNumber || '', bankIfscCode: r.data.bankIfscCode || '', panNumber: r.data.panNumber || '' };
      setFull(d);
      return d;
    } catch (err) {
      showError(err.message || 'Could not load your bank details', 'Load Failed');
      return null;
    } finally {
      setRevealing(false);
    }
  };
  const startEdit = async () => {
    const d = full || await loadFull();
    if (!d) return;
    setForm(d);
    setEditing(true);
  };
  const shown = full || details;

  const fetchAll = () => {
    setLoading(true);
    setError(false);
    profileService.getMyProfile()
      .then((res) => {
        const d = {
          bankAccountName: res.data.bankAccountName || '',
          bankName: res.data.bankName || '',
          bankAccountNumber: res.data.bankAccountNumber || '',
          bankIfscCode: res.data.bankIfscCode || '',
          panNumber: res.data.panNumber || '',
        };
        setDetails(d);
        setForm(d);
      })
      .catch((err) => { showError(err.message || 'Failed to load bank details', 'Load Failed'); setError(true); })
      .finally(() => setLoading(false));
  };

  useEffect(fetchAll, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await profileService.updateMyProfile(form);
      success('Bank details updated successfully!', 'Saved');
      setEditing(false);
      setFull(null);
      fetchAll();
    } catch (err) {
      showError(err.message || 'Failed to update bank details', 'Save Failed');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;
  }

  if (error) {
    return <ErrorState onRetry={fetchAll} />;
  }

  return (
    <div className="glass-card p-6 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-2xl">
      <div className="flex items-center justify-between mb-4 border-b border-slate-200 dark:border-slate-800 pb-3">
        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <CreditCard className="w-5 h-5 text-success-500" /> Salary Account & Bank Info
        </h3>
        {!editing ? (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => (full ? setFull(null) : loadFull())} disabled={revealing} className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
              {revealing ? <Loader2 className="w-3 h-3 animate-spin" /> : full ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />} {full ? 'Hide' : 'Show full'}
            </button>
            <button onClick={startEdit} disabled={revealing} className="flex items-center gap-1 text-[11px] font-semibold text-brand-600 dark:text-brand-400 bg-brand-50 dark:bg-brand-950/60 px-2.5 py-1 rounded-lg border border-brand-200 dark:border-brand-800">
              <Edit3 className="w-3 h-3" /> Edit
            </button>
          </div>
        ) : (
          <span className="flex items-center gap-1 text-[11px] font-semibold text-success-600 dark:text-success-400 bg-success-50 dark:bg-success-950/60 px-2.5 py-1 rounded-lg border border-success-200 dark:border-success-800">
            <Lock className="w-3 h-3" /> Only you can see this
          </span>
        )}
      </div>

      {editing ? (
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <input placeholder="Account Holder Name" value={form.bankAccountName} onChange={(e) => setForm({ ...form, bankAccountName: e.target.value })} className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl" />
          <input placeholder="Bank Name" value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl" />
          <input placeholder="Account Number" value={form.bankAccountNumber} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono" />
          <input placeholder="IFSC Code" value={form.bankIfscCode} onChange={(e) => setForm({ ...form, bankIfscCode: e.target.value.toUpperCase() })} className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono" />
          <input placeholder="PAN Number" value={form.panNumber} onChange={(e) => setForm({ ...form, panNumber: e.target.value.toUpperCase() })} className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setEditing(false); setForm(details); }} className="px-4 py-2 text-slate-600 dark:text-slate-300 font-semibold">Cancel</button>
            <button type="submit" disabled={saving} className="flex items-center gap-1.5 px-5 py-2 bg-brand-600 text-white rounded-xl font-bold disabled:opacity-50"><Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save'}</button>
          </div>
        </form>
      ) : (
        <div className="space-y-3 text-xs">
          <p className="text-[11px] text-slate-400">Your account number and PAN are stored encrypted and shown masked. Showing them in full is recorded.</p>
          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl flex justify-between"><span className="text-slate-500">Account Holder Name</span><span className="font-bold text-slate-900 dark:text-slate-100">{shown.bankAccountName || '—'}</span></div>
          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl flex justify-between"><span className="text-slate-500">Bank Name</span><span className="font-bold text-slate-900 dark:text-slate-100">{shown.bankName || '—'}</span></div>
          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl flex justify-between"><span className="text-slate-500">Account Number</span><span className="font-mono font-bold text-slate-900 dark:text-slate-100">{shown.bankAccountNumber || '—'}</span></div>
          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl flex justify-between"><span className="text-slate-500">IFSC Code</span><span className="font-mono font-bold text-slate-900 dark:text-slate-100">{shown.bankIfscCode || '—'}</span></div>
          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl flex justify-between"><span className="text-slate-500">PAN Number</span><span className="font-mono font-bold text-slate-900 dark:text-slate-100">{shown.panNumber || '—'}</span></div>
        </div>
      )}
    </div>
  );
};

export default BankDetailsPage;
