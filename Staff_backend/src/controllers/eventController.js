/**
 * Staff — Campus Events Controller (read-only view of the institution's events calendar,
 * plus marking co-curricular attendance for registered students)
 */
const { prisma, sendSuccess, NotFoundError, ValidationError } = require('../../../shared');

const MAX_RECORDS = 2000;
const RECENT_DAYS = 120;

/**
 * Events, oldest first. `?window=recent` (the mobile app) keeps only events from the last
 * 120 days onward — an institution's events pile up over the years and a phone does not
 * need the old ones. Without it the full list is returned, as before.
 */
const getEvents = async (req, res, next) => {
  try {
    const recent = req.query.window === 'recent';
    const events = await prisma.event.findMany({
      where: {
        institutionId: req.institutionId,
        ...(recent && { eventDate: { gte: new Date(Date.now() - RECENT_DAYS * 86_400_000) } }),
      },
      select: {
        id: true, title: true, description: true, eventDate: true, venue: true,
        _count: { select: { registrations: true } },
      },
      orderBy: { eventDate: 'asc' },
      take: 500,
    });
    return sendSuccess(res, events, 'Events retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/** Registered students for one event, with their real attendance flag. */
const getEventRegistrations = async (req, res, next) => {
  try {
    const { eventId } = req.params;
    const event = await prisma.event.findFirst({
      where: { id: eventId, institutionId: req.institutionId },
      select: { id: true, title: true, description: true, eventDate: true, venue: true },
    });
    if (!event) throw new NotFoundError('Event not found');

    const registrations = await prisma.eventRegistration.findMany({
      where: { eventId },
      select: {
        id: true, attended: true, attendedAt: true, registeredAt: true,
        student: { select: { firstName: true, lastName: true, rollNumber: true, section: { select: { name: true } } } },
      },
      orderBy: { student: { rollNumber: 'asc' } },
      take: MAX_RECORDS,
    });

    return sendSuccess(res, { event, registrations }, 'Event registrations retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/**
 * Marks attendance for registered students of one event. Two bulk updates (those now present,
 * those now absent), not one update per student; only rows that actually change are touched, so a
 * student already marked present keeps the original time. A registration id that does not belong
 * to this event is a clear 400 instead of a server error that rolled everything back.
 */
const markEventAttendance = async (req, res, next) => {
  try {
    const { eventId } = req.params;
    const { records } = req.body; // [{ registrationId, attended }]
    if (!Array.isArray(records) || records.length === 0) throw new ValidationError('records must be a non-empty list');
    if (records.length > MAX_RECORDS) throw new ValidationError(`At most ${MAX_RECORDS} students can be marked at once`);

    const wantPresent = new Set();
    const wantAbsent = new Set();
    for (const r of records) {
      if (!r || typeof r.registrationId !== 'string' || typeof r.attended !== 'boolean') {
        throw new ValidationError('Each record needs a registrationId and attended (true or false)');
      }
      (r.attended ? wantPresent : wantAbsent).add(r.registrationId);
    }
    // the same student listed as both present and absent is a mistake, not a coin toss
    for (const id of wantPresent) if (wantAbsent.has(id)) throw new ValidationError('A student cannot be marked both present and absent');

    const event = await prisma.event.findFirst({ where: { id: eventId, institutionId: req.institutionId }, select: { id: true } });
    if (!event) throw new NotFoundError('Event not found');

    const ids = [...wantPresent, ...wantAbsent];
    const owned = await prisma.eventRegistration.count({ where: { id: { in: ids }, eventId } });
    if (owned !== ids.length) throw new ValidationError('Some students are not registered for this event');

    const [present, absent] = await prisma.$transaction([
      prisma.eventRegistration.updateMany({
        where: { id: { in: [...wantPresent] }, eventId, attended: false },
        data: { attended: true, attendedAt: new Date() },
      }),
      prisma.eventRegistration.updateMany({
        where: { id: { in: [...wantAbsent] }, eventId, attended: true },
        data: { attended: false, attendedAt: null },
      }),
    ]);

    return sendSuccess(res, { markedPresent: present.count, markedAbsent: absent.count }, 'Event attendance recorded successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = { getEvents, getEventRegistrations, markEventAttendance };
