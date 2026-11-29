import React, { useState } from 'react';
import { KeyRound, Loader2, X } from 'lucide-react';
import apiCall from '../../services/api';
import { useNotification } from '../../context/NotificationContext';

/**
 * "Send new password" on a student or staff profile: a temporary password by SMS (and email), the
 * person is signed out everywhere and chooses their own password at the next login. For a student the
 * admin picks the student's own login or the parent's. If there is no mobile / email on file the
 * temporary password is shown here once, to hand over in person.
 *   target: { studentId } or { staffId }
 */
export const SendPasswordButton = ({ target, name }) => {
  const { notifySuccess, notifyError } = useNotification();
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState('STUDENT');
  const [busy, setBusy] = useState(false);
  const [handOver, setHandOver] = useState(null);

  const send = async () => {
    setBusy(true);
    try {
      const r = await apiCall('/users/send-temp-password', { method: 'POST', body: { ...target, ...(target.studentId ? { who } : {}) } });
      if (r.data.password) setHandOver(r.data);
      else { notifySuccess(r.message, 'Password sent'); setOpen(false); }
    } catch (e) { notifyError(e.message); } finally { setBusy(false); }
  };

  return (
    <>
      <button type="button" onClick={() => { setOpen(true); setHandOver(null); }} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 no-print">
        <KeyRound className="h-3.5 w-3.5" /> Send new password
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" onClick={() => !busy && setOpen(false)}>
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-left text-xs shadow-2xl dark:border-slate-800 dark:bg-slate-900" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Send new password">
            <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-bold text-slate-900 dark:text-white">Send a new password — {name}</h3><button type="button" onClick={() => setOpen(false)} className="text-slate-400"><X className="h-5 w-5" /></button></div>
            {handOver ? (
              <div className="space-y-3">
                <p className="rounded-xl border border-warning-300 bg-warning-50 p-3 text-warning-900 dark:border-warning-800 dark:bg-warning-950/30 dark:text-warning-200">
                  There is no mobile or email on file, so nothing could be sent. Give this to the person yourself — it must be changed at the first login:
                </p>
                <p>Login ID: <b className="font-mono">{handOver.loginId}</b></p>
                <p>Temporary password: <b className="font-mono text-base">{handOver.password}</b></p>
                <div className="flex justify-end"><button type="button" onClick={() => setOpen(false)} className="rounded-lg bg-slate-800 px-3 py-1.5 font-bold text-white">Done</button></div>
              </div>
            ) : (
              <div className="space-y-3">
                {target.studentId && (
                  <div className="flex gap-4">
                    {[['STUDENT', 'Student\'s login'], ['PARENT', 'Parent\'s login']].map(([k, l]) => <label key={k} className="flex items-center gap-1.5"><input type="radio" checked={who === k} onChange={() => setWho(k)} />{l}</label>)}
                  </div>
                )}
                <p className="text-slate-600 dark:text-slate-300">A new temporary password is sent by SMS to the registered mobile (and by email). Their current password stops working, they are signed out everywhere, and they choose their own password at the next login.</p>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setOpen(false)} className="rounded-lg bg-slate-100 px-3 py-1.5 font-semibold dark:bg-slate-800">Cancel</button>
                  <button type="button" onClick={send} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 font-bold text-white disabled:opacity-50">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Send</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default SendPasswordButton;
