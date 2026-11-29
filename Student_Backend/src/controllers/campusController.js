/**
 * Student Campus Services Controller — read-only views of the student's own
 * library, transport, and hostel records, reusing the same tables the Institute
 * Admin (and, for library, the Staff Library Desk) already manage.
 */
const { prisma, sendSuccess, NotFoundError, BusinessRuleError } = require('../../../shared');

const RENEWAL_DAYS = 14;

// ============================================================
// Library
// ============================================================
const getMyLibrary = async (req, res, next) => {
  try {
    const issues = await prisma.bookIssue.findMany({
      where: { studentId: req.user.studentId },
      select: {
        id: true, bookId: true, issuedAt: true, dueDate: true, returnedAt: true, fineAmount: true, finePaid: true, status: true,
        book: { select: { title: true, author: true } },
      },
      orderBy: { issuedAt: 'desc' },
      take: 200, // a student's loan history never needs to be unbounded
    });
    return sendSuccess(res, issues, 'Library records retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const renewBook = async (req, res, next) => {
  try {
    const { issueId } = req.body;
    const issue = await prisma.bookIssue.findFirst({ where: { id: issueId, studentId: req.user.studentId, status: 'ISSUED' } });
    if (!issue) throw new NotFoundError('Active book issue not found');
    if (new Date(issue.dueDate) < new Date()) throw new BusinessRuleError('Overdue books must be returned at the library desk before renewal');

    const newDueDate = new Date(issue.dueDate);
    newDueDate.setDate(newDueDate.getDate() + RENEWAL_DAYS);

    const updated = await prisma.bookIssue.update({ where: { id: issueId }, data: { dueDate: newDueDate } });
    return sendSuccess(res, updated, `Loan renewed — new due date ${newDueDate.toDateString()}`);
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Transport
// ============================================================
const getMyTransport = async (req, res, next) => {
  try {
    // Only what a student / parent needs — the vehicle's licence number and insurance /
    // fitness expiry dates are the transport office's business, not the family's.
    const mapping = await prisma.studentTransportMapping.findUnique({
      where: { studentId: req.user.studentId },
      select: {
        id: true,
        pickupPoint: true,
        route: {
          select: {
            id: true, routeName: true, startPoint: true, endPoint: true, monthlyFare: true,
            vehicle: { select: { id: true, vehicleNumber: true, vehicleType: true, driverName: true, driverPhone: true, gpsEnabled: true } },
          },
        },
      },
    });
    // Today's trips for that bus (India's date — VehicleTrip.tripDate is a DATE column)
    let todayTrips = null;
    if (mapping?.route?.vehicle) {
      const ymd = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const trips = await prisma.vehicleTrip.findMany({
        where: { vehicleId: mapping.route.vehicle.id, tripDate: new Date(ymd) },
        select: { session: true, status: true, completedAt: true },
      });
      const of = (s) => trips.find((t) => t.session === s) || null;
      todayTrips = { morning: of('MORNING'), evening: of('EVENING') };
    }
    return sendSuccess(res, mapping ? { ...mapping, todayTrips } : null, 'Transport assignment retrieved successfully');
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Hostel
// ============================================================
const getMyHostel = async (req, res, next) => {
  try {
    const bed = await prisma.hostelBed.findUnique({
      where: { studentId: req.user.studentId },
      select: {
        id: true, roomNumber: true, bedNumber: true, monthlyFee: true,
        hostel: { select: { id: true, name: true, type: true, warden: true, messType: true } },
      },
    });
    return sendSuccess(res, bed, 'Hostel allocation retrieved successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getMyLibrary,
  renewBook,
  getMyTransport,
  getMyHostel,
};
