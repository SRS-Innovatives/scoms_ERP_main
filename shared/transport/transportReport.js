/**
 * Transport Report (Institute Admin → Reports → Transport Report) — one school's transport at a glance:
 *   summary   routes, buses, students on transport, seats filled, expected fare a month
 *   routes    per route: bus, driver, stops, students, capacity, seats free / overfull, fare
 *   papers    driver licence / FC / insurance expired or due within 30 days
 *   trips     per bus, in a date range (live bus tracking): morning / evening trips, km, average time,
 *             trips the driver forgot to end (closed automatically)
 *   noStop    students on a route with no stop marked on the map (their families get no "bus is near" alert)
 *
 * Fares are EXPECTED amounts (route fare × students on it), not money collected — that is in the Fee reports.
 * Only active students count. Everything is filtered by institutionId.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const DUE_SOON_DAYS = 30;
const IST_OFFSET = '+05:30';

const round1 = (n) => Math.round(n * 10) / 10;
const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** "YYYY-MM-DD" (India) → start of that day, or null if not a real date. */
const startOfIndiaDay = (key) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key || ''))) return null;
  const d = new Date(`${key}T00:00:00${IST_OFFSET}`);
  return Number.isNaN(d.getTime()) || dayKey(d) !== key ? null : d;
};

const PAPERS = [
  { field: 'licenseExpiryDate', label: 'Driver licence' },
  { field: 'fcExpiryDate', label: 'Fitness certificate (FC)' },
  { field: 'insuranceExpiryDate', label: 'Insurance' },
];

/**
 * @param {object} db  Prisma client
 * @param {string} institutionId
 * @param {{ from?: string, to?: string, routeId?: string, now?: Date }} opts  from/to = "YYYY-MM-DD" (India), for trips
 */
const buildTransportReport = async (db, institutionId, { from, to, routeId, now = new Date() } = {}) => {
  const todayKey = dayKey(now);
  const toKey = startOfIndiaDay(to) ? to : todayKey;
  const fromKey = startOfIndiaDay(from) ? from : dayKey(new Date(startOfIndiaDay(toKey).getTime() - 29 * DAY_MS));
  if (startOfIndiaDay(fromKey) > startOfIndiaDay(toKey)) {
    const { ValidationError } = require('../errors/customErrors');
    throw new ValidationError('The "from" date is after the "to" date');
  }
  const rangeStart = startOfIndiaDay(fromKey);
  const rangeEnd = new Date(startOfIndiaDay(toKey).getTime() + DAY_MS);

  const routeWhere = { institutionId, ...(routeId ? { id: routeId } : {}) };
  const [routes, vehicles] = await Promise.all([
    db.transportRoute.findMany({
      where: routeWhere,
      orderBy: { routeName: 'asc' },
      select: {
        id: true, routeName: true, startPoint: true, endPoint: true, monthlyFare: true, vehicleId: true,
        vehicle: { select: { id: true, vehicleNumber: true, capacity: true, driverName: true, driverPhone: true } },
        _count: { select: { stops: true } },
        mappings: {
          where: { student: { status: 'ACTIVE', deletedAt: null } },
          select: {
            stopId: true, pickupPoint: true,
            student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true } },
          },
        },
      },
    }),
    db.vehicle.findMany({
      where: { institutionId },
      orderBy: { vehicleNumber: 'asc' },
      select: { id: true, vehicleNumber: true, vehicleType: true, capacity: true, driverName: true, licenseExpiryDate: true, fcExpiryDate: true, insuranceExpiryDate: true },
    }),
  ]);

  // ---- routes
  const routeRows = routes.map((r) => {
    const students = r.mappings.length;
    const capacity = r.vehicle?.capacity ?? null;
    return {
      id: r.id,
      routeName: r.routeName,
      from: r.startPoint,
      to: r.endPoint,
      vehicleNumber: r.vehicle?.vehicleNumber || null,
      driverName: r.vehicle?.driverName || null,
      driverPhone: r.vehicle?.driverPhone || null,
      stops: r._count.stops,
      students,
      capacity,
      seatsFree: capacity == null ? null : capacity - students,
      overfull: capacity != null && students > capacity,
      monthlyFare: r.monthlyFare || 0,
      expectedMonthly: Math.round((r.monthlyFare || 0) * students),
    };
  });

  // ---- summary (seats per route run: a bus that does two routes does them one after the other)
  const studentsOnTransport = routeRows.reduce((t, r) => t + r.students, 0);
  const withBus = routeRows.filter((r) => r.capacity != null);
  const seats = withBus.reduce((t, r) => t + r.capacity, 0);
  const studentsOnABus = withBus.reduce((t, r) => t + r.students, 0);
  const summary = {
    routes: routeRows.length,
    vehicles: vehicles.length,
    studentsOnTransport,
    seats,
    seatsFilledPercent: seats ? round1((studentsOnABus / seats) * 100) : null,
    routesWithoutBus: routeRows.filter((r) => !r.vehicleNumber).length,
    overfullRoutes: routeRows.filter((r) => r.overfull).length,
    expectedMonthly: routeRows.reduce((t, r) => t + r.expectedMonthly, 0),
  };

  // ---- bus papers expired / due within 30 days
  const today = startOfIndiaDay(todayKey);
  const soon = new Date(today.getTime() + (DUE_SOON_DAYS + 1) * DAY_MS);
  const papers = [];
  for (const v of vehicles) {
    for (const p of PAPERS) {
      const at = v[p.field];
      if (!at) continue;
      const d = new Date(at);
      if (d >= soon) continue;
      const days = Math.round((startOfIndiaDay(dayKey(d)) - today) / DAY_MS);
      papers.push({ key: `${v.id}-${p.field}`, vehicleId: v.id, vehicleNumber: v.vehicleNumber, driverName: v.driverName, paper: p.label, expiresOn: dayKey(d), daysLeft: days, status: days < 0 ? 'EXPIRED' : 'DUE_SOON' });
    }
  }
  papers.sort((a, b) => a.daysLeft - b.daysLeft);

  // ---- trips in the range (live bus tracking)
  const trips = await db.busTrip.findMany({
    where: {
      institutionId,
      startedAt: { gte: rangeStart, lt: rangeEnd },
      ...(routeId ? { routeId } : {}),
    },
    select: { vehicleId: true, session: true, status: true, startedAt: true, endedAt: true, endReason: true, distanceM: true },
  });
  const byBus = new Map();
  for (const t of trips) {
    const s = byBus.get(t.vehicleId) || { morning: 0, evening: 0, running: 0, forgotToEnd: 0, distanceM: 0, minutes: 0, ended: 0 };
    if (t.session === 'EVENING') s.evening += 1; else s.morning += 1;
    if (t.status === 'RUNNING') s.running += 1;
    if (t.endReason === 'TIMEOUT') s.forgotToEnd += 1;
    s.distanceM += t.distanceM || 0;
    if (t.endedAt && t.endReason !== 'TIMEOUT') { s.minutes += (new Date(t.endedAt) - new Date(t.startedAt)) / 60000; s.ended += 1; }
    byBus.set(t.vehicleId, s);
  }
  const vehicleById = new Map(vehicles.map((v) => [v.id, v]));
  const tripRows = [...byBus.entries()].map(([vehicleId, s]) => ({
    vehicleId,
    vehicleNumber: vehicleById.get(vehicleId)?.vehicleNumber || '—',
    driverName: vehicleById.get(vehicleId)?.driverName || null,
    trips: s.morning + s.evening,
    morning: s.morning,
    evening: s.evening,
    km: round1(s.distanceM / 1000),
    averageMinutes: s.ended ? Math.round(s.minutes / s.ended) : null,
    forgotToEnd: s.forgotToEnd,
    running: s.running,
  })).sort((a, b) => a.vehicleNumber.localeCompare(b.vehicleNumber));

  // ---- students with no stop on the map
  const noStop = routes.flatMap((r) => r.mappings.filter((m) => !m.stopId).map((m) => ({
    studentId: m.student.id,
    name: `${m.student.firstName} ${m.student.lastName || ''}`.trim(),
    admissionNumber: m.student.admissionNumber,
    routeName: r.routeName,
    pickupPoint: m.pickupPoint,
  })));

  return { range: { from: fromKey, to: toKey }, summary, routes: routeRows, papers, trips: tripRows, noStop };
};

module.exports = { buildTransportReport, startOfIndiaDay, DUE_SOON_DAYS };
