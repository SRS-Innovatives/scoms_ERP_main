/**
 * HTTP handlers for live bus tracking (shared/transport/liveTracking.js), used by three portals:
 *   driver  — Staff portal / staff app (the bus's driver: req.user.staffId)
 *   family  — Student & Parent portal / student app (the student's own route only)
 *   school  — Institute Admin (all buses, stops, settings, history)
 */
const prisma = require('../database/client');
const { sendSuccess } = require('../utils/responseFormatter');
const { BusinessRuleError } = require('../errors/customErrors');
const t = require('./liveTracking');

const wrap = (fn) => async (req, res, next) => { try { return await fn(req, res); } catch (err) { return next(err); } };
const staffIdOf = (req) => { if (!req.user?.staffId) throw new BusinessRuleError('Only staff accounts can drive a bus'); return req.user.staffId; };

const driver = {
  today: wrap(async (req, res) => sendSuccess(res, await t.driverToday(prisma, { institutionId: req.institutionId, staffId: staffIdOf(req) }), 'Driver')),
  start: wrap(async (req, res) => {
    const r = await t.startTrip(prisma, { institutionId: req.institutionId, staffId: staffIdOf(req), vehicleId: req.body?.vehicleId, routeId: req.body?.routeId, session: req.body?.session });
    const settings = await t.settingsOf(prisma, req.institutionId);
    return sendSuccess(res, { trip: r.trip, trackEverySec: settings.trackEverySec }, r.resumed ? 'Trip already running — continuing it' : 'Trip started — your location is being shared', r.resumed ? 200 : 201);
  }),
  locations: wrap(async (req, res) => sendSuccess(res, await t.addLocations(prisma, { institutionId: req.institutionId, staffId: staffIdOf(req), tripId: req.params.id, points: req.body?.points }), 'Saved')),
  end: wrap(async (req, res) => sendSuccess(res, await t.endByDriver(prisma, { institutionId: req.institutionId, staffId: staffIdOf(req), tripId: req.params.id }), 'Trip ended — location sharing stopped')),
};

const family = {
  // req.user.studentId: the student, or (for a parent) the active child — set by the portal's middleware
  myBus: wrap(async (req, res) => sendSuccess(res, await t.myBus(prisma, { institutionId: req.institutionId, studentId: req.user.studentId }), 'My bus')),
};

const school = {
  live: wrap(async (req, res) => sendSuccess(res, await t.liveBuses(prisma, req.institutionId), 'Live buses')),
  settings: wrap(async (req, res) => sendSuccess(res, await t.settingsOf(prisma, req.institutionId), 'Tracking settings')),
  saveSettings: wrap(async (req, res) => sendSuccess(res, await t.saveSettings(prisma, req.institutionId, req.body), 'Tracking settings saved')),
  stops: wrap(async (req, res) => {
    const route = await prisma.transportRoute.findFirst({ where: { id: req.params.id, institutionId: req.institutionId }, select: { id: true, routeName: true, vehicleId: true, stops: { orderBy: { seq: 'asc' } }, mappings: { select: { stopId: true, pickupPoint: true, student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true } } } } } });
    if (!route) return sendSuccess(res, null, 'Route not found', 404);
    return sendSuccess(res, route, 'Route stops');
  }),
  saveStops: wrap(async (req, res) => sendSuccess(res, await t.setRouteStops(prisma, req.institutionId, req.params.id, req.body?.stops), 'Stops saved')),
  assignStop: wrap(async (req, res) => sendSuccess(res, await t.assignStop(prisma, req.institutionId, { studentId: req.params.studentId, stopId: req.body?.stopId || null }), 'Stop saved')),
  setDriver: wrap(async (req, res) => sendSuccess(res, await t.setDriver(prisma, req.institutionId, { vehicleId: req.params.id, staffId: req.body?.staffId || null }), req.body?.staffId ? 'Driver linked — they will see the Driver area in the staff app' : 'Driver unlinked')),
  trips: wrap(async (req, res) => sendSuccess(res, await t.tripHistory(prisma, req.institutionId, { date: req.query.date, vehicleId: req.query.vehicleId }), 'Bus trips')),
  tripPath: wrap(async (req, res) => sendSuccess(res, await t.tripPath(prisma, req.institutionId, req.params.id), 'Trip path')),
};

module.exports = { driver, family, school };
