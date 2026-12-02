/**
 * Transport Report (shared/transport/transportReport.js; Institute Admin → Reports → Transport Report).
 *   - route-wise students, seats free and the "overfull" warning; a route with no bus,
 *   - summary: seats counted once per bus, seats filled %, expected fare a month (fare × students),
 *   - only active students count; another school's routes, buses and trips never appear,
 *   - bus papers expired / due within 30 days (and not later ones),
 *   - trips per bus in the date range: morning/evening, km, average time, "not ended by driver",
 *   - students with no stop on the map; a route filter; a bad date range is refused,
 *   - the menu item opens this report (not Bus Route Management) and the endpoint is wired.
 *
 * No database: an in-memory stand-in for the few Prisma calls the report makes.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { buildTransportReport } = require('../shared/transport/transportReport');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push(`  ok   ${name}`);
  } catch (err) {
    failures += 1;
    results.push(`  FAIL ${name}\n       ${err.message}`);
  }
};

const NOW = new Date('2026-12-01T06:00:00Z'); // 1 Dec 2026, 11:30 India
const d = (key) => new Date(`${key}T00:00:00+05:30`);
const student = (id, status = 'ACTIVE', deletedAt = null) => ({ id, firstName: 'Kid', lastName: id, admissionNumber: `ADM-${id}`, status, deletedAt });

const data = () => {
  const vehicles = [
    { id: 'V1', institutionId: 'I1', vehicleNumber: 'TN01 AB 1111', vehicleType: 'BUS', capacity: 3, driverName: 'Ravi', driverPhone: '9000000001', licenseExpiryDate: d('2026-11-20'), fcExpiryDate: d('2026-12-15'), insuranceExpiryDate: d('2027-06-01') },
    { id: 'V2', institutionId: 'I1', vehicleNumber: 'TN01 AB 2222', vehicleType: 'VAN', capacity: 10, driverName: 'Mani', driverPhone: null, licenseExpiryDate: null, fcExpiryDate: d('2026-12-01'), insuranceExpiryDate: d('2026-12-31') },
    { id: 'VX', institutionId: 'I2', vehicleNumber: 'OTHER SCHOOL', capacity: 50, licenseExpiryDate: d('2026-11-01') },
  ];
  const routes = [
    { id: 'R1', institutionId: 'I1', routeName: 'Anna Nagar', startPoint: 'Anna Nagar', endPoint: 'Campus', monthlyFare: 1500, vehicleId: 'V1', stops: 4,
      mappings: [
        { stopId: 'S1', pickupPoint: 'Tower', student: student('A') },
        { stopId: null, pickupPoint: 'Park', student: student('B') },
        { stopId: 'S2', pickupPoint: '', student: student('C') },
        { stopId: 'S2', pickupPoint: '', student: student('D') },
        { stopId: 'S2', pickupPoint: '', student: student('E', 'INACTIVE') }, // left — does not count
        { stopId: 'S2', pickupPoint: '', student: student('F', 'ACTIVE', new Date()) }, // deleted
      ] },
    { id: 'R2', institutionId: 'I1', routeName: 'Velachery', startPoint: 'Velachery', endPoint: 'Campus', monthlyFare: 1200, vehicleId: 'V1', stops: 2,
      mappings: [{ stopId: 'S9', pickupPoint: '', student: student('G') }] },
    { id: 'R3', institutionId: 'I1', routeName: 'Adyar', startPoint: 'Adyar', endPoint: 'Campus', monthlyFare: 1000, vehicleId: null, stops: 0,
      mappings: [{ stopId: null, pickupPoint: 'Bridge', student: student('H') }] },
    { id: 'RX', institutionId: 'I2', routeName: 'Other school', startPoint: 'x', endPoint: 'y', monthlyFare: 9999, vehicleId: 'VX', stops: 1,
      mappings: [{ stopId: null, pickupPoint: '', student: student('Z') }] },
  ];
  const at = (key, hhmm) => new Date(`${key}T${hhmm}:00+05:30`);
  const trips = [
    { institutionId: 'I1', vehicleId: 'V1', routeId: 'R1', session: 'MORNING', status: 'ENDED', startedAt: at('2026-11-30', '07:00'), endedAt: at('2026-11-30', '07:50'), endReason: 'REACHED_CAMPUS', distanceM: 12300 },
    { institutionId: 'I1', vehicleId: 'V1', routeId: 'R1', session: 'EVENING', status: 'ENDED', startedAt: at('2026-11-30', '16:00'), endedAt: at('2026-11-30', '16:30'), endReason: 'LAST_STOP', distanceM: 11700 },
    { institutionId: 'I1', vehicleId: 'V1', routeId: 'R1', session: 'MORNING', status: 'ENDED', startedAt: at('2026-11-29', '07:00'), endedAt: at('2026-11-29', '10:00'), endReason: 'TIMEOUT', distanceM: 5000 },
    { institutionId: 'I1', vehicleId: 'V2', routeId: 'R2', session: 'MORNING', status: 'RUNNING', startedAt: at('2026-12-01', '07:10'), endedAt: null, endReason: null, distanceM: 2000 },
    { institutionId: 'I1', vehicleId: 'V1', routeId: 'R1', session: 'MORNING', status: 'ENDED', startedAt: at('2026-10-01', '07:00'), endedAt: at('2026-10-01', '07:40'), endReason: 'REACHED_CAMPUS', distanceM: 9000 }, // outside the range
    { institutionId: 'I2', vehicleId: 'VX', routeId: 'RX', session: 'MORNING', status: 'ENDED', startedAt: at('2026-11-30', '07:00'), endedAt: at('2026-11-30', '08:00'), endReason: 'LAST_STOP', distanceM: 50000 },
  ];
  const byId = new Map(vehicles.map((v) => [v.id, v]));
  const activeMapping = (m) => m.student.status === 'ACTIVE' && !m.student.deletedAt;
  return {
    transportRoute: {
      findMany: async ({ where }) => routes
        .filter((r) => r.institutionId === where.institutionId && (!where.id || r.id === where.id))
        .sort((a, b) => a.routeName.localeCompare(b.routeName))
        .map((r) => ({ ...r, vehicle: r.vehicleId ? byId.get(r.vehicleId) : null, _count: { stops: r.stops }, mappings: r.mappings.filter(activeMapping) })),
    },
    vehicle: { findMany: async ({ where }) => vehicles.filter((v) => v.institutionId === where.institutionId) },
    busTrip: {
      findMany: async ({ where }) => trips.filter((t) => t.institutionId === where.institutionId
        && t.startedAt >= where.startedAt.gte && t.startedAt < where.startedAt.lt
        && (!where.routeId || t.routeId === where.routeId)),
    },
  };
};

(async () => {
  await test('route-wise: students (active only), seats free, overfull, a route with no bus, expected fare', async () => {
    const r = await buildTransportReport(data(), 'I1', { now: NOW });
    assert.deepStrictEqual(r.routes.map((x) => x.routeName), ['Adyar', 'Anna Nagar', 'Velachery'], 'sorted, own school only');
    const anna = r.routes.find((x) => x.routeName === 'Anna Nagar');
    assert.deepStrictEqual([anna.students, anna.capacity, anna.seatsFree, anna.overfull], [4, 3, -1, true], 'inactive and deleted students left out');
    assert.strictEqual(anna.expectedMonthly, 6000);
    assert.strictEqual(anna.stops, 4);
    assert.strictEqual(anna.driverName, 'Ravi');
    const adyar = r.routes.find((x) => x.routeName === 'Adyar');
    assert.deepStrictEqual([adyar.vehicleNumber, adyar.capacity, adyar.seatsFree, adyar.overfull], [null, null, null, false]);
  });

  await test('summary: seats per route run (a bus doing two routes counts for each); seats filled %; totals', async () => {
    const { summary } = await buildTransportReport(data(), 'I1', { now: NOW });
    assert.strictEqual(summary.routes, 3);
    assert.strictEqual(summary.vehicles, 2);
    assert.strictEqual(summary.studentsOnTransport, 6);
    assert.strictEqual(summary.seats, 6, 'V1 (3 seats) runs Anna Nagar and Velachery; Adyar has no bus');
    assert.strictEqual(summary.seatsFilledPercent, 83.3, '5 students on a bus / 6 seats');
    assert.strictEqual(summary.routesWithoutBus, 1);
    assert.strictEqual(summary.overfullRoutes, 1);
    assert.strictEqual(summary.expectedMonthly, 6000 + 1200 + 1000);
  });

  await test('bus papers: expired and due within 30 days, soonest first; later ones and empty dates left out', async () => {
    const { papers } = await buildTransportReport(data(), 'I1', { now: NOW });
    assert.deepStrictEqual(papers.map((p) => `${p.vehicleNumber}|${p.paper}|${p.status}|${p.daysLeft}`), [
      'TN01 AB 1111|Driver licence|EXPIRED|-11',
      'TN01 AB 2222|Fitness certificate (FC)|DUE_SOON|0',
      'TN01 AB 1111|Fitness certificate (FC)|DUE_SOON|14',
      'TN01 AB 2222|Insurance|DUE_SOON|30',
    ]);
    assert.ok(papers.every((p) => p.key), 'each row has a key');
    assert.ok(!papers.some((p) => p.vehicleNumber === 'OTHER SCHOOL'));
  });

  await test('trips: per bus in the range — morning/evening, km, average time without forgotten trips', async () => {
    const { trips, range } = await buildTransportReport(data(), 'I1', { now: NOW });
    assert.deepStrictEqual(range, { from: '2026-11-02', to: '2026-12-01' }, 'default: the last 30 days');
    assert.strictEqual(trips.length, 2, 'another school\'s trips never appear');
    const v1 = trips.find((t) => t.vehicleId === 'V1');
    assert.deepStrictEqual([v1.trips, v1.morning, v1.evening, v1.km, v1.averageMinutes, v1.forgotToEnd], [3, 2, 1, 29, 40, 1], 'Oct trip outside the range');
    const v2 = trips.find((t) => t.vehicleId === 'V2');
    assert.deepStrictEqual([v2.trips, v2.running, v2.averageMinutes], [1, 1, null], 'a running trip has no time yet');
  });

  await test('a chosen date range and route filter', async () => {
    const r = await buildTransportReport(data(), 'I1', { from: '2026-11-30', to: '2026-11-30', now: NOW });
    assert.strictEqual(r.trips.find((t) => t.vehicleId === 'V1').trips, 2, 'only 30 Nov');
    const one = await buildTransportReport(data(), 'I1', { routeId: 'R2', now: NOW });
    assert.deepStrictEqual(one.routes.map((x) => x.routeName), ['Velachery']);
    assert.deepStrictEqual(one.trips.map((t) => t.vehicleId), ['V2']);
    const other = await buildTransportReport(data(), 'I1', { routeId: 'RX', now: NOW });
    assert.strictEqual(other.routes.length, 0, 'another school\'s route id shows nothing');
    await assert.rejects(buildTransportReport(data(), 'I1', { from: '2026-12-05', to: '2026-12-01', now: NOW }), /"from" date is after/);
    const junk = await buildTransportReport(data(), 'I1', { from: 'yesterday', to: '2026-02-31', now: NOW });
    assert.deepStrictEqual(junk.range, { from: '2026-11-02', to: '2026-12-01' }, 'not-real dates fall back to the default');
  });

  await test('students with no stop on the map (active only, own school)', async () => {
    const { noStop } = await buildTransportReport(data(), 'I1', { now: NOW });
    assert.deepStrictEqual(noStop.map((s) => `${s.admissionNumber}|${s.routeName}|${s.pickupPoint}`), ['ADM-H|Adyar|Bridge', 'ADM-B|Anna Nagar|Park']);
  });

  await test('an empty school: zeros, no division by zero', async () => {
    const empty = { transportRoute: { findMany: async () => [] }, vehicle: { findMany: async () => [] }, busTrip: { findMany: async () => [] } };
    const r = await buildTransportReport(empty, 'I1', { now: NOW });
    assert.deepStrictEqual([r.summary.routes, r.summary.seats, r.summary.seatsFilledPercent, r.summary.expectedMonthly], [0, 0, null, 0]);
    assert.deepStrictEqual([r.routes, r.papers, r.trips, r.noStop], [[], [], [], []]);
  });

  await test('wiring: the menu opens the real report; the endpoint sits behind the Transport module', () => {
    const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');
    const page = read('../IntituteAdmin_module_frontend/src/pages/reports/TransportReportPage.jsx');
    assert.ok(!/RouteManagementPage/.test(page), 'no longer the route management page');
    assert.ok(/transportService\.getReport\(/.test(page));
    const routes = read('../IntituteAdmin_Backend/src/routes/apiRoutes.js');
    assert.ok(/router\.get\('\/transport\/report', shadowPermission\(PERMISSIONS\.TRANSPORT_MANAGE\), transportController\.getTransportReport\)/.test(routes));
    assert.ok(routes.indexOf("router.use('/transport', requireModule('transport'))") < routes.indexOf("'/transport/report'"), 'module guard comes first');
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
