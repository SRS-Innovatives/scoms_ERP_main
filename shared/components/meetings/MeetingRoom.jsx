import React, { useEffect, useRef, useState } from 'react';
import { Loader2, LogOut, AlertTriangle, ExternalLink } from 'lucide-react';

/**
 * The meeting, inside SCOMS — the platform's own Jitsi server (shared/meetings/videoProvider.js), shown with
 * Jitsi's own embed script (https://<server>/external_api.js). Entered with the one-time pass the server gave
 * for this person and room; the teacher / office are hosts (mute all, remove someone, end for everyone).
 * Full screen over the page; "Leave" (or the call's own hang-up) closes it.
 *
 * props: embed { domain, roomName, jwt, displayName, host }, url (the same room on its own — fallback), title, onLeave()
 */
const scripts = new Map(); // domain → Promise (the script is loaded once)
const loadApi = (domain) => {
  if (window.JitsiMeetExternalAPI && scripts.has(domain)) return scripts.get(domain);
  if (!scripts.has(domain)) {
    scripts.set(domain, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `https://${domain}/external_api.js`;
      s.async = true;
      s.onload = () => (window.JitsiMeetExternalAPI ? resolve() : reject(new Error('not a Jitsi server')));
      s.onerror = () => { scripts.delete(domain); reject(new Error('unreachable')); };
      document.body.appendChild(s);
    }));
  }
  return scripts.get(domain);
};

export function MeetingRoom({ embed, url, title, onLeave }) {
  const box = useRef(null);
  const api = useRef(null);
  const [state, setState] = useState('loading'); // loading | ready | error

  useEffect(() => {
    let gone = false;
    loadApi(embed.domain)
      .then(() => {
        if (gone || !box.current) return;
        api.current = new window.JitsiMeetExternalAPI(embed.domain, {
          roomName: embed.roomName,
          jwt: embed.jwt,
          parentNode: box.current,
          width: '100%',
          height: '100%',
          userInfo: { displayName: embed.displayName },
          configOverwrite: {
            prejoinConfig: { enabled: false },
            disableDeepLinking: true, // stay in the browser on phones (no "get the Jitsi app" page)
            startWithAudioMuted: !embed.host,
            startWithVideoMuted: false,
          },
          interfaceConfigOverwrite: { SHOW_JITSI_WATERMARK: false, MOBILE_APP_PROMO: false },
        });
        api.current.addListener('readyToClose', () => onLeave());
        api.current.addListener('videoConferenceJoined', () => setState('ready'));
        setState('ready');
      })
      .catch(() => !gone && setState('error'));
    return () => { gone = true; try { api.current?.dispose(); } catch { /* already closed */ } };
  }, [embed.domain, embed.roomName, embed.jwt]); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = () => {
    try { api.current?.executeCommand('hangup'); } catch { /* not started */ }
    onLeave();
  };

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-slate-950" role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-slate-900 text-white">
        <p className="text-sm font-bold truncate">{title}</p>
        <button type="button" onClick={leave} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-danger-600 hover:bg-danger-700 rounded-lg">
          <LogOut className="w-4 h-4" /> Leave
        </button>
      </div>
      <div className="relative flex-1">
        <div ref={box} className="absolute inset-0" />
        {state === 'loading' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-300 text-sm">
            <Loader2 className="w-7 h-7 animate-spin" /> Opening the meeting…
          </div>
        )}
        {state === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-slate-200">
            <AlertTriangle className="w-8 h-8 text-warning-400" />
            <p className="text-sm font-semibold">The meeting server ({embed.domain}) can't be reached right now.</p>
            {url && <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-brand-300">Try opening it in a new tab <ExternalLink className="w-3 h-3" /></a>}
          </div>
        )}
      </div>
    </div>
  );
}

export default MeetingRoom;
