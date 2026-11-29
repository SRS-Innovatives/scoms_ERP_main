/**
 * Live bus tracking — the driver's phone (staff app → Driver) is the GPS.
 *
 *   start      the driver taps "Start trip" (morning / evening) — one running trip per bus; the families on
 *              the route get "Bus has started"
 *   locations  the phone sends its position every few seconds (batches; it keeps sending with the screen off)
 *   alerts     each stop's families get "Bus is near your stop" once per trip (within busNearStopM, 2 km);
 *              the school gets over-speed and not-started-on-time alerts
 *   auto end   morning: on reaching the campus (after having been away from it); evening: at the last stop,
 *              or back at the campus; any trip after 3 hours; or the driver taps "End trip"
 *   privacy    positions only during a trip, kept 30 days; a family sees only its own child's bus
 *
 * No hardware or paid service: positions come from the driver's phone, the map is OpenStreetMap.
 */
const { ValidationError, NotFoundError, BusinessRuleError } = require('../errors/customErrors');

const MAX_TRIP_MS = 3 * 60 * 60 * 1000;
const LIVE_SECONDS = 60; // no position for longer → "signal lost"
const LAST_STOP_M = 150;
const KEEP_DAYS = 30;
const ROAD_FACTOR = 1.3; // straight line → road distance, for the arrival estimate
const MIN_SPEED_KMH = 15; // a crawling / stopped bus still arrives eventually

const toRad = (d) => (d * Math.PI) / 180;
/** Distance in metres between two { lat, lng } (haversine). */
const distanceM = (a, b) => {
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const validLatLng = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
const istHour = (d = new Date()) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23' }).format(d));
const istHM = (d = new Date()) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);

const settingsOf = async (db, institutionId) => {
  const s = await db.institutionSettings.findUnique({
    where: { institutionId },
    select: { campusLat: true, campusLng: true, campusRadiusM: true, busNearStopM: true, busSpeedLimitKmh: true, busTrackEverySec: true },
  }).catch(() => null);
  return {
    campus: s && validLatLng(s.campusLat, s.campusLng) ? { lat: s.campusLat, lng: s.campusLng } : null,
    campusRadiusM: s?.campusRadiusM || 200,
    nearStopM: s?.busNearStopM || 2000,
    speedLimitKmh: s?.busSpeedLimitKmh || 60,
    trackEverySec: Math.min(60, Math.max(1, s?.busTrackEverySec || 5)),
  };
};

/** Stops of a route in the order the bus visits them this session (evening = reverse). */
const orderedStops = (stops, session) => {
  const s = [...stops].sort((a, b) => a.seq - b.seq);
  return session === 'EVENING' ? s.reverse() : s;
};

// ------------------------------------------------------------------ who to tell
/** userIds of the students (and their parents) on a route — optionally only those at some stops. */
const familiesOf = async (db, { routeId, stopIds = null }) => {
  const rows = await db.studentTransportMapping.findMany({
    where: { routeId, ...(stopIds ? { stopId: { in: stopIds } } : {}), student: { deletedAt: null, status: 'ACTIVE' } },
    select: { stopId: true, student: { select: { userId: true, parents: { select: { parent: { select: { userId: true } } } } } } },
  });
  return rows.map((r) => ({ stopId: r.stopId, userIds: [r.student.userId, ...r.student.parents.map((p) => p.parent.userId)].filter(Boolean) }));
};
const staffToAlert = async (db, institutionId) => (await db.user.findMany({
  where: { institutionId, role: { in: ['INSTITUTE_ADMIN', 'TRANSPORT_MANAGER'] }, status: 'ACTIVE', deletedAt: null }, select: { id: true },
})).map((u) => u.id);
const notify = async (items) => {
  const { pushNotificationsBatch } = require('../utils/notificationCenter');
  const ready = items.filter((i) => i.userIds && i.userIds.length);
  if (ready.length) await pushNotificationsBatch(ready.map((i) => ({ type: 'BUS', ...i }))).catch(() => {});
};

// ------------------------------------------------------------------ the driver
const driverVehicles = (db, { institutionId, staffId }) => db.vehicle.findMany({
  where: { institutionId, driverStaffId: staffId },
  select: { id: true, vehicleNumber: true, vehicleType: true, capacity: true, routes: { select: { id: true, routeName: true, startPoint: true, endPoint: true, stops: { orderBy: { seq: 'asc' } } } } },
  orderBy: { vehicleNumber: 'asc' },
});

/** Driver area: their bus(es), routes with stops, the running trip and how often to send the position. */
const driverToday = async (db, { institutionId, staffId }) => {
  const [vehicles, settings] = await Promise.all([driverVehicles(db, { institutionId, staffId }), settingsOf(db, institutionId)]);
  const running = vehicles.length ? await db.busTrip.findFirst({ where: { vehicleId: { in: vehicles.map((v) => v.id) }, status: 'RUNNING' }, orderBy: { startedAt: 'desc' } }) : null;
  return {
    isDriver: vehicles.length > 0,
    vehicles,
    runningTrip: running,
    suggestedSession: istHour() < 12 ? 'MORNING' : 'EVENING',
    trackEverySec: settings.trackEverySec,
    campusSet: Boolean(settings.campus),
  };
};

const startTrip = async (db, { institutionId, staffId, vehicleId, routeId, session }) => {
  const vehicles = await driverVehicles(db, { institutionId, staffId });
  if (!vehicles.length) throw new BusinessRuleError('You are not set as the driver of any bus — ask the transport office');
  const vehicle = vehicleId ? vehicles.find((v) => v.id === vehicleId) : vehicles[0];
  if (!vehicle) throw new NotFoundError('That bus is not assigned to you');
  const s = session || (istHour() < 12 ? 'MORNING' : 'EVENING');
  if (!['MORNING', 'EVENING'].includes(s)) throw new ValidationError('session must be MORNING or EVENING');
  const route = routeId ? vehicle.routes.find((r) => r.id === routeId) : vehicle.routes[0] || null;
  if (routeId && !route) throw new NotFoundError('That route is not run by this bus');

  const running = await db.busTrip.findFirst({ where: { vehicleId: vehicle.id, status: 'RUNNING' } });
  if (running) return { trip: running, resumed: true };

  const trip = await db.busTrip.create({ data: { institutionId, vehicleId: vehicle.id, routeId: route?.id || null, driverStaffId: staffId, session: s } });
  if (route) {
    const fams = await familiesOf(db, { routeId: route.id });
    await notify([{ userIds: [...new Set(fams.flatMap((f) => f.userIds))], institutionId, title: `Bus ${vehicle.vehicleNumber} has started`, message: `The ${s === 'MORNING' ? 'morning' : 'evening'} trip of ${route.routeName} started at ${istHM()}. Track it live on the Transport page.`, link: '/student/transport' }]);
  }
  return { trip, resumed: false };
};

const loadDriverTrip = async (db, { institutionId, staffId, tripId }) => {
  const trip = await db.busTrip.findFirst({ where: { id: tripId, institutionId }, include: { vehicle: { select: { vehicleNumber: true, driverStaffId: true } } } });
  if (!trip) throw new NotFoundError('Trip not found');
  if (trip.vehicle.driverStaffId !== staffId) throw new BusinessRuleError('This trip is not yours');
  return trip;
};

/** Ends a trip, tells the families when the morning bus reached school, ticks the trip register. */
const endTrip = async (db, trip, reason) => {
  const done = await db.busTrip.updateMany({ where: { id: trip.id, status: 'RUNNING' }, data: { status: 'ENDED', endedAt: new Date(), endReason: reason } });
  if (!done.count) return false; // already ended (two requests at once)
  const day = new Date(trip.startedAt); day.setUTCHours(0, 0, 0, 0);
  await db.vehicleTrip.upsert({
    where: { vehicleId_tripDate_session: { vehicleId: trip.vehicleId, tripDate: day, session: trip.session } },
    create: { vehicleId: trip.vehicleId, tripDate: day, session: trip.session, status: 'COMPLETED', completedAt: new Date(), remarks: `Live trip ended (${reason})` },
    update: { status: 'COMPLETED', completedAt: new Date() },
  }).catch(() => {});
  if (trip.routeId && (reason === 'REACHED_CAMPUS' || (trip.session === 'EVENING' && reason !== 'TIMEOUT'))) {
    const fams = await familiesOf(db, { routeId: trip.routeId });
    const vehicle = trip.vehicle || await db.vehicle.findUnique({ where: { id: trip.vehicleId }, select: { vehicleNumber: true } });
    await notify([{
      userIds: [...new Set(fams.flatMap((f) => f.userIds))], institutionId: trip.institutionId,
      title: reason === 'REACHED_CAMPUS' ? `Bus ${vehicle.vehicleNumber} reached school` : `Bus ${vehicle.vehicleNumber} finished its evening trip`,
      message: reason === 'REACHED_CAMPUS' ? `The morning bus reached the campus at ${istHM()}.` : `The evening trip ended at ${istHM()}.`, link: '/student/transport',
    }]);
  }
  if (reason === 'TIMEOUT') {
    await notify([{ userIds: await staffToAlert(db, trip.institutionId), institutionId: trip.institutionId, title: 'A bus trip was stopped automatically', message: `Bus ${trip.vehicle?.vehicleNumber || ''} was still "on trip" after 3 hours — tracking was switched off.`, link: '/admin/transport/live' }]);
  }
  return true;
};

/**
 * Positions from the driver's phone. points: [{ lat, lng, speedKmh?, heading?, accuracyM?, at? }] (up to 300,
 * sent in batches — the phone queues them while offline). Then the alerts / automatic end are checked.
 * → { status, endReason?, trackEverySec }
 */
const addLocations = async (db, { institutionId, staffId, tripId, points }) => {
  const trip = await loadDriverTrip(db, { institutionId, staffId, tripId });
  const settings = await settingsOf(db, institutionId);
  if (trip.status !== 'RUNNING') return { status: trip.status, endReason: trip.endReason, trackEverySec: settings.trackEverySec };
  if (!Array.isArray(points) || !points.length) throw new ValidationError('No positions sent');
  const now = Date.now();
  const clean = points.slice(0, 300)
    .map((p) => ({ lat: Number(p.lat), lng: Number(p.lng), speedKmh: p.speedKmh == null ? null : Number(p.speedKmh), heading: p.heading == null ? null : Number(p.heading), accuracyM: p.accuracyM == null ? null : Number(p.accuracyM), recordedAt: p.at ? new Date(p.at) : new Date() }))
    .filter((p) => validLatLng(p.lat, p.lng) && !(p.accuracyM > 500) && !Number.isNaN(p.recordedAt.getTime()) && p.recordedAt.getTime() <= now + 60000 && p.recordedAt >= trip.startedAt.getTime() - 60000)
    .sort((a, b) => a.recordedAt - b.recordedAt);
  if (!clean.length) return { status: 'RUNNING', trackEverySec: settings.trackEverySec, ignored: points.length };

  await db.busLocation.createMany({ data: clean.map((p) => ({ tripId, ...p, speedKmh: Number.isFinite(p.speedKmh) ? p.speedKmh : null, heading: Number.isFinite(p.heading) ? p.heading : null, accuracyM: Number.isFinite(p.accuracyM) ? p.accuracyM : null })) });

  // distance travelled + where it is now
  // a GPS glitch shows up as an impossible speed (> ~200 km/h) — such a hop is not counted as distance
  let dist = trip.distanceM;
  let prev = trip.lastLat != null ? { lat: trip.lastLat, lng: trip.lastLng, recordedAt: trip.lastAt ? new Date(trip.lastAt) : null } : null;
  for (const p of clean) {
    if (prev) {
      const d = distanceM(prev, p);
      const secs = prev.recordedAt ? (p.recordedAt - prev.recordedAt) / 1000 : 0;
      if (secs > 0 ? d / secs <= 55 : d < 300) dist += d;
    }
    prev = p;
  }
  const last = clean[clean.length - 1];
  let speed = Number.isFinite(last.speedKmh) ? last.speedKmh : null;
  if (speed == null && clean.length > 1) {
    const a = clean[clean.length - 2];
    const secs = (last.recordedAt - a.recordedAt) / 1000;
    if (secs > 0) speed = Math.round((distanceM(a, last) / secs) * 3.6 * 10) / 10;
  }
  let leftCampus = trip.leftCampus;
  if (settings.campus && clean.some((p) => distanceM(p, settings.campus) > settings.campusRadiusM * 1.5)) leftCampus = true;
  await db.busTrip.update({ where: { id: tripId }, data: { lastLat: last.lat, lastLng: last.lng, lastSpeedKmh: speed, lastAt: last.recordedAt, distanceM: Math.round(dist), leftCampus } });

  const fresh = { ...trip, lastLat: last.lat, lastLng: last.lng, lastSpeedKmh: speed, lastAt: last.recordedAt, leftCampus };
  const ended = await evaluate(db, fresh, settings, clean);
  return { status: ended ? 'ENDED' : 'RUNNING', ...(ended ? { endReason: ended } : {}), trackEverySec: settings.trackEverySec, saved: clean.length };
};

/** Alerts and the automatic end for a running trip at its latest position. → end reason or null. */
const evaluate = async (db, trip, settings, path = null) => {
  const here = { lat: trip.lastLat, lng: trip.lastLng };
  // every position of the batch counts for "near" (a phone that was offline sends several at once)
  const seen = path && path.length ? path : [here];
  const stops = trip.routeId ? orderedStops(await db.routeStop.findMany({ where: { routeId: trip.routeId } }), trip.session) : [];

  // "bus is near your stop" — once per stop per trip
  const alerted = new Set(Array.isArray(trip.alerted) ? trip.alerted : []);
  const near = stops.filter((s) => !alerted.has(s.id) && seen.some((p) => distanceM(p, s) <= settings.nearStopM));
  if (near.length) {
    const fams = await familiesOf(db, { routeId: trip.routeId, stopIds: near.map((s) => s.id) });
    const speed = Math.max(MIN_SPEED_KMH, trip.lastSpeedKmh || 0);
    await notify(near.map((s) => {
      const mins = Math.max(1, Math.round(((Math.min(distanceM(here, s), settings.nearStopM) * ROAD_FACTOR) / 1000 / speed) * 60));
      return {
        userIds: [...new Set(fams.filter((f) => f.stopId === s.id).flatMap((f) => f.userIds))], institutionId: trip.institutionId,
        title: `Bus ${trip.vehicle.vehicleNumber} is near ${s.name}`,
        message: trip.session === 'MORNING' ? `About ${mins} min away — please be ready at the stop.` : `About ${mins} min away from your stop.`, link: '/student/transport',
      };
    }));
    near.forEach((s) => alerted.add(s.id));
    await db.busTrip.update({ where: { id: trip.id }, data: { alerted: [...alerted] } });
  }

  // over-speed — the school is told, at most every 10 minutes
  if (trip.lastSpeedKmh > settings.speedLimitKmh && (!trip.speedAlertAt || Date.now() - new Date(trip.speedAlertAt).getTime() > 10 * 60000)) {
    await notify([{ userIds: await staffToAlert(db, trip.institutionId), institutionId: trip.institutionId, title: `Bus ${trip.vehicle.vehicleNumber} over-speeding`, message: `${Math.round(trip.lastSpeedKmh)} km/h (limit ${settings.speedLimitKmh}) at ${istHM()}.`, link: '/admin/transport/live' }]);
    await db.busTrip.update({ where: { id: trip.id }, data: { speedAlertAt: new Date() } });
  }

  // automatic end
  let reason = null;
  if (Date.now() - new Date(trip.startedAt).getTime() > MAX_TRIP_MS) reason = 'TIMEOUT';
  else if (settings.campus && trip.leftCampus && distanceM(here, settings.campus) <= settings.campusRadiusM) reason = trip.session === 'MORNING' ? 'REACHED_CAMPUS' : 'RETURNED_TO_CAMPUS';
  // evening: at the last stop, once the bus has left the campus (or, with no campus pin, has passed most stops)
  else if (trip.session === 'EVENING' && stops.length && distanceM(here, stops[stops.length - 1]) <= LAST_STOP_M
    && (trip.leftCampus || alerted.size >= stops.length - 1)) reason = 'LAST_STOP';
  if (reason) { await endTrip(db, trip, reason); return reason; }
  return null;
};

const endByDriver = async (db, { institutionId, staffId, tripId }) => {
  const trip = await loadDriverTrip(db, { institutionId, staffId, tripId });
  if (trip.status !== 'RUNNING') return { status: 'ENDED', endReason: trip.endReason };
  await endTrip(db, trip, 'DRIVER');
  return { status: 'ENDED', endReason: 'DRIVER' };
};

// ------------------------------------------------------------------ watching
const signalOf = (trip, now = Date.now()) => (!trip.lastAt ? 'WAITING' : now - new Date(trip.lastAt).getTime() > LIVE_SECONDS * 1000 ? 'SIGNAL_LOST' : 'LIVE');

/** School view: every bus — running (with position) or not started today. */
const liveBuses = async (db, institutionId) => {
  const [vehicles, settings] = await Promise.all([
    db.vehicle.findMany({ where: { institutionId }, select: { id: true, vehicleNumber: true, driverName: true, driverPhone: true, driverStaffId: true, routes: { select: { id: true, routeName: true } } }, orderBy: { vehicleNumber: 'asc' } }),
    settingsOf(db, institutionId),
  ]);
  const running = await db.busTrip.findMany({ where: { institutionId, status: 'RUNNING' } });
  const staff = await db.staff.findMany({ where: { id: { in: vehicles.map((v) => v.driverStaffId).filter(Boolean) } }, select: { id: true, firstName: true, lastName: true, user: { select: { mobile: true } } } });
  const staffBy = new Map(staff.map((s) => [s.id, s]));
  const now = Date.now();
  return {
    campus: settings.campus, campusRadiusM: settings.campusRadiusM, trackEverySec: settings.trackEverySec,
    buses: vehicles.map((v) => {
      const t = running.find((r) => r.vehicleId === v.id);
      const d = staffBy.get(v.driverStaffId);
      return {
        vehicleId: v.id, vehicleNumber: v.vehicleNumber, routes: v.routes.map((r) => r.routeName),
        driver: d ? `${d.firstName} ${d.lastName}`.trim() : v.driverName || null, driverPhone: d?.user?.mobile || v.driverPhone || null, driverLinked: Boolean(d),
        trip: t ? {
          id: t.id, session: t.session, startedAt: t.startedAt, lat: t.lastLat, lng: t.lastLng, speedKmh: t.lastSpeedKmh, lastAt: t.lastAt,
          distanceKm: Math.round(t.distanceM / 100) / 10, signal: signalOf(t, now), routeId: t.routeId,
        } : null,
      };
    }),
  };
};

/**
 * A family's view: their child's bus, stop and route on the map, and while a trip runs the bus position,
 * a short trail and the arrival estimate at their stop. Only the child's own route is ever returned.
 */
const myBus = async (db, { institutionId, studentId }) => {
  const m = await db.studentTransportMapping.findFirst({
    where: { studentId, student: { institutionId } },
    select: { pickupPoint: true, stopId: true, route: { select: { id: true, routeName: true, vehicleId: true, stops: { orderBy: { seq: 'asc' } }, vehicle: { select: { id: true, vehicleNumber: true, driverName: true, driverPhone: true } } } } },
  });
  if (!m) return { enrolled: false };
  const settings = await settingsOf(db, institutionId);
  const stop = m.route.stops.find((s) => s.id === m.stopId) || null;
  const trip = m.route.vehicleId ? await db.busTrip.findFirst({ where: { vehicleId: m.route.vehicleId, status: 'RUNNING' }, orderBy: { startedAt: 'desc' } }) : null;
  let eta = null;
  let trail = [];
  if (trip && trip.lastLat != null) {
    trail = (await db.busLocation.findMany({ where: { tripId: trip.id }, orderBy: { recordedAt: 'desc' }, take: 60, select: { lat: true, lng: true } })).reverse();
    if (stop) {
      const km = (distanceM({ lat: trip.lastLat, lng: trip.lastLng }, stop) * ROAD_FACTOR) / 1000;
      eta = { distanceKm: Math.round(km * 10) / 10, minutes: Math.max(1, Math.round((km / Math.max(MIN_SPEED_KMH, trip.lastSpeedKmh || 0)) * 60)) };
    }
  }
  return {
    enrolled: true,
    route: { id: m.route.id, name: m.route.routeName, stops: m.route.stops.map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, seq: s.seq, morningTime: s.morningTime, eveningTime: s.eveningTime })) },
    pickupPoint: m.pickupPoint, stop: stop ? { id: stop.id, name: stop.name, lat: stop.lat, lng: stop.lng, morningTime: stop.morningTime, eveningTime: stop.eveningTime } : null,
    vehicle: m.route.vehicle ? { number: m.route.vehicle.vehicleNumber, driverName: m.route.vehicle.driverName, driverPhone: m.route.vehicle.driverPhone } : null,
    campus: settings.campus,
    trip: trip ? { session: trip.session, startedAt: trip.startedAt, lat: trip.lastLat, lng: trip.lastLng, speedKmh: trip.lastSpeedKmh, lastAt: trip.lastAt, signal: signalOf(trip) } : null,
    trail, eta,
  };
};

const tripHistory = async (db, institutionId, { date, vehicleId } = {}) => {
  const where = { institutionId, ...(vehicleId ? { vehicleId } : {}) };
  if (date) { const d = new Date(date); const e = new Date(d); e.setDate(e.getDate() + 1); where.startedAt = { gte: d, lt: e }; }
  const trips = await db.busTrip.findMany({ where, orderBy: { startedAt: 'desc' }, take: 200, include: { vehicle: { select: { vehicleNumber: true } }, _count: { select: { locations: true } } } });
  return trips.map((t) => ({ id: t.id, vehicleNumber: t.vehicle.vehicleNumber, session: t.session, status: t.status, startedAt: t.startedAt, endedAt: t.endedAt, endReason: t.endReason, distanceKm: Math.round(t.distanceM / 100) / 10, points: t._count.locations }));
};

/** One trip's path for the replay (thinned to at most 2,000 points). */
const tripPath = async (db, institutionId, tripId) => {
  const trip = await db.busTrip.findFirst({ where: { id: tripId, institutionId }, include: { vehicle: { select: { vehicleNumber: true } } } });
  if (!trip) throw new NotFoundError('Trip not found');
  const pts = await db.busLocation.findMany({ where: { tripId }, orderBy: { recordedAt: 'asc' }, select: { lat: true, lng: true, speedKmh: true, recordedAt: true } });
  const step = Math.max(1, Math.ceil(pts.length / 2000));
  const stops = trip.routeId ? await db.routeStop.findMany({ where: { routeId: trip.routeId }, orderBy: { seq: 'asc' } }) : [];
  return { trip: { id: trip.id, vehicleNumber: trip.vehicle.vehicleNumber, session: trip.session, startedAt: trip.startedAt, endedAt: trip.endedAt, endReason: trip.endReason, distanceKm: Math.round(trip.distanceM / 100) / 10 }, points: pts.filter((_, i) => i % step === 0 || i === pts.length - 1), stops };
};

// ------------------------------------------------------------------ setting up
const saveSettings = async (db, institutionId, body = {}) => {
  const data = {};
  if (body.campusLat !== undefined || body.campusLng !== undefined) {
    const lat = body.campusLat === null ? null : Number(body.campusLat);
    const lng = body.campusLng === null ? null : Number(body.campusLng);
    if (lat !== null && !validLatLng(lat, lng)) throw new ValidationError('Pick the campus on the map');
    Object.assign(data, { campusLat: lat, campusLng: lng });
  }
  const int = (k, min, max, label) => { if (body[k] === undefined) return; const n = parseInt(body[k], 10); if (!(n >= min && n <= max)) throw new ValidationError(`${label} must be ${min}–${max}`); data[k] = n; };
  int('campusRadiusM', 50, 2000, 'Campus radius (m)');
  int('busNearStopM', 200, 10000, '"Near your stop" distance (m)');
  int('busSpeedLimitKmh', 20, 120, 'Speed limit (km/h)');
  int('busTrackEverySec', 1, 60, 'Send the position every (seconds)');
  await db.institutionSettings.upsert({ where: { institutionId }, update: data, create: { institutionId, ...data } });
  return settingsOf(db, institutionId);
};

/** Replaces a route's stops with the list given (in order). Existing stops keep their id (students stay linked). */
const setRouteStops = async (db, institutionId, routeId, stops) => {
  const route = await db.transportRoute.findFirst({ where: { id: routeId, institutionId }, select: { id: true } });
  if (!route) throw new NotFoundError('Route not found');
  if (!Array.isArray(stops)) throw new ValidationError('stops must be a list');
  if (stops.length > 100) throw new ValidationError('At most 100 stops per route');
  const hm = (v) => (v == null || v === '' ? null : /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : (() => { throw new ValidationError(`Time "${v}" must be HH:MM`); })());
  const clean = stops.map((s, i) => {
    const lat = Number(s.lat); const lng = Number(s.lng);
    if (!String(s.name || '').trim()) throw new ValidationError(`Stop ${i + 1} needs a name`);
    if (!validLatLng(lat, lng)) throw new ValidationError(`Put stop "${s.name}" on the map`);
    return { id: s.id || null, name: String(s.name).trim().slice(0, 80), lat, lng, seq: i + 1, morningTime: hm(s.morningTime), eveningTime: hm(s.eveningTime) };
  });
  const existing = await db.routeStop.findMany({ where: { routeId }, select: { id: true } });
  const keep = new Set(clean.filter((s) => s.id).map((s) => s.id));
  await db.$transaction(async (tx) => {
    await tx.routeStop.deleteMany({ where: { routeId, id: { in: existing.map((e) => e.id).filter((id) => !keep.has(id)) } } });
    for (const s of clean) {
      const data = { name: s.name, lat: s.lat, lng: s.lng, seq: s.seq, morningTime: s.morningTime, eveningTime: s.eveningTime };
      if (s.id && existing.some((e) => e.id === s.id)) await tx.routeStop.update({ where: { id: s.id }, data });
      else await tx.routeStop.create({ data: { ...data, institutionId, routeId } });
    }
  });
  return db.routeStop.findMany({ where: { routeId }, orderBy: { seq: 'asc' } });
};

const assignStop = async (db, institutionId, { studentId, stopId }) => {
  const m = await db.studentTransportMapping.findFirst({ where: { studentId, student: { institutionId } }, select: { id: true, routeId: true } });
  if (!m) throw new NotFoundError('This student is not on a bus route');
  if (stopId) {
    const s = await db.routeStop.findFirst({ where: { id: stopId, routeId: m.routeId } });
    if (!s) throw new ValidationError('That stop is not on the student\'s route');
  }
  return db.studentTransportMapping.update({ where: { id: m.id }, data: { stopId: stopId || null } });
};

const setDriver = async (db, institutionId, { vehicleId, staffId }) => {
  const v = await db.vehicle.findFirst({ where: { id: vehicleId, institutionId }, select: { id: true } });
  if (!v) throw new NotFoundError('Vehicle not found');
  if (staffId) {
    const s = await db.staff.findFirst({ where: { id: staffId, institutionId }, select: { id: true, firstName: true, lastName: true, user: { select: { mobile: true } } } });
    if (!s) throw new ValidationError('Staff member not found in this institution');
    return db.vehicle.update({ where: { id: vehicleId }, data: { driverStaffId: staffId, driverName: `${s.firstName} ${s.lastName}`.trim(), ...(s.user?.mobile ? { driverPhone: s.user.mobile } : {}) } });
  }
  return db.vehicle.update({ where: { id: vehicleId }, data: { driverStaffId: null } });
};

// ------------------------------------------------------------------ housekeeping (job)
/** Ends trips running over 3 hours, warns about buses not started on time, deletes positions older than 30 days. */
const housekeeping = async (db, now = new Date()) => {
  const out = { timedOut: 0, lateAlerts: 0, pruned: 0 };
  const old = await db.busTrip.findMany({ where: { status: 'RUNNING', startedAt: { lt: new Date(now.getTime() - MAX_TRIP_MS) } }, include: { vehicle: { select: { vehicleNumber: true } } } });
  for (const t of old) if (await endTrip(db, t, 'TIMEOUT')) out.timedOut += 1;

  // morning bus not started 10 minutes after its first stop's time — once a day per route
  const hm = istHM(now);
  const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0);
  const firstStops = await db.routeStop.findMany({ where: { seq: 1, morningTime: { not: null } }, select: { institutionId: true, morningTime: true, route: { select: { id: true, routeName: true, vehicleId: true, vehicle: { select: { vehicleNumber: true } } } } } });
  for (const s of firstStops) {
    if (!s.route.vehicleId) continue;
    const [h, m] = s.morningTime.split(':').map(Number);
    const late = new Date(0, 0, 0, h, m + 10);
    const lateHM = `${String(late.getHours()).padStart(2, '0')}:${String(late.getMinutes()).padStart(2, '0')}`;
    if (hm < lateHM || istHour(now) >= 12) continue;
    const started = await db.busTrip.count({ where: { vehicleId: s.route.vehicleId, session: 'MORNING', startedAt: { gte: startOfDay } } });
    if (started) continue;
    const ids = await staffToAlert(db, s.institutionId);
    const told = await db.notification.count({ where: { userId: { in: ids }, type: 'BUS_LATE', createdAt: { gte: startOfDay }, message: { contains: s.route.routeName } } });
    if (told) continue;
    await notify([{ userIds: ids, institutionId: s.institutionId, type: 'BUS_LATE', title: `Bus ${s.route.vehicle.vehicleNumber} has not started`, message: `${s.route.routeName}: the first stop is at ${s.morningTime} and the morning trip has not started.`, link: '/admin/transport/live' }]);
    out.lateAlerts += 1;
  }

  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86400000);
  out.pruned = (await db.busLocation.deleteMany({ where: { recordedAt: { lt: cutoff } } })).count;
  return out;
};

module.exports = {
  distanceM, orderedStops, settingsOf, saveSettings,
  driverToday, startTrip, addLocations, endByDriver, endTrip, evaluate,
  liveBuses, myBus, tripHistory, tripPath, setRouteStops, assignStop, setDriver, housekeeping,
  MAX_TRIP_MS, LIVE_SECONDS,
};
