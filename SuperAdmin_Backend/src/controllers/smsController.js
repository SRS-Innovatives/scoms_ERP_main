/**
 * Super Admin SMS Controller
 *
 * Real workflow:
 * 1. Super Admin "purchases" SMS credits from a provider (Twilio/ValueFirst/Msg91/etc.) —
 *    recorded as an SmsPurchase ledger entry, which tops up the platform-wide wallet.
 * 2. Super Admin allocates credits out of that platform wallet to a specific institution —
 *    recorded as an SmsAllocation ledger entry, which funds that institution's own wallet.
 * 3. Every SMS an institution sends (see shared/utils/notifications.js) draws down its
 *    wallet balance in real time; once exhausted, further sends are blocked, not faked.
 */
const {
  prisma,
  sendSuccess,
  sendPaginated,
  NotFoundError,
  ValidationError,
  BusinessRuleError,
} = require('../../../shared');

const PLATFORM_WALLET_ID = 'global';

const getPlatformWallet = () =>
  prisma.platformSmsWallet.upsert({
    where: { id: PLATFORM_WALLET_ID },
    create: { id: PLATFORM_WALLET_ID },
    update: {},
  });

// ============================================================
// Usage stats (real, aggregated from SmsLog — unchanged behavior)
// ============================================================
const getSmsStats = async (req, res, next) => {
  try {
    const groups = await prisma.smsLog.groupBy({
      by: ['provider', 'status'],
      _count: { id: true },
    });

    const byProvider = {};
    for (const g of groups) {
      if (!byProvider[g.provider]) {
        byProvider[g.provider] = { provider: g.provider, totalSent: 0, delivered: 0, failed: 0 };
      }
      byProvider[g.provider].totalSent += g._count.id;
      if (g.status === 'SENT' || g.status === 'SIMULATED') {
        byProvider[g.provider].delivered += g._count.id;
      } else if (g.status === 'FAILED') {
        byProvider[g.provider].failed += g._count.id;
      }
    }

    const smsStats = Object.values(byProvider).map((p, idx) => ({
      id: idx + 1,
      ...p,
      status: p.failed === 0 ? 'Active' : 'Degraded',
    }));

    return sendSuccess(res, smsStats, 'SMS stats retrieved successfully');
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Wallet overview (platform balance + every institution's balance)
// ============================================================
const getWalletOverview = async (req, res, next) => {
  try {
    const [platformWallet, institutions, wallets, recentPurchases, recentAllocations] = await Promise.all([
      getPlatformWallet(),
      prisma.institution.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true, code: true },
        orderBy: { name: 'asc' },
      }),
      prisma.institutionSmsWallet.findMany(),
      prisma.smsPurchase.findMany({ orderBy: { createdAt: 'desc' }, take: 10 }),
      prisma.smsAllocation.findMany({
        include: { institution: { select: { name: true, code: true } } },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    // Every institution appears here, even ones never allocated a wallet yet — those
    // simply default to zero so Super Admin can discover and allocate to them directly.
    const walletByInstitution = Object.fromEntries(wallets.map((w) => [w.institutionId, w]));
    const institutionWallets = institutions.map((inst) => {
      const w = walletByInstitution[inst.id];
      return {
        institutionId: inst.id,
        institution: inst,
        balance: w?.balance ?? 0,
        totalAllocated: w?.totalAllocated ?? 0,
        totalUsed: w?.totalUsed ?? 0,
        updatedAt: w?.updatedAt ?? null,
      };
    });

    return sendSuccess(res, {
      platformWallet,
      institutionWallets,
      recentPurchases,
      recentAllocations,
    }, 'SMS wallet overview retrieved successfully');
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Purchase credits from a third-party SMS provider (tops up platform wallet)
// ============================================================
const purchaseSmsCredits = async (req, res, next) => {
  try {
    const { provider, credits, amountINR, reference } = req.body;

    if (!provider) throw new ValidationError('provider is required');
    const creditsNum = Number(credits);
    const amountNum = Number(amountINR);
    if (!creditsNum || creditsNum <= 0) throw new ValidationError('credits must be a positive number');
    if (!amountNum || amountNum <= 0) throw new ValidationError('amountINR must be a positive number');

    const result = await prisma.$transaction(async (tx) => {
      const purchase = await tx.smsPurchase.create({
        data: {
          provider,
          credits: creditsNum,
          amountINR: amountNum,
          reference: reference || null,
          purchasedBy: req.user.id,
        },
      });

      const wallet = await tx.platformSmsWallet.upsert({
        where: { id: PLATFORM_WALLET_ID },
        create: { id: PLATFORM_WALLET_ID, balance: creditsNum, totalPurchased: creditsNum },
        update: { balance: { increment: creditsNum }, totalPurchased: { increment: creditsNum } },
      });

      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'SMS_CREDITS_PURCHASED',
          module: 'SMS',
          entity: 'SmsPurchase',
          entityId: purchase.id,
          newValues: JSON.stringify({ provider, credits: creditsNum, amountINR: amountNum }),
        },
      });

      return { purchase, wallet };
    });

    return sendSuccess(res, result, `${creditsNum.toLocaleString()} SMS credits purchased successfully`, 201);
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Allocate credits from the platform wallet to a specific institution
// ============================================================
const allocateSmsCredits = async (req, res, next) => {
  try {
    const { institutionId, credits, note } = req.body;

    if (!institutionId) throw new ValidationError('institutionId is required');
    const creditsNum = Number(credits);
    if (!creditsNum || creditsNum <= 0) throw new ValidationError('credits must be a positive number');

    const institution = await prisma.institution.findUnique({ where: { id: institutionId } });
    if (!institution) throw new NotFoundError('Institution not found');

    const result = await prisma.$transaction(async (tx) => {
      const platformWallet = await tx.platformSmsWallet.upsert({
        where: { id: PLATFORM_WALLET_ID },
        create: { id: PLATFORM_WALLET_ID },
        update: {},
      });

      if (platformWallet.balance < creditsNum) {
        throw new BusinessRuleError(
          `Insufficient platform SMS balance: ${platformWallet.balance.toLocaleString()} available, ${creditsNum.toLocaleString()} requested. Purchase more credits first.`
        );
      }

      const allocation = await tx.smsAllocation.create({
        data: { institutionId, credits: creditsNum, note: note || null, allocatedBy: req.user.id },
      });

      await tx.platformSmsWallet.update({
        where: { id: PLATFORM_WALLET_ID },
        data: { balance: { decrement: creditsNum }, totalAllocated: { increment: creditsNum } },
      });

      const institutionWallet = await tx.institutionSmsWallet.upsert({
        where: { institutionId },
        create: { institutionId, balance: creditsNum, totalAllocated: creditsNum },
        update: { balance: { increment: creditsNum }, totalAllocated: { increment: creditsNum } },
      });

      await tx.auditLog.create({
        data: {
          institutionId,
          userId: req.user.id,
          action: 'SMS_CREDITS_ALLOCATED',
          module: 'SMS',
          entity: 'SmsAllocation',
          entityId: allocation.id,
          newValues: JSON.stringify({ credits: creditsNum, note }),
        },
      });

      return { allocation, institutionWallet };
    });

    return sendSuccess(res, result, `${creditsNum.toLocaleString()} SMS credits allocated to ${institution.name}`, 201);
  } catch (err) {
    next(err);
  }
};

// ============================================================
// SMS Gateway — which gateway sends every SMS, and its keys (shared/sms/smsGateway.js)
// ============================================================

const smsGateway = require('../../../shared/sms/smsGateway');

/** GET /sms/gateway — the choice and each gateway's fields; keys only masked (••••3f9a) */
const getSmsGateway = async (req, res, next) => {
  try {
    return sendSuccess(res, await smsGateway.smsSettingsForPage(), 'SMS gateway settings');
  } catch (err) {
    next(err);
  }
};

/** PUT /sms/gateway { provider, keys: { FAST2SMS: { apiKey }, TEXTBEE: { apiKey, deviceId } }, clear: [] }
 * An empty field keeps the saved key. The audit log records the change — never a key. */
const saveSmsGateway = async (req, res, next) => {
  try {
    const { provider, keys, clear } = req.body || {};
    const before = await smsGateway.smsSettingsForPage();
    let after;
    try {
      after = await smsGateway.saveSmsSettings({ provider, keys: keys && typeof keys === 'object' ? keys : {}, clear: Array.isArray(clear) ? clear : [], updatedBy: req.user.email || req.user.id });
    } catch (err) {
      if (err.status === 400) throw new ValidationError(err.message);
      throw err;
    }
    // which keys changed, by name only
    const changed = Object.entries(keys || {}).flatMap(([gw, f]) => Object.entries(f || {}).filter(([, v]) => typeof v === 'string' && v.trim()).map(([k]) => `${gw}.${k}`));
    await prisma.auditLog.create({
      data: {
        userId: req.user.id, action: 'SMS_GATEWAY_SETTINGS', module: 'SMS', entity: 'PlatformSmsSettings', entityId: 'singleton',
        oldValues: JSON.stringify({ provider: before.provider }),
        newValues: JSON.stringify({ provider: after.provider, keysChanged: changed, keysCleared: Array.isArray(clear) ? clear : [] }),
        ipAddress: req.ip || '',
      },
    }).catch(() => {});
    return sendSuccess(res, after, `SMS gateway saved — ${after.active.label || 'nothing'} sends SMS now`);
  } catch (err) {
    next(err);
  }
};

/** POST /sms/gateway/test { phone } — one real SMS through the gateway in use now; the gateway's own answer
 * comes back. Not charged to any institution's credits; recorded in the SMS log as purpose TEST. */
const testSmsGateway = async (req, res, next) => {
  try {
    const phone = String(req.body?.phone || '').trim();
    if (!/^\+?\d[\d\s-]{8,15}$/.test(phone)) throw new ValidationError('Enter a mobile number');
    smsGateway.forgetSmsSettings();
    const gateway = await smsGateway.activeSmsGateway();
    if (!gateway.provider) throw new ValidationError('No SMS gateway is set up — choose one and enter its keys first');
    if (gateway.provider === 'OFF') throw new ValidationError('The SMS gateway is off — choose Fast2SMS or textbee to send a test');
    const message = 'SCOMS test SMS - your SMS gateway works.';
    const result = await smsGateway.sendThrough(gateway, { to: phone.replace(/[\s-]/g, ''), message });
    await prisma.smsLog.create({
      data: { recipientPhone: phone, message, provider: result.provider, status: result.ok ? 'SENT' : 'FAILED', purpose: 'TEST' },
    }).catch(() => {});
    return sendSuccess(res, { sent: result.ok, provider: result.provider, error: result.error || null },
      result.ok ? `Test SMS sent through ${result.provider}` : `${result.provider} did not send it: ${result.error}`);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getSmsStats,
  getWalletOverview,
  purchaseSmsCredits,
  allocateSmsCredits,
  getSmsGateway,
  saveSmsGateway,
  testSmsGateway,
};
