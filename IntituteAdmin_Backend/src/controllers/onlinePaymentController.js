/**
 * Institute Admin → Fees → Online Payments.
 *   GET  /payments/gateway          the institution's payment gateway — STATUS ONLY (set up by the Super Admin;
 *                                   the merchant id is shown masked, the secret never)
 *   GET  /payments/orders           every online payment attempt (paid / waiting / failed), for reconciliation
 *   POST /payments/orders/:id/check ask the gateway again about a waiting payment (records it if it was paid)
 */
const { prisma, sendSuccess, NotFoundError } = require('../../../shared');
const { listGateways, readiness } = require('../../../shared/payments/gateways');
const { settle, publicOrder } = require('../../../shared/payments/settle');

const getGatewayStatus = async (req, res, next) => {
  try {
    const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    const [gateways, ready, groups] = await Promise.all([
      listGateways(prisma, req.institutionId), // masked
      readiness(prisma, req.institutionId),
      prisma.paymentOrder.groupBy({ by: ['status'], where: { institutionId: req.institutionId, createdAt: { gte: since } }, _count: { _all: true }, _sum: { amount: true } }),
    ]);
    const last30Days = { PAID: { count: 0, amount: 0 }, CREATED: { count: 0, amount: 0 }, FAILED: { count: 0, amount: 0 }, EXPIRED: { count: 0, amount: 0 } };
    for (const g of groups) last30Days[g.status] = { count: g._count._all, amount: Math.round((g._sum.amount || 0) * 100) / 100 };
    return sendSuccess(res, { active: gateways.find((g) => g.isActive) || null, gateways, readiness: ready, last30Days }, 'Payment gateway status');
  } catch (err) { next(err); }
};

const STATUSES = ['CREATED', 'PAID', 'FAILED', 'EXPIRED'];

const listOrders = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const where = { institutionId: req.institutionId };
    if (STATUSES.includes(req.query.status)) where.status = req.query.status;
    if (['STUDENT_FEE', 'PRE_ADMISSION'].includes(req.query.purpose)) where.purpose = req.query.purpose;
    const from = req.query.from ? new Date(req.query.from) : null;
    const to = req.query.to ? new Date(`${req.query.to}T23:59:59.999`) : null;
    if ((from && !Number.isNaN(from.getTime())) || (to && !Number.isNaN(to.getTime()))) {
      where.createdAt = { ...(from && !Number.isNaN(from.getTime()) && { gte: from }), ...(to && !Number.isNaN(to.getTime()) && { lte: to }) };
    }
    const q = String(req.query.search || '').trim();
    if (q) {
      const students = await prisma.student.findMany({
        where: { institutionId: req.institutionId, OR: [{ firstName: { contains: q, mode: 'insensitive' } }, { lastName: { contains: q, mode: 'insensitive' } }, { admissionNumber: { contains: q, mode: 'insensitive' } }] },
        select: { id: true }, take: 200,
      });
      where.OR = [
        { merchantOrderId: { contains: q, mode: 'insensitive' } },
        { gatewayPaymentId: { contains: q, mode: 'insensitive' } },
        { receiptNumber: { contains: q, mode: 'insensitive' } },
        ...(students.length ? [{ studentId: { in: students.map((s) => s.id) } }] : []),
      ];
    }
    const [total, rows] = await Promise.all([
      prisma.paymentOrder.count({ where }),
      prisma.paymentOrder.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
    ]);
    // who paid — students and applicants, in two queries
    const studentIds = [...new Set(rows.map((r) => r.studentId).filter(Boolean))];
    const appIds = [...new Set(rows.map((r) => r.preAdmissionApplicationId).filter(Boolean))];
    const [students, apps] = await Promise.all([
      studentIds.length ? prisma.student.findMany({ where: { id: { in: studentIds } }, select: { id: true, firstName: true, lastName: true, admissionNumber: true } }) : [],
      appIds.length ? prisma.preAdmissionApplication.findMany({ where: { id: { in: appIds } }, select: { id: true, studentFirstName: true, studentLastName: true, applicationNumber: true } }) : [],
    ]);
    const sMap = new Map(students.map((s) => [s.id, s]));
    const aMap = new Map(apps.map((a) => [a.id, a]));
    const items = rows.map((r) => {
      const s = r.studentId && sMap.get(r.studentId);
      const a = r.preAdmissionApplicationId && aMap.get(r.preAdmissionApplicationId);
      return {
        ...publicOrder(r),
        client: r.client,
        lastCheckedAt: r.lastCheckedAt,
        payer: s ? `${s.firstName} ${s.lastName || ''}`.trim() : a ? `${a.studentFirstName} ${a.studentLastName || ''}`.trim() : null,
        reference: s ? s.admissionNumber : a ? a.applicationNumber : null,
      };
    });
    return sendSuccess(res, { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } }, 'Online payments');
  } catch (err) { next(err); }
};

const checkOrder = async (req, res, next) => {
  try {
    const order = await prisma.paymentOrder.findFirst({ where: { id: req.params.id, institutionId: req.institutionId }, select: { id: true } });
    if (!order) throw new NotFoundError('Payment not found');
    const out = await settle(prisma, order.id);
    return sendSuccess(res, { status: out.status, order: out.order }, out.message || 'Checked');
  } catch (err) { next(err); }
};

module.exports = { getGatewayStatus, listOrders, checkOrder };
