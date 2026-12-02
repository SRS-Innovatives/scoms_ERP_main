import React, { useState, useEffect, useCallback } from 'react';
import FormSection from '../../components/common/FormSection';
import ErrorState from '../../components/common/ErrorState';
import { useNotification } from '../../context/NotificationContext';
import { AlertTriangle, BookOpen, CheckCircle, Loader2, ScanLine, X } from 'lucide-react';
import libraryService from '../../services/libraryService';
import StudentPicker from '../../components/common/StudentPicker';

export const IssueBookPage = () => {
  const { notifySuccess, notifyError } = useNotification();
  const [books, setBooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [bookId, setBookId] = useState('');
  const [studentId, setStudentId] = useState('');
  // a library card: its admission number typed, or scanned (a scanner types it and presses Enter)
  const [cardCode, setCardCode] = useState('');
  const [cardStudent, setCardStudent] = useState(null);
  const [lookingUp, setLookingUp] = useState(false);

  const fetchAll = useCallback(() => {
    setLoading(true);
    setError(false);
    Promise.all([libraryService.getBooks()])
      .then(([bookRes]) => {
        setBooks((bookRes.data || []).filter((b) => b.availableCopies > 0));
      })
      .catch((err) => { notifyError(`Failed to load setup data: ${err.message}`); setError(true); })
      .finally(() => setLoading(false));
  }, [notifyError]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const findByCard = async (e) => {
    e?.preventDefault();
    if (!cardCode.trim()) return;
    setLookingUp(true);
    try {
      const res = await libraryService.lookupCard(cardCode.trim());
      setCardStudent(res.data);
      setStudentId(res.data.studentId);
      setCardCode('');
    } catch (err) {
      notifyError(err.message);
    } finally {
      setLookingUp(false);
    }
  };
  const clearCard = () => { setCardStudent(null); setStudentId(''); };

  const handleIssue = async (e) => {
    e.preventDefault();
    if (!bookId || !studentId) return;
    setSubmitting(true);
    try {
      const res = await libraryService.issueBook({ bookId, studentId });
      notifySuccess(res.message, 'Book Issued');
      setBooks((prev) => prev.map((b) => (b.id === bookId ? { ...b, availableCopies: b.availableCopies - 1 } : b)).filter((b) => b.availableCopies > 0));
      setBookId('');
      setStudentId('');
      setCardStudent(null);
    } catch (error) {
      notifyError(`Failed to issue book: ${error.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;
  }

  if (error) {
    return <ErrorState onRetry={fetchAll} />;
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Library Book Issue Counter</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Issue library books to students (14-day lending period, ₹5/day overdue fine)</p>
      </div>

      <form onSubmit={findByCard} className="flex flex-wrap items-end gap-2 text-xs">
        <label className="flex flex-col gap-1 font-semibold">Library card (type or scan the admission number)
          <span className="relative">
            <ScanLine className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input value={cardCode} onChange={(e) => setCardCode(e.target.value)} placeholder="e.g. ADM/2025/00001" className="pl-8 pr-3 py-2.5 w-72 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-semibold" />
          </span>
        </label>
        <button type="submit" disabled={lookingUp || !cardCode.trim()} className="px-4 py-2.5 rounded-lg font-bold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 disabled:opacity-50">
          {lookingUp ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Find'}
        </button>
      </form>

      <form onSubmit={handleIssue}>
        <FormSection title="Book Issue Circulation Entry" icon={BookOpen}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold mb-1">Student *</label>
              {cardStudent ? (
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <div className="flex items-center gap-2.5">
                    {cardStudent.photo ? <img src={cardStudent.photo} alt="" className="w-9 h-9 rounded-full object-cover" /> : <span className="w-9 h-9 rounded-full bg-brand-100 text-brand-600 font-bold flex items-center justify-center">{cardStudent.name.charAt(0)}</span>}
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-slate-900 dark:text-white truncate">{cardStudent.name}</p>
                      <p className="text-[11px] text-slate-500 truncate">{cardStudent.admissionNumber}{cardStudent.className ? ` · ${cardStudent.className}` : ''} · {cardStudent.booksOut} book{cardStudent.booksOut === 1 ? '' : 's'} out</p>
                    </div>
                    <button type="button" onClick={clearCard} className="p-1 text-slate-400 hover:text-slate-700" aria-label="Choose another student"><X className="w-4 h-4" /></button>
                  </div>
                  {(!cardStudent.membership || cardStudent.membership.status !== 'ACTIVE' || cardStudent.studentStatus !== 'ACTIVE') && (
                    <p className="mt-2 flex items-start gap-1.5 text-[11px] font-semibold text-warning-700 dark:text-warning-300">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
                      {cardStudent.studentStatus !== 'ACTIVE' ? 'This student is not a current student.' : !cardStudent.membership ? 'Not a library member yet (Library → Library Members & Cards).' : `Library membership is ${cardStudent.membership.status.toLowerCase()}.`}
                    </p>
                  )}
                </div>
              ) : (
                <StudentPicker required value={studentId} onChange={(id) => setStudentId(id)} />
              )}
            </div>
            <div>
              <label className="block font-semibold mb-1">Book *</label>
              <select required value={bookId} onChange={(e) => setBookId(e.target.value)} className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-medium">
                <option value="">Select book...</option>
                {books.map((b) => <option key={b.id} value={b.id}>{b.title} ({b.availableCopies} available)</option>)}
              </select>
            </div>
          </div>
          <div className="mt-6 flex justify-end">
            <button type="submit" disabled={submitting} className="flex items-center gap-2 px-6 py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs rounded-xl shadow-md disabled:opacity-50">
              <CheckCircle className="w-4 h-4" />
              <span>{submitting ? 'Issuing...' : 'Issue Book to Student'}</span>
            </button>
          </div>
        </FormSection>
      </form>
    </div>
  );
};

export default IssueBookPage;
