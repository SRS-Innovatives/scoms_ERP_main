import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import ToastStack, { nextToasts } from '../../../shared/components/ToastStack';
import { friendlyError } from '../../../shared/components/friendlyError.mjs';

const NotificationContext = createContext();

/**
 * Pop-up messages (shared/components/ToastStack): each stays 5 seconds and pauses while the mouse is over it.
 * Errors are put in plain words first (shared/components/friendlyError.mjs) — "Failed to fetch" becomes
 * "Can't reach SCOMS. Check your internet connection…".
 *
 * Both sets of names are offered — success / error / info / warning and notifySuccess / notifyError /
 * notifyInfo / notifyWarning — so a page written for another portal can never call a function that is missing.
 * All of them are stable: pages list them in useCallback / useEffect dependencies, and a new function on every
 * toast would make those pages load again (and lose open dialogs) whenever a message appeared.
 */
export const NotificationProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback((message, type = 'info', title = '') => {
    const shown = type === 'error' ? friendlyError(message, title) : { title, message: typeof message === 'string' ? message : String(message?.message ?? message ?? '') };
    setToasts((prev) => nextToasts(prev, { message: shown.message, type, title: shown.title }));
  }, []);

  const success = useCallback((msg, title = 'Success') => addToast(msg, 'success', title), [addToast]);
  const error = useCallback((msg, title = 'Error') => addToast(msg, 'error', title), [addToast]);
  const info = useCallback((msg, title = 'Information') => addToast(msg, 'info', title), [addToast]);
  const warning = useCallback((msg, title = 'Warning') => addToast(msg, 'warning', title), [addToast]);

  const value = useMemo(() => ({
    toasts, addToast, removeToast,
    success, error, info, warning,
    notifySuccess: success, notifyError: error, notifyInfo: info, notifyWarning: warning,
  }), [toasts, addToast, removeToast, success, error, info, warning]);

  return (
    <NotificationContext.Provider value={value}>
      {children}
      <ToastStack toasts={toasts} onClose={removeToast} position="bottom-16 sm:bottom-5" />
    </NotificationContext.Provider>
  );
};

export const useNotification = () => {
  const context = useContext(NotificationContext);
  if (!context) throw new Error('useNotification must be used within NotificationProvider');
  return context;
};

export default NotificationContext;
