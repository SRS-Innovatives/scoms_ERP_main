import React, { useEffect, useState } from 'react';
import { startIdleSignOut } from './sessionKeeper';

/**
 * Admin portals: sign out after `minutes` without activity in any tab (a warning shows for the last minute).
 * The session is also ended on the server (POST {prefix}/auth/logout), so the "keep me signed in" token is
 * useless afterwards. `tokenKeys` are cleared; `onSignedOut()` takes the person to the login page.
 */
export const IdleSignOut = ({ minutes = 30, baseUrl, prefix, tokenKeys = [], onSignedOut }) => {
  const [left, setLeft] = useState(null);
  useEffect(() => startIdleSignOut({
    minutes,
    onWarn: setLeft,
    onSignOut: async () => {
      const refreshToken = localStorage.getItem('scoms_refresh_token');
      if (refreshToken) {
        await fetch(`${baseUrl}${prefix}/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) }).catch(() => {});
      }
      [...tokenKeys, 'scoms_refresh_token', 'scoms_access_token'].forEach((k) => localStorage.removeItem(k));
      try { sessionStorage.setItem('scoms_signed_out_reason', `You were signed out after ${minutes} minutes without activity.`); } catch { /* ignore */ }
      onSignedOut();
    },
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  if (left === null) return null;
  return (
    <div role="alert" style={{ position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 9999 }}
      className="rounded-xl border border-warning-300 bg-warning-50 px-4 py-3 text-sm font-semibold text-warning-900 shadow-lg dark:border-warning-700 dark:bg-warning-950 dark:text-warning-100">
      No activity — you will be signed out in {left} s. Move the mouse or press a key to stay signed in.
    </div>
  );
};

export default IdleSignOut;
