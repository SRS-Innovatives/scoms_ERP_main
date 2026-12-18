import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X, AlertTriangle } from 'lucide-react';

/**
 * The pop-up messages of every web portal (bottom right). Each one stays TOAST_MS (5 seconds), with a bar
 * showing the time left; while the mouse is over it (or it has keyboard focus) the countdown pauses, so a long
 * message can be read to the end. × closes it at once. Errors are announced to screen readers straight away.
 * Used by each portal's NotificationContext; the list itself (repeats merged, at most 5) is ./toastQueue.mjs.
 */
import { TOAST_MS } from './toastQueue.mjs';

export { TOAST_MS };
export { nextToasts } from './toastQueue.mjs';

const STYLES = {
  success: { icon: CheckCircle2, accent: 'bg-success-500', iconWrap: 'bg-success-100 dark:bg-success-500/15 text-success-600 dark:text-success-400', bar: 'bg-success-500' },
  error: { icon: AlertCircle, accent: 'bg-danger-500', iconWrap: 'bg-danger-100 dark:bg-danger-500/15 text-danger-600 dark:text-danger-400', bar: 'bg-danger-500' },
  warning: { icon: AlertTriangle, accent: 'bg-warning-500', iconWrap: 'bg-warning-100 dark:bg-warning-500/15 text-warning-600 dark:text-warning-400', bar: 'bg-warning-500' },
  info: { icon: Info, accent: 'bg-brand-500', iconWrap: 'bg-brand-100 dark:bg-brand-500/15 text-brand-600 dark:text-brand-400', bar: 'bg-brand-500' },
};

const KEYFRAMES = '@keyframes scoms-toast-time{from{transform:scaleX(1)}to{transform:scaleX(0)}}@keyframes scoms-toast-in{from{opacity:0;transform:translateX(2rem) scale(.95)}to{opacity:1;transform:none}}';

function Toast({ toast, onClose }) {
  const [paused, setPaused] = useState(false);
  const left = useRef(TOAST_MS);
  const startedAt = useRef(0);

  // the countdown: runs while not paused; a repeat of the same message (toast.seen changes) starts it again
  useEffect(() => { left.current = TOAST_MS; }, [toast.seen]);
  useEffect(() => {
    if (paused) return undefined;
    startedAt.current = Date.now();
    const timer = setTimeout(() => onClose(toast.id), left.current);
    return () => { clearTimeout(timer); left.current = Math.max(0, left.current - (Date.now() - startedAt.current)); };
  }, [paused, toast.id, toast.seen, onClose]);

  const style = STYLES[toast.type] || STYLES.info;
  const Icon = style.icon;
  const urgent = toast.type === 'error' || toast.type === 'warning';
  return (
    <div
      role={urgent ? 'alert' : 'status'}
      aria-live={urgent ? 'assertive' : 'polite'}
      data-toast={toast.type}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto relative w-full overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-2xl shadow-slate-900/10 dark:shadow-black/40 backdrop-blur-md"
      style={{ animation: 'scoms-toast-in .35s cubic-bezier(.16,1,.3,1)' }}
    >
      <span className={`absolute inset-y-0 left-0 w-1 ${style.accent}`} />
      <div className="flex items-start gap-3 p-4 pl-4">
        <div className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${style.iconWrap}`}>
          <Icon className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0 pt-0.5">
          {toast.title && <h4 className="text-sm font-bold text-slate-900 dark:text-white">{toast.title}{toast.count > 1 ? <span className="ml-1.5 text-[11px] font-semibold text-slate-400">×{toast.count}</span> : null}</h4>}
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed break-words whitespace-pre-line">{toast.message}</p>
        </div>
        <button
          type="button"
          onClick={() => onClose(toast.id)}
          aria-label="Close message"
          className="shrink-0 -mr-1 -mt-1 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="h-0.5 w-full bg-slate-100 dark:bg-slate-800">
        <div
          key={toast.seen}
          data-toast-bar
          className={`h-full w-full origin-left ${style.bar}`}
          style={{ animation: `scoms-toast-time ${TOAST_MS}ms linear forwards`, animationPlayState: paused ? 'paused' : 'running' }}
        />
      </div>
    </div>
  );
}

/** `position`: where the stack sits (the Student portal lifts it above its phone bottom menu) */
export default function ToastStack({ toasts, onClose, position = 'bottom-5' }) {
  return (
    <div className={`fixed ${position} right-5 z-[100] flex flex-col gap-3 max-w-sm w-[calc(100%-2.5rem)] pointer-events-none no-print`}>
      <style>{KEYFRAMES}</style>
      {toasts.map((toast) => <Toast key={toast.id} toast={toast} onClose={onClose} />)}
    </div>
  );
}
