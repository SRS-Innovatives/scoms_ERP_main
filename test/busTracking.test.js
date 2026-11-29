/**
 * Live bus tracking (shared/transport/liveTracking.js) against the real seeded database: a throw-away bus,
 * route, three stops and two students at different stops; a simulated drive for a morning and an evening
 * trip. Checks driver-only access, "started / near your stop / reached school" alerts going to the right
 * families only, over-speed alerts, the automatic ends, the family's own-bus view, history, the 3-hour
 * safety stop and the 30-day clean-up. Everything it creates (and the settings it changes) is put back.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const t = require('../shared/transport/liveTracking');
const { admitStudentWithinTx } = require('../IntituteAdmin_Backend/src/controllers/studentController');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.message}`); }
};
const tag = `bt${Date.now()}`;
const started = new Date();
// a straight road going north to the campus (≈ 111 m per 0.001° of latitude)
const CAMPUS = { lat: 28.6000, lng: 77.2000 };
// km south of the campus, each position stamped a little later than the one before (a bus at ~60 km/h)
let clock = Date.now() - 2 * 3600000;
const at = (km) => { clock += 60000; return { lat: CAMPUS.lat - km / 111, lng: CAMPUS.lng, at: new Date(clock) }; };
// each test trip is dated 2½ hours back so the positions (a minute apart) fall inside it, still under the 3-hour limit
const backdate = async (tripId) => { await prisma.busTrip.update({ where: { id: tripId }, data: { startedAt: new Date(Date.now() - 2.5 * 3600000) } }); clock = Date.now() - 2.4 * 3600000; };
const made = { students: [], users: [] };

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN' }, select: { id: true } });
  const driver = await prisma.staff.findFirst({ where: { institutionId: inst.id, user: { email: 'teacher@dpis-delhi.edu.in' } }, select: { id: true, userId: true } });
  const other = await prisma.staff.findFirst({ where: { institutionId: inst.id, NOT: { id: driver.id } }, select: { id: true } });
  const settingsBefore = await prisma.institutionSettings.findUnique({ where: { institutionId: inst.id } });
  const sec = await prisma.section.findFirst({ where: { semester: { course: { institutionId: inst.id } } }, select: { id: true, semester: { select: { courseId: true } } } });

  const vehicle = await prisma.vehicle.create({ data: { institutionId: inst.id, vehicleNumber: `DL-${tag}`, vehicleType: 'BUS', capacity: 40 } });
  const route = await prisma.transportRoute.create({ data: { institutionId: inst.id, vehicleId: vehicle.id, routeName: `Route ${tag}`, startPoint: 'South', endPoint: 'School', monthlyFare: 1000 } });
  const admit = async (first) => {
    const r = await prisma.$transaction((tx) => admitStudentWithinTx(tx, inst.id, admin.id, { firstName: first, lastName: tag, email: `${first}.${tag}@bus.test`, dob: '2013-01-01', gender: 'FEMALE', sectionId: sec.id, courseId: sec.semester.courseId, fatherName: `Dad ${first}`, parentPhone: `9${String(Date.now()).slice(-8)}${made.students.length}` }));
    made.students.push(r.student.id); made.users.push(r.user.id);
    const link = await prisma.parentStudent.findFirst({ where: { studentId: r.student.id }, select: { parent: { select: { userId: true } } } });
    return { student: r.student, userId: r.user.id, parentUserId: link.parent.userId };
  };
  const notes = (userId, text) => prisma.notification.count({ where: { userId, type: 'BUS', createdAt: { gte: started }, ...(text ? { title: { contains: text } } : {}) } });

  try {
    await t.saveSettings(prisma, inst.id, { campusLat: CAMPUS.lat, campusLng: CAMPUS.lng, campusRadiusM: 200, busNearStopM: 2000, busSpeedLimitKmh: 60, busTrackEverySec: 5 });
    const stops = await t.setRouteStops(prisma, inst.id, route.id, [
      { name: 'Far Stop', ...at(8), morningTime: '07:30' }, { name: 'Middle Stop', ...at(5) }, { name: 'Near Stop', ...at(2) },
    ]);
    const asha = await admit('Asha'); const bala = await admit('Bala');
    await prisma.studentTransportMapping.createMany({ data: [{ studentId: asha.student.id, routeId: route.id, pickupPoint: 'Far Stop' }, { studentId: bala.student.id, routeId: route.id, pickupPoint: 'Near Stop' }] });
    await t.assignStop(prisma, inst.id, { studentId: asha.student.id, stopId: stops[0].id });
    await t.assignStop(prisma, inst.id, { studentId: bala.student.id, stopId: stops[2].id });
    const ctx = { institutionId: inst.id, staffId: driver.id };

    await test('only the bus\'s own driver gets the Driver area', async () => {
      await t.setDriver(prisma, inst.id, { vehicleId: vehicle.id, staffId: driver.id });
      const d = await t.driverToday(prisma, ctx);
      assert.strictEqual(d.isDriver, true);
      assert.ok(d.vehicles.some((v) => v.id === vehicle.id && v.routes[0].stops.length === 3));
      assert.strictEqual(d.trackEverySec, 5);
      if (other) {
        const o = await t.driverToday(prisma, { institutionId: inst.id, staffId: other.id });
        assert.strictEqual(o.vehicles.some((v) => v.id === vehicle.id), false);
        await assert.rejects(t.startTrip(prisma, { institutionId: inst.id, staffId: other.id, vehicleId: vehicle.id }), /not assigned to you|not set as the driver/);
      }
    });

    let trip;
    await test('starting a trip tells every family on the route; pressing again continues the same trip', async () => {
      const r = await t.startTrip(prisma, { ...ctx, vehicleId: vehicle.id, session: 'MORNING' });
      trip = r.trip;
      await backdate(trip.id);
      assert.strictEqual(trip.status, 'RUNNING'); assert.strictEqual(trip.routeId, route.id);
      for (const u of [asha.userId, asha.parentUserId, bala.userId, bala.parentUserId]) assert.strictEqual(await notes(u, 'has started'), 1);
      const again = await t.startTrip(prisma, { ...ctx, vehicleId: vehicle.id, session: 'MORNING' });
      assert.strictEqual(again.resumed, true); assert.strictEqual(again.trip.id, trip.id);
    });

    await test('another staff member cannot send positions for this bus', async () => {
      if (other) await assert.rejects(t.addLocations(prisma, { institutionId: inst.id, staffId: other.id, tripId: trip.id, points: [at(9)] }), /not yours/);
    });

    await test('"near your stop" goes once, only to that stop\'s family; bad positions are ignored', async () => {
      const r1 = await t.addLocations(prisma, { ...ctx, tripId: trip.id, points: [at(10.5), { lat: 0, lng: 0 }, { ...at(10.4), accuracyM: 900 }] });
      assert.strictEqual(r1.saved, 1, 'the (0,0) and the 900 m-accuracy fixes were dropped');
      assert.strictEqual(await notes(asha.userId, 'near Far Stop'), 0, '10.5 km out — not near yet');
      await t.addLocations(prisma, { ...ctx, tripId: trip.id, points: [{ ...at(9.2), speedKmh: 30 }] });
      assert.strictEqual(await notes(asha.userId, 'near Far Stop'), 1, '1.2 km from Asha\'s stop');
      assert.strictEqual(await notes(asha.parentUserId, 'near Far Stop'), 1, 'her parent too');
      assert.strictEqual(await notes(bala.userId, 'near'), 0, 'Bala\'s stop is far — not told');
      await t.addLocations(prisma, { ...ctx, tripId: trip.id, points: [{ ...at(8.5), speedKmh: 30 }] });
      assert.strictEqual(await notes(asha.userId, 'near Far Stop'), 1, 'not twice');
      const n = await prisma.notification.findFirst({ where: { userId: asha.userId, title: { contains: 'near Far Stop' } } });
      assert.ok(/About \d+ min away/.test(n.message), n.message);
    });

    await test('the family sees their own bus, stop and an arrival estimate', async () => {
      const realLastAt = (await prisma.busTrip.findUnique({ where: { id: trip.id } })).lastAt;
      await prisma.busTrip.update({ where: { id: trip.id }, data: { lastAt: new Date() } }); // 'just now', for the LIVE check
      const v = await t.myBus(prisma, { institutionId: inst.id, studentId: bala.student.id });
      await prisma.busTrip.update({ where: { id: trip.id }, data: { lastAt: realLastAt } });
      assert.strictEqual(v.enrolled, true);
      assert.strictEqual(v.stop.name, 'Near Stop');
      assert.strictEqual(v.trip.signal, 'LIVE');
      assert.ok(v.eta && v.eta.distanceKm > 5 && v.eta.minutes > 5, JSON.stringify(v.eta));
      assert.ok(v.trail.length >= 3);
      const none = await t.myBus(prisma, { institutionId: inst.id, studentId: (await prisma.student.findFirst({ where: { firstName: 'Arun' }, select: { id: true } })).id });
      assert.ok(!none.enrolled || none.route.id !== route.id, 'another child never sees this route');
    });

    await test('over-speed: the school is told once (not every position)', async () => {
      await t.addLocations(prisma, { ...ctx, tripId: trip.id, points: [{ ...at(6), speedKmh: 85 }] });
      await t.addLocations(prisma, { ...ctx, tripId: trip.id, points: [{ ...at(5.5), speedKmh: 90 }] });
      assert.strictEqual(await prisma.notification.count({ where: { userId: admin.id, type: 'BUS', title: { contains: 'over-speeding' }, createdAt: { gte: started } } }), 1);
    });

    await test('the school\'s live map shows the bus, its driver and its position', async () => {
      await prisma.busTrip.update({ where: { id: trip.id }, data: { lastAt: new Date() } });
      const l = await t.liveBuses(prisma, inst.id);
      const b = l.buses.find((x) => x.vehicleId === vehicle.id);
      assert.ok(b.trip && b.trip.signal === 'LIVE' && b.driverLinked);
      assert.ok(Math.abs(b.trip.lat - at(5.5).lat) < 1e-6);
      assert.ok(b.trip.distanceKm >= 4.5, `distance ${b.trip.distanceKm}`);
      await prisma.busTrip.update({ where: { id: trip.id }, data: { lastAt: new Date(Date.now() - 5 * 60000) } });
      assert.strictEqual((await t.liveBuses(prisma, inst.id)).buses.find((x) => x.vehicleId === vehicle.id).trip.signal, 'SIGNAL_LOST');
    });

    await test('morning trip ends by itself at the campus; families hear "reached school"; the trip register is ticked', async () => {
      await t.addLocations(prisma, { ...ctx, tripId: trip.id, points: [{ ...at(2.1), speedKmh: 30 }] });
      assert.strictEqual(await notes(bala.userId, 'near Near Stop'), 1, 'Bala told on the way');
      const r = await t.addLocations(prisma, { ...ctx, tripId: trip.id, points: [{ ...at(0.6) }, { ...at(0.1) }] });
      assert.strictEqual(r.status, 'ENDED'); assert.strictEqual(r.endReason, 'REACHED_CAMPUS');
      assert.strictEqual(await notes(asha.parentUserId, 'reached school'), 1);
      const reg = await prisma.vehicleTrip.findFirst({ where: { vehicleId: vehicle.id, session: 'MORNING' } });
      assert.strictEqual(reg.status, 'COMPLETED');
      const after = await t.addLocations(prisma, { ...ctx, tripId: trip.id, points: [at(0.05)] });
      assert.strictEqual(after.status, 'ENDED', 'nothing more is taken after the end');
    });

    await test('evening trip: starting at the campus does not end it; reaching the last stop does', async () => {
      const e = (await t.startTrip(prisma, { ...ctx, vehicleId: vehicle.id, session: 'EVENING' })).trip;
      await backdate(e.id);
      let r = await t.addLocations(prisma, { ...ctx, tripId: e.id, points: [at(0.05), at(0.1)] });
      assert.strictEqual(r.status, 'RUNNING', 'still at school — not ended');
      r = await t.addLocations(prisma, { ...ctx, tripId: e.id, points: [at(2), at(5), at(7)] });
      assert.strictEqual(r.status, 'RUNNING');
      r = await t.addLocations(prisma, { ...ctx, tripId: e.id, points: [at(7.95)] });
      assert.strictEqual(r.endReason, 'LAST_STOP', 'Far Stop is the evening run\'s last stop');
    });

    await test('the driver can end a trip; a forgotten trip stops after 3 hours; old positions go after 30 days', async () => {
      const a = (await t.startTrip(prisma, { ...ctx, vehicleId: vehicle.id, session: 'EVENING' })).trip;
      assert.strictEqual((await t.endByDriver(prisma, { ...ctx, tripId: a.id })).endReason, 'DRIVER');
      const b = (await t.startTrip(prisma, { ...ctx, vehicleId: vehicle.id, session: 'EVENING' })).trip;
      await prisma.busTrip.update({ where: { id: b.id }, data: { startedAt: new Date(Date.now() - 4 * 3600000) } });
      await prisma.busLocation.create({ data: { tripId: b.id, lat: 28.5, lng: 77.2, recordedAt: new Date(Date.now() - 40 * 86400000) } });
      const h = await t.housekeeping(prisma);
      assert.ok(h.timedOut >= 1);
      assert.strictEqual((await prisma.busTrip.findUnique({ where: { id: b.id } })).endReason, 'TIMEOUT');
      assert.ok(h.pruned >= 1);
      assert.strictEqual(await prisma.busLocation.count({ where: { tripId: b.id } }), 0);
    });

    await test('history lists the trips; the replay has the path and the stops', async () => {
      const list = await t.tripHistory(prisma, inst.id, { vehicleId: vehicle.id });
      assert.ok(list.length >= 4);
      const p = await t.tripPath(prisma, inst.id, trip.id);
      assert.ok(p.points.length >= 7 && p.stops.length === 3);
      assert.strictEqual(p.trip.endReason, 'REACHED_CAMPUS');
    });

    await test('stops: edited in place (students stay linked), validated, and only on the student\'s route', async () => {
      const cur = await prisma.routeStop.findMany({ where: { routeId: route.id }, orderBy: { seq: 'asc' } });
      const saved = await t.setRouteStops(prisma, inst.id, route.id, [{ ...cur[0], name: 'Far Stop (renamed)' }, cur[1], cur[2]]);
      assert.strictEqual(saved[0].id, cur[0].id);
      assert.strictEqual((await prisma.studentTransportMapping.findUnique({ where: { studentId: asha.student.id } })).stopId, cur[0].id);
      await assert.rejects(t.setRouteStops(prisma, inst.id, route.id, [{ name: 'No place' }]), /on the map/);
      await assert.rejects(t.setRouteStops(prisma, inst.id, route.id, [{ name: 'Bad time', ...at(1), morningTime: '7.30' }]), /HH:MM/);
      const otherStop = await prisma.routeStop.findFirst({ where: { NOT: { routeId: route.id } } });
      if (otherStop) await assert.rejects(t.assignStop(prisma, inst.id, { studentId: asha.student.id, stopId: otherStop.id }), /not on the student/);
    });
  } catch (e) {
    failures += 1; results.push(`  FAIL setup\n       ${e.stack}`);
  } finally {
    await prisma.notification.deleteMany({ where: { createdAt: { gte: started }, type: { in: ['BUS', 'BUS_LATE'] } } }).catch(() => {});
    await prisma.busTrip.deleteMany({ where: { vehicleId: vehicle.id } }).catch(() => {});
    await prisma.vehicleTrip.deleteMany({ where: { vehicleId: vehicle.id } }).catch(() => {});
    await prisma.studentTransportMapping.deleteMany({ where: { routeId: route.id } }).catch(() => {});
    await prisma.routeStop.deleteMany({ where: { routeId: route.id } }).catch(() => {});
    await prisma.transportRoute.delete({ where: { id: route.id } }).catch(() => {});
    await prisma.vehicle.delete({ where: { id: vehicle.id } }).catch(() => {});
    const links = await prisma.parentStudent.findMany({ where: { studentId: { in: made.students } }, select: { parentId: true, parent: { select: { userId: true } } } }).catch(() => []);
    await prisma.student.deleteMany({ where: { id: { in: made.students } } }).catch(() => {});
    await prisma.parent.deleteMany({ where: { id: { in: links.map((l) => l.parentId) } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: [...made.users, ...links.map((l) => l.parent.userId)] } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { entityId: { in: made.students } } }).catch(() => {});
    await prisma.institutionSettings.update({ where: { institutionId: inst.id }, data: {
      campusLat: settingsBefore?.campusLat ?? null, campusLng: settingsBefore?.campusLng ?? null, campusRadiusM: settingsBefore?.campusRadiusM ?? 200,
      busNearStopM: settingsBefore?.busNearStopM ?? 2000, busSpeedLimitKmh: settingsBefore?.busSpeedLimitKmh ?? 60, busTrackEverySec: settingsBefore?.busTrackEverySec ?? 5,
    } }).catch(() => {});
  }
  console.log('Live bus tracking');
  console.log(results.join('\n'));
  if (failures) { console.error(`\n${failures} failing`); process.exit(1); }
  console.log('\nall passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
