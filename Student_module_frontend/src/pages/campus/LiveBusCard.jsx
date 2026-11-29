import React, { useEffect, useState } from 'react';
import { Bus, Clock, MapPin, Signal } from 'lucide-react';
import { apiCall } from '../../services/api';
import LeafletMap from '../../components/map/LeafletMap';

const ago = (d) => { if (!d) return ''; const s = Math.round((Date.now() - new Date(d)) / 1000); return s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`; };

/**
 * "Where is my bus?" — the child's own bus only: the route and their stop on the map and, while a trip
 * runs, the bus moving and "about N min away". Refreshes every 5 s during a trip, every 30 s otherwise.
 * Hidden when the school has not switched live tracking on or the child has no bus route.
 */
export const LiveBusCard = () => {
  const [d, setD] = useState(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let alive = true;
    let timer = null;
    const load = () => apiCall('/transport/live')
      .then((r) => { if (!alive) return; setD(r.data); timer = setTimeout(load, r.data?.trip ? 5000 : 30000); })
      .catch(() => { if (alive) setHidden(true); });
    load();
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  if (hidden || !d || !d.enrolled) return null;
  const trip = d.trip;
  const bus = trip && Number.isFinite(trip.lat) ? { lat: trip.lat, lng: trip.lng } : null;
  const markers = [
    ...d.route.stops.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng, color: d.stop?.id === s.id ? '#9333ea' : '#94a3b8', size: d.stop?.id === s.id ? 16 : 10, label: d.stop?.id === s.id ? `Your stop: ${s.name}` : '' })),
    ...(d.campus ? [{ id: 'campus', ...d.campus, color: '#4f46e5', label: 'School', size: 14 }] : []),
    ...(bus ? [{ id: 'bus', ...bus, color: trip.signal === 'LIVE' ? '#16a34a' : '#f59e0b', label: `Bus ${d.vehicle?.number || ''}`, size: 20 }] : []),
  ];
  const fit = bus && d.stop ? [[bus.lat, bus.lng], [d.stop.lat, d.stop.lng]] : d.route.stops.map((s) => [s.lat, s.lng]);

  return (
    <div className="glass-card max-w-3xl space-y-3 rounded-3xl border border-slate-200 p-5 dark:border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"><Bus className="h-5 w-5 text-purple-600" /> Where is my bus?</h3>
        {trip ? (
          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${trip.signal === 'LIVE' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
            <Signal className="h-3.5 w-3.5" />{trip.signal === 'LIVE' ? `Live · ${trip.session === 'MORNING' ? 'morning' : 'evening'} trip` : trip.signal === 'WAITING' ? 'Trip started — waiting for the bus position' : `Last seen ${ago(trip.lastAt)}`}
          </span>
        ) : <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-500 dark:bg-slate-800">The bus is not on a trip right now</span>}
      </div>
      {trip && d.eta && (
        <div className="flex flex-wrap gap-4 rounded-2xl bg-purple-50 p-3 text-sm dark:bg-purple-950/30">
          <span className="flex items-center gap-1.5 font-bold text-purple-800 dark:text-purple-200"><Clock className="h-4 w-4" /> About {d.eta.minutes} min away</span>
          <span className="flex items-center gap-1.5 text-purple-700 dark:text-purple-300"><MapPin className="h-4 w-4" /> {d.eta.distanceKm} km from {d.stop?.name}</span>
        </div>
      )}
      {d.route.stops.length > 0 ? (
        <LeafletMap markers={markers} line={d.trail?.length > 1 ? d.trail.map((p) => [p.lat, p.lng]) : null} fit={fit} fitKey={bus ? 'bus' : 'route'} height={340} />
      ) : <p className="text-xs text-slate-500">The school has not put this route's stops on the map yet.</p>}
      {!d.stop && <p className="text-xs text-amber-700">Your stop is not set yet — the school will add it. You will still see the bus.</p>}
      <p className="text-[11px] text-slate-400">You get a notification when the bus starts, when it is near your stop and when it reaches school. Times are estimates.</p>
    </div>
  );
};

export default LiveBusCard;
