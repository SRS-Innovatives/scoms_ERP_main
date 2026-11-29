import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Loader2, Bus, MapPin, Users, Settings2, History, ArrowUp, ArrowDown, Trash2, Save, Phone } from 'lucide-react';
import apiCall from '../../services/api';
import LeafletMap from '../../components/map/LeafletMap';
import { useNotification } from '../../context/NotificationContext';

const field = 'p-2 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg';
const ago = (d) => { if (!d) return '—'; const s = Math.round((Date.now() - new Date(d)) / 1000); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }); };
const SIGNAL = { LIVE: ['bg-success-100 text-success-700', 'Live'], SIGNAL_LOST: ['bg-warning-100 text-warning-800', 'Signal lost'], WAITING: ['bg-slate-100 text-slate-600', 'Waiting for GPS'] };
const END = { DRIVER: 'Ended by driver', REACHED_CAMPUS: 'Reached campus', LAST_STOP: 'Reached last stop', RETURNED_TO_CAMPUS: 'Back at campus', TIMEOUT: 'Stopped after 3 h' };

const LiveTab = () => {
  const [data, setData] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => apiCall('/transport/live').then((r) => alive && setData(r.data)).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  if (!data) return <Loader2 className="h-5 w-5 animate-spin" />;
  const running = data.buses.filter((b) => b.trip && Number.isFinite(b.trip.lat));
  const markers = running.map((b) => ({ id: b.vehicleId, lat: b.trip.lat, lng: b.trip.lng, color: b.trip.signal === 'LIVE' ? '#16a34a' : '#f59e0b', label: b.vehicleNumber, size: 18, title: `${b.vehicleNumber} — ${b.driver || ''}` }));
  if (data.campus) markers.push({ id: 'campus', ...data.campus, color: '#4f46e5', label: 'Campus', size: 16 });
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <LeafletMap markers={markers} circle={data.campus ? { ...data.campus, radius: data.campusRadiusM } : null}
          fit={[...running.map((b) => [b.trip.lat, b.trip.lng]), ...(data.campus ? [[data.campus.lat, data.campus.lng]] : [])]} fitKey={running.length} height={520} />
        {!data.campus && <p className="mt-2 text-xs text-warning-700">Set the campus location under Settings so morning trips end by themselves at the gate.</p>}
      </div>
      <div className="max-h-[520px] space-y-2 overflow-y-auto">
        {data.buses.length === 0 && <p className="text-xs text-slate-500">No vehicles yet.</p>}
        {data.buses.map((b) => (
          <div key={b.vehicleId} className="rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white"><Bus className="h-4 w-4" />{b.vehicleNumber}</p>
              {b.trip ? <span className={`rounded-md px-2 py-0.5 font-semibold ${SIGNAL[b.trip.signal][0]}`}>{SIGNAL[b.trip.signal][1]}</span> : <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-500 dark:bg-slate-800">Not on a trip</span>}
            </div>
            <p className="text-slate-500">{b.routes.join(', ') || 'No route'}</p>
            <p className="text-slate-600 dark:text-slate-300">{b.driver || <span className="text-warning-700">No driver linked</span>}{b.driverPhone && <a href={`tel:${b.driverPhone}`} className="ml-2 inline-flex items-center gap-0.5 text-brand-600"><Phone className="h-3 w-3" />{b.driverPhone}</a>}</p>
            {b.trip && <p className="mt-1 text-slate-500">{b.trip.session === 'MORNING' ? 'Morning' : 'Evening'} trip · {b.trip.speedKmh != null ? `${Math.round(b.trip.speedKmh)} km/h · ` : ''}{b.trip.distanceKm} km · updated {ago(b.trip.lastAt)}</p>}
          </div>
        ))}
      </div>
    </div>
  );
};

const StopsTab = () => {
  const { notifySuccess, notifyError } = useNotification();
  const [routes, setRoutes] = useState([]);
  const [routeId, setRouteId] = useState('');
  const [route, setRoute] = useState(null);
  const [stops, setStops] = useState([]);
  const [campus, setCampus] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    apiCall('/transport/routes').then((r) => { setRoutes(r.data || []); if ((r.data || [])[0]) setRouteId(r.data[0].id); }).catch(() => {});
    apiCall('/transport/tracking-settings').then((r) => setCampus(r.data.campus)).catch(() => {});
  }, []);
  const load = useCallback(() => {
    if (!routeId) return;
    apiCall(`/transport/routes/${routeId}/stops`).then((r) => { setRoute(r.data); setStops((r.data?.stops || []).map((s) => ({ ...s }))); }).catch((e) => notifyError(e.message));
  }, [routeId, notifyError]);
  useEffect(() => { load(); }, [load]);

  const addAt = (lat, lng) => setStops((s) => [...s, { key: `n${Date.now()}`, name: `Stop ${s.length + 1}`, lat, lng, morningTime: '', eveningTime: '' }]);
  const move = (i, d) => setStops((s) => { const c = [...s]; const j = i + d; if (j < 0 || j >= c.length) return c; [c[i], c[j]] = [c[j], c[i]]; return c; });
  const setF = (i, k, v) => setStops((s) => s.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const save = async () => {
    setBusy(true);
    try { await apiCall(`/transport/routes/${routeId}/stops`, { method: 'PUT', body: { stops: stops.map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, morningTime: s.morningTime || null, eveningTime: s.eveningTime || null })) } }); notifySuccess('Stops saved'); load(); } catch (e) { notifyError(e.message); } finally { setBusy(false); }
  };
  const assign = async (studentId, stopId) => {
    try { await apiCall(`/transport/students/${studentId}/stop`, { method: 'PUT', body: { stopId: stopId || null } }); notifySuccess('Stop saved'); load(); } catch (e) { notifyError(e.message); }
  };
  const markers = stops.map((s, i) => ({ id: s.id || s.key, lat: s.lat, lng: s.lng, color: '#4f46e5', label: `${i + 1}. ${s.name}`, draggable: true }));
  if (campus) markers.push({ id: 'campus', ...campus, color: '#16a34a', label: 'Campus', size: 16 });
  const fit = [...stops.map((s) => [s.lat, s.lng]), ...(campus ? [[campus.lat, campus.lng]] : [])];

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <select value={routeId} onChange={(e) => setRouteId(e.target.value)} className={field}>{routes.map((r) => <option key={r.id} value={r.id}>{r.routeName}</option>)}</select>
        <span className="text-slate-500">Click the map to add a stop; drag a stop to move it. Order = the morning run (the evening run goes the other way).</span>
      </div>
      {routes.length === 0 ? <p className="text-slate-500">Create a route under Route Management first.</p> : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <div className="lg:col-span-3"><LeafletMap markers={markers} line={stops.length > 1 ? [...stops.map((s) => [s.lat, s.lng]), ...(campus ? [[campus.lat, campus.lng]] : [])] : null} fit={fit} fitKey={`${routeId}-${fit.length ? 'y' : 'n'}`} onClick={addAt} onDrag={(id, lat, lng) => setStops((s) => s.map((x) => ((x.id || x.key) === id ? { ...x, lat, lng } : x)))} height={460} /></div>
          <div className="space-y-2 lg:col-span-2">
            <div className="max-h-72 space-y-1.5 overflow-y-auto">
              {stops.length === 0 && <p className="text-slate-500">No stops yet — click the map.</p>}
              {stops.map((s, i) => (
                <div key={s.id || s.key} className="flex items-center gap-1.5 rounded-lg border border-slate-200 p-1.5 dark:border-slate-700">
                  <span className="w-5 text-center font-bold text-brand-600">{i + 1}</span>
                  <input value={s.name} onChange={(e) => setF(i, 'name', e.target.value)} className={`${field} min-w-0 flex-1`} aria-label="Stop name" />
                  <input value={s.morningTime || ''} onChange={(e) => setF(i, 'morningTime', e.target.value)} placeholder="07:40" className={`${field} w-16`} aria-label="Morning time" />
                  <input value={s.eveningTime || ''} onChange={(e) => setF(i, 'eveningTime', e.target.value)} placeholder="16:10" className={`${field} w-16`} aria-label="Evening time" />
                  <button type="button" onClick={() => move(i, -1)} className="text-slate-400" aria-label="Up"><ArrowUp className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => move(i, 1)} className="text-slate-400" aria-label="Down"><ArrowDown className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => setStops((x) => x.filter((_, j) => j !== i))} className="text-danger-500" aria-label="Remove"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
            <button type="button" onClick={save} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 font-bold text-white disabled:opacity-50"><Save className="h-3.5 w-3.5" />{busy ? 'Saving…' : 'Save stops'}</button>
            {route?.mappings?.length > 0 && (
              <div className="rounded-xl border border-slate-200 p-2 dark:border-slate-700">
                <p className="mb-1 font-bold">Students on this route — their stop</p>
                <div className="max-h-52 space-y-1 overflow-y-auto">
                  {route.mappings.map((m) => (
                    <div key={m.student.id} className="flex items-center justify-between gap-2">
                      <span className="truncate">{m.student.firstName} {m.student.lastName} <span className="text-slate-400">({m.pickupPoint})</span></span>
                      <select value={m.stopId || ''} onChange={(e) => assign(m.student.id, e.target.value)} className={field} aria-label={`Stop for ${m.student.firstName}`}>
                        <option value="">— no stop —</option>
                        {(route.stops || []).map((s) => <option key={s.id} value={s.id}>{s.seq}. {s.name}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-slate-400">Save new stops first; then pick each student's stop.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const DriversTab = () => {
  const { notifySuccess, notifyError } = useNotification();
  const [vehicles, setVehicles] = useState([]);
  const [staff, setStaff] = useState([]);
  const load = useCallback(() => apiCall('/transport/live').then((r) => setVehicles(r.data.buses)).catch(() => {}), []);
  useEffect(() => { load(); apiCall('/staff?page=1&limit=500').then((r) => setStaff(r.data || [])).catch(() => {}); }, [load]);
  const [map, setMap] = useState({});
  useEffect(() => { apiCall('/transport/vehicles').then((r) => setMap(Object.fromEntries((r.data || []).map((v) => [v.id, v.driverStaffId || ''])))).catch(() => {}); }, []);
  const link = async (vehicleId, staffId) => {
    try { const r = await apiCall(`/transport/vehicles/${vehicleId}/driver`, { method: 'PUT', body: { staffId: staffId || null } }); notifySuccess(r.message); setMap((m) => ({ ...m, [vehicleId]: staffId })); load(); } catch (e) { notifyError(e.message); }
  };
  return (
    <div className="max-w-3xl space-y-2 text-xs">
      <p className="text-slate-500">The linked staff member sees the <b>Driver</b> area in the staff app: one button to start the trip, the bus position is shared until it reaches the campus (or the last stop in the evening).</p>
      {vehicles.map((v) => (
        <div key={v.vehicleId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <span className="font-bold"><Bus className="mr-1 inline h-4 w-4" />{v.vehicleNumber} <span className="font-normal text-slate-500">{v.routes.join(', ')}</span></span>
          <select value={map[v.vehicleId] || ''} onChange={(e) => link(v.vehicleId, e.target.value)} className={field} aria-label={`Driver of ${v.vehicleNumber}`}>
            <option value="">— no driver linked —</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}{s.designation ? ` — ${s.designation}` : ''}</option>)}
          </select>
        </div>
      ))}
    </div>
  );
};

const SettingsTab = () => {
  const { notifySuccess, notifyError } = useNotification();
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { apiCall('/transport/tracking-settings').then((r) => setS({ campusLat: r.data.campus?.lat ?? null, campusLng: r.data.campus?.lng ?? null, campusRadiusM: r.data.campusRadiusM, busNearStopM: r.data.nearStopM, busSpeedLimitKmh: r.data.speedLimitKmh, busTrackEverySec: r.data.trackEverySec })).catch(() => {}); }, []);
  const save = async () => {
    setBusy(true);
    try { await apiCall('/transport/tracking-settings', { method: 'PUT', body: s }); notifySuccess('Tracking settings saved'); } catch (e) { notifyError(e.message); } finally { setBusy(false); }
  };
  if (!s) return <Loader2 className="h-5 w-5 animate-spin" />;
  const campus = s.campusLat != null ? { lat: s.campusLat, lng: s.campusLng } : null;
  return (
    <div className="grid grid-cols-1 gap-4 text-xs lg:grid-cols-5">
      <div className="lg:col-span-3">
        <LeafletMap markers={campus ? [{ id: 'campus', ...campus, color: '#16a34a', label: 'Campus', draggable: true, size: 16 }] : []} circle={campus ? { ...campus, radius: s.campusRadiusM } : null}
          fit={campus ? [[campus.lat, campus.lng]] : null} fitKey={campus ? 'set' : ''} onClick={(lat, lng) => setS({ ...s, campusLat: lat, campusLng: lng })} onDrag={(_, lat, lng) => setS({ ...s, campusLat: lat, campusLng: lng })} height={420} />
        <p className="mt-1 text-slate-500">{campus ? 'Drag the pin to the campus gate.' : 'Click the map on your campus to place the pin.'}</p>
      </div>
      <div className="space-y-3 lg:col-span-2">
        <label className="block font-semibold">Campus area (metres) — a morning trip ends inside it<input type="number" value={s.campusRadiusM} onChange={(e) => setS({ ...s, campusRadiusM: e.target.value })} className={`${field} mt-1 block w-full`} /></label>
        <label className="block font-semibold">"Bus is near your stop" at (metres)<input type="number" value={s.busNearStopM} onChange={(e) => setS({ ...s, busNearStopM: e.target.value })} className={`${field} mt-1 block w-full`} /></label>
        <label className="block font-semibold">Speed limit for alerts (km/h)<input type="number" value={s.busSpeedLimitKmh} onChange={(e) => setS({ ...s, busSpeedLimitKmh: e.target.value })} className={`${field} mt-1 block w-full`} /></label>
        <label className="block font-semibold">Driver's phone sends the position every (seconds, 1–60)<input type="number" min="1" max="60" value={s.busTrackEverySec} onChange={(e) => setS({ ...s, busTrackEverySec: e.target.value })} className={`${field} mt-1 block w-full`} /></label>
        <p className="text-slate-500">Every 5 seconds looks live on the map and is gentle on the phone's battery; 1 second uses more battery and data.</p>
        <button type="button" onClick={save} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 font-bold text-white disabled:opacity-50"><Save className="h-3.5 w-3.5" />{busy ? 'Saving…' : 'Save settings'}</button>
      </div>
    </div>
  );
};

const HistoryTab = () => {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [trips, setTrips] = useState(null);
  const [path, setPath] = useState(null);
  useEffect(() => { setPath(null); apiCall(`/transport/bus-trips?date=${date}`).then((r) => setTrips(r.data)).catch(() => setTrips([])); }, [date]);
  const open = (id) => apiCall(`/transport/bus-trips/${id}`).then((r) => setPath(r.data)).catch(() => {});
  const line = useMemo(() => (path ? path.points.map((p) => [p.lat, p.lng]) : null), [path]);
  return (
    <div className="grid grid-cols-1 gap-4 text-xs lg:grid-cols-3">
      <div className="space-y-2">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} aria-label="Date" />
        {!trips ? <Loader2 className="h-4 w-4 animate-spin" /> : trips.length === 0 ? <p className="text-slate-500">No trips on this day.</p> : trips.map((t) => (
          <button key={t.id} type="button" onClick={() => open(t.id)} className={`block w-full rounded-xl border p-2.5 text-left ${path?.trip.id === t.id ? 'border-brand-400 bg-brand-50 dark:bg-brand-950/30' : 'border-slate-200 dark:border-slate-800'}`}>
            <p className="font-bold">{t.vehicleNumber} · {t.session === 'MORNING' ? 'Morning' : 'Evening'}</p>
            <p className="text-slate-500">{new Date(t.startedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}{t.endedAt ? ` – ${new Date(t.endedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : ' (running)'} · {t.distanceKm} km · {t.endReason ? END[t.endReason] : 'Running'}</p>
          </button>
        ))}
      </div>
      <div className="lg:col-span-2">
        {path ? (
          <LeafletMap line={line} markers={[
            ...path.stops.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng, color: '#4f46e5', label: `${s.seq}. ${s.name}` })),
            ...(path.points.length ? [{ id: 'start', lat: path.points[0].lat, lng: path.points[0].lng, color: '#16a34a', label: 'Start' }, { id: 'end', lat: path.points[path.points.length - 1].lat, lng: path.points[path.points.length - 1].lng, color: '#dc2626', label: 'End' }] : []),
          ]} fit={line} fitKey={path.trip.id} height={460} />
        ) : <p className="pt-10 text-center text-slate-500">Pick a trip to replay its route.</p>}
      </div>
    </div>
  );
};

/** Transport → Live Bus Tracking: buses on the map from the drivers' phones, stops, drivers, settings, history. */
export const TransportLivePage = () => {
  const [tab, setTab] = useState('live');
  const TABS = [['live', 'Live map', MapPin], ['stops', 'Routes & stops', Users], ['drivers', 'Drivers', Bus], ['settings', 'Settings', Settings2], ['history', 'History', History]];
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Live Bus Tracking</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">Buses are tracked from the driver's phone (staff app → Driver) during trips only. Families see their own child's bus and get "started / near your stop / reached school" alerts.</p>
      </div>
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
        {TABS.map(([k, l, Icon]) => <button key={k} type="button" onClick={() => setTab(k)} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === k ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}><Icon className="h-3.5 w-3.5" />{l}</button>)}
      </div>
      {tab === 'live' && <LiveTab />}
      {tab === 'stops' && <StopsTab />}
      {tab === 'drivers' && <DriversTab />}
      {tab === 'settings' && <SettingsTab />}
      {tab === 'history' && <HistoryTab />}
    </div>
  );
};

export default TransportLivePage;
