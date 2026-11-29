import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, FileText, CalendarX, Wallet, CheckCheck, Bell as BellDefault } from 'lucide-react';
import notificationService from '../../services/notificationService';

// The unread badge is checked when the app opens, then every 15 minutes while the tab is
// visible (paused when hidden). Opening the bell always loads the latest list right away.
const POLL_MS = 15 * 60 * 1000;

const TYPE_ICON = {
  HOMEWORK: FileText,
  ATTENDANCE: CalendarX,
  FEE: Wallet,
};

const timeAgo = (iso) => {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
};

/** Real, polled notification bell — new homework, absence marks, and fee dues, backed by
 * the shared Notification table (distinct from the public campus Announcements bell). */
export const NotificationBell = () => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const containerRef = useRef(null);

  const lastCheckRef = useRef(0);
  const refreshCount = useCallback(() => {
    lastCheckRef.current = Date.now();
    notificationService.getUnreadCount().then((res) => setUnreadCount(res.data?.count || 0)).catch(() => {});
  }, []);

  // Poll only while the tab is visible. Coming back to the tab checks only if the last
  // check is 15+ minutes old (switching tabs often must not cause a request each time);
  // otherwise the next check waits out the rest of the 15 minutes.
  useEffect(() => {
    let interval = null;
    let timeout = null;
    const start = () => {
      if (interval || timeout) return;
      const wait = Math.max(0, POLL_MS - (Date.now() - lastCheckRef.current));
      timeout = setTimeout(() => {
        timeout = null;
        refreshCount();
        interval = setInterval(refreshCount, POLL_MS);
      }, wait);
    };
    const stop = () => {
      clearTimeout(timeout);
      clearInterval(interval);
      timeout = null;
      interval = null;
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshCount]);

  useEffect(() => {
    if (!open) return;
    notificationService.getAll().then((res) => setItems(res.data || [])).catch(() => {});
  }, [open]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleItemClick = (item) => {
    if (!item.isRead) {
      notificationService.markRead(item.id).catch(() => {});
      setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)));
      setUnreadCount((prev) => Math.max(0, prev - 1));
    }
    setOpen(false);
    if (item.link) navigate(item.link);
  };

  const handleMarkAllRead = () => {
    notificationService.markAllRead().catch(() => {});
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        onClick={() => setOpen((prev) => !prev)}
        className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors relative"
        title="Notifications"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-0.5 flex items-center justify-center bg-rose-500 rounded-full text-[9px] font-bold text-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 glass-card rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-4 z-50 animate-fadeIn bg-white dark:bg-slate-900">
          <div className="flex items-center justify-between mb-3 border-b border-slate-200 dark:border-slate-800 pb-2">
            <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">My Notifications</h4>
            {unreadCount > 0 ? (
              <button onClick={handleMarkAllRead} className="flex items-center gap-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
                <CheckCheck className="w-3 h-3" /> Mark all read
              </button>
            ) : (
              <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">All caught up</span>
            )}
          </div>
          <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
            {items.length === 0 ? (
              <p className="text-slate-400 text-center py-6">No notifications yet.</p>
            ) : (
              items.map((n) => {
                const Icon = TYPE_ICON[n.type] || BellDefault;
                return (
                  <div
                    key={n.id}
                    onClick={() => handleItemClick(n)}
                    className={`flex gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all ${
                      n.isRead
                        ? 'border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        : 'border-indigo-200 dark:border-indigo-900 bg-indigo-50/60 dark:bg-indigo-950/30 hover:bg-indigo-50 dark:hover:bg-indigo-950/50'
                    }`}
                  >
                    <Icon className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="flex justify-between items-start gap-2">
                        <h5 className="font-semibold text-slate-800 dark:text-slate-200 truncate">{n.title}</h5>
                        <span className="text-[9px] text-slate-400 shrink-0">{timeAgo(n.createdAt)}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">{n.message}</p>
                    </div>
                    {!n.isRead && <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0 mt-1.5" />}
                  </div>
                );
              })
            )}
          </div>
          <button
            onClick={() => { setOpen(false); navigate('/student/notifications'); }}
            className="w-full mt-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            View all notifications
          </button>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
