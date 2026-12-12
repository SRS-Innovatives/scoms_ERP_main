import React, { useCallback, useEffect, useState } from 'react';
import { Video, Loader2, CalendarClock, Users, User, ExternalLink, Ban, CheckCircle2 } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import { useNotification } from '../../context/NotificationContext';
import meetingService from '../../services/meetingService';
import { MeetingRoom } from '../../../../shared/components/meetings/MeetingRoom';

/**
 * A parent's online meetings with teachers (module `online_meetings`) — every child together: whole-class
 * meetings of their classes and one-parent meetings about them. Join opens the meeting in a new tab; it works
 * from 10 minutes before the start (the server checks the same).
 */
const fmt = (d) => new Date(d).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const joinOpen = (m, now = Date.now()) => m.state !== 'CANCELLED'
  && now >= new Date(m.scheduledAt).getTime() - 10 * 60_000
  && now <= new Date(m.endsAt).getTime() + 30 * 60_000;

const StateBadge = ({ m }) => {
  const map = {
    LIVE: 'bg-success-50 text-success-700 dark:bg-success-950 dark:text-success-300',
    UPCOMING: 'bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300',
    CANCELLED: 'bg-danger-50 text-danger-700 dark:bg-danger-950 dark:text-danger-300',
    ENDED: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
  };
  const label = { LIVE: 'Happening now', UPCOMING: 'Upcoming', CANCELLED: 'Cancelled', ENDED: 'Ended' }[m.state];
  return <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${map[m.state]}`}>{label}</span>;
};

export const ParentMeetingsPage = () => {
  const { error: showError } = useNotification();
  const [data, setData] = useState(null);
  const [joining, setJoining] = useState(null);
  const [room, setRoom] = useState(null); // the call inside the page (own Jitsi server)
  const [, setTick] = useState(0);

  const load = useCallback(() => {
    meetingService.getMine()
      .then((res) => setData(res.data))
      .catch((err) => { showError(err.message || 'Could not load meetings', 'Load Failed'); setData({ upcoming: [], past: [] }); });
  }, [showError]);

  useEffect(() => { load(); }, [load]);
  // the Join buttons switch on by themselves as the time comes
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);

  const join = async (m) => {
    if (data.videoInside && m.provider !== 'LINK') {
      // own Jitsi server: the call opens inside this page
      setJoining(m.id);
      try {
        const res = await meetingService.join(m.id);
        if (res.data.mode === 'EMBED') setRoom({ embed: res.data.embed, url: res.data.url, title: m.title });
        else window.open(res.data.url, '_blank', 'noopener');
      } catch (err) { showError(err.message || 'Could not join', 'Not yet'); } finally { setJoining(null); }
      return;
    }
    // open the tab first (a tab opened after an await is blocked as a pop-up), then point it at the meeting
    const tab = window.open('', '_blank');
    setJoining(m.id);
    try {
      const res = await meetingService.join(m.id);
      if (tab) { tab.opener = null; tab.location.href = res.data.url; } else window.location.href = res.data.url;
    } catch (err) {
      if (tab) tab.close();
      showError(err.message || 'Could not join', 'Not yet');
    } finally {
      setJoining(null);
    }
  };

  if (!data) return <div className="flex justify-center py-16"><Loader2 className="w-7 h-7 animate-spin text-brand-600" /></div>;

  const Card = ({ m, past }) => (
    <div className={`glass-card p-5 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center gap-4 ${past ? 'opacity-80' : ''}`}>
      <div className={`w-11 h-11 shrink-0 rounded-xl flex items-center justify-center ${m.kind === 'CLASS' ? 'bg-brand-50 text-brand-600 dark:bg-brand-950' : 'bg-purple-50 text-purple-600 dark:bg-purple-950'}`}>
        {m.kind === 'CLASS' ? <Users className="w-5 h-5" /> : <User className="w-5 h-5" />}
      </div>
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">{m.title}</h3>
          <StateBadge m={m} />
          {m.youJoined && <span className="flex items-center gap-1 text-[10px] font-semibold text-success-600"><CheckCircle2 className="w-3 h-3" /> You joined</span>}
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5"><CalendarClock className="w-3.5 h-3.5" /> {fmt(m.scheduledAt)} · {m.durationMins} min</p>
        <p className="text-xs text-slate-500">
          {m.kind === 'CLASS' ? `Class meeting · ${m.class.name}` : `About ${m.student?.name}`}
          {m.host ? ` · with ${m.host.name}` : ''}
          {m.forChildren?.length ? ` · for ${m.forChildren.join(' & ')}` : ''}
        </p>
        {m.agenda && <p className="text-xs text-slate-500 line-clamp-2">{m.agenda}</p>}
        {m.state === 'CANCELLED' && <p className="text-xs font-semibold text-danger-600 flex items-center gap-1"><Ban className="w-3 h-3" /> Cancelled{m.cancelReason ? ` — ${m.cancelReason}` : ''}</p>}
      </div>
      {!past && m.state !== 'CANCELLED' && (
        <button
          type="button"
          onClick={() => join(m)}
          disabled={!joinOpen(m) || joining === m.id}
          title={joinOpen(m) ? 'Opens the meeting in a new tab' : 'Join opens 10 minutes before the start'}
          className="flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-success-600 hover:bg-success-700 rounded-xl disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:cursor-not-allowed"
        >
          {joining === m.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Video className="w-4 h-4" />}
          {joinOpen(m) ? 'Join now' : 'Join (opens 10 min before)'}
          {joinOpen(m) && <ExternalLink className="w-3 h-3" />}
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Online Meetings" subtitle="Video meetings with your child's teachers — a whole class or just you. Join opens 10 minutes before the start." />
      {room && <MeetingRoom embed={room.embed} url={room.url} title={room.title} onLeave={() => { setRoom(null); load(); }} />}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Upcoming</h2>
        {data.upcoming.length === 0
          ? <div className="glass-card p-8 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">No meetings planned. When a teacher schedules one you'll get a notification.</div>
          : data.upcoming.map((m) => <Card key={m.id} m={m} />)}
      </section>
      {data.past.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">Past</h2>
          {data.past.map((m) => <Card key={m.id} m={m} past />)}
        </section>
      )}
    </div>
  );
};

export default ParentMeetingsPage;
