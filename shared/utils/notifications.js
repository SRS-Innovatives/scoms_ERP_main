/**
 * Centralized Notification Utility (Email, SMS & WhatsApp) for SCOMS
 *
 * Each channel follows the same real pattern:
 * 1. If a per-institution credit wallet has been provisioned (Super Admin → Communication →
 *    [Channel] → Allocate Credits), the send is blocked once that institution's balance hits
 *    zero — a real business constraint, not cosmetic. Institutions never allocated a wallet
 *    remain unrestricted, so this never breaks a tenant that predates the wallet feature.
 * 2. Every attempt (sent, failed, or simulated) is logged to the channel's Log table, which
 *    powers the Super Admin usage dashboards — no hardcoded stats.
 * 3. If the real provider isn't configured (no API key / placeholder creds), the send is
 *    simulated (logged, not actually dispatched) rather than silently failing.
 */

const nodemailer = require('nodemailer');
const logger = require('./logger');
const prisma = require('../database/client');
const { ROLES } = require('../constants/roles');
const { pushNotificationToMany } = require('./notificationCenter');
const { isFeatureOn } = require('./featureFlags');
const { isOptedOut } = require('./notificationPreferences');

// ============================================================
// Generic per-channel wallet + logging helpers
// ============================================================

// Fires once per landmark so the Institute Admin isn't notified on every single send below
// the line — only when the balance actually crosses one of these thresholds downward.
const LOW_CREDIT_LANDMARKS = [20, 10, 5, 1];

const notifyLowCreditBalance = async (institutionId, channelLabel, balance) => {
  if (!LOW_CREDIT_LANDMARKS.includes(balance)) return;
  try {
    const admins = await prisma.user.findMany({
      where: { institutionId, role: ROLES.INSTITUTE_ADMIN, status: 'ACTIVE' },
      select: { id: true },
    });
    await pushNotificationToMany({
      userIds: admins.map((a) => a.id),
      institutionId,
      title: `Low ${channelLabel.toUpperCase()} Credit Balance`,
      message: `Only ${balance} ${channelLabel} credit${balance === 1 ? '' : 's'} left. Top up soon to avoid interrupted delivery.`,
      type: 'SMS_CREDIT',
      link: '/admin/settings/sms',
    });
  } catch (err) {
    logger.error('Failed to send low-credit notification:', err);
  }
};

/** Decrements an institution's wallet balance by 1, if a wallet exists for it. */
const consumeInstitutionCredit = async (walletModel, institutionId, channelLabel, amount = 1) => {
  if (!institutionId) return { allowed: true };

  const wallet = await walletModel.findUnique({ where: { institutionId } });
  if (!wallet) return { allowed: true }; // no wallet provisioned — unrestricted

  const n = Math.max(1, Math.round(amount));
  const result = await walletModel.updateMany({
    where: { institutionId, balance: { gte: n } },
    data: { balance: { decrement: n }, totalUsed: { increment: n } },
  });

  if (result.count === 0) {
    return { allowed: false, reason: `Institution ${channelLabel} credit balance exhausted` };
  }

  const updated = await walletModel.findUnique({ where: { institutionId }, select: { balance: true } });
  if (updated) notifyLowCreditBalance(institutionId, channelLabel, updated.balance).catch(() => {});

  return { allowed: true };
};

// ============================================================
// Email
// ============================================================

const logEmail = async ({ to, subject, provider, status, institutionId, purpose }) => {
  try {
    await prisma.emailLog.create({
      data: {
        recipientEmail: to || 'unknown',
        subject: subject || '',
        provider,
        status,
        institutionId: institutionId || null,
        purpose: purpose || null,
      },
    });
  } catch (err) {
    logger.error('❌ Failed to write EmailLog record:', err);
  }
};

/**
 * Sends an email notification.
 * Falls back to logging the email to console in development or if SMTP is unconfigured.
 * `institutionId`/`purpose` are optional context used for usage logging/reporting and,
 * when a wallet has been provisioned for that institution, for credit enforcement.
 */
/**
 * The From address of every email. SMTP_FROM wins (e.g. "SCOMS <noreply@your-school.in>"). With Resend — and most
 * providers' SMTP — the login is not an address (Resend's SMTP user is literally "resend"), so SMTP_FROM is required
 * there and must be on a domain verified with the provider. Without it, the SMTP login is used if it is an address.
 */
const senderAddress = (user = process.env.SMTP_USER) =>
  process.env.SMTP_FROM || (String(user || '').includes('@') ? `"SCOMS Notifications" <${user}>` : null);

const sendEmailNotification = async ({ to, subject, text, html, institutionId, purpose }) => {
  // Feature Flag "Email sending" (Super Admin) — switched off: skip, but keep a record
  if (!(await isFeatureOn('email'))) {
    await logEmail({ to, subject, provider: 'Disabled by platform', status: 'DISABLED', institutionId, purpose });
    return false;
  }
  const host = process.env.SMTP_HOST;
  const port = process.env.SMTP_PORT || 587;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD;

  const credit = await consumeInstitutionCredit(prisma.institutionEmailWallet, institutionId, 'email');
  if (!credit.allowed) {
    logger.info(`✉️ [EMAIL BLOCKED — ${credit.reason}] To: ${to}`);
    await logEmail({ to, subject, provider: 'Simulated SMTP', status: 'FAILED', institutionId, purpose });
    return false;
  }

  // Check if SMTP is unconfigured or using placeholders
  // SCOMS_NO_OUTBOUND=1 (the test command): never a real email (shared/utils/outbound.js)
  const isMockMode = require('./outbound').outboundDisabled() || !host || !user || !pass || pass === 'your-app-password' || user.includes('example.com') || user.includes('scoms.in');

  if (isMockMode) {
    logger.info(`✉️ [SIMULATED EMAIL SENT]
    To:      ${to}
    Subject: ${subject}
    Message: ${text}
    ---------------------------------------------`);
    await logEmail({ to, subject, provider: 'Simulated SMTP', status: 'SIMULATED', institutionId, purpose });
    return true;
  }

  const from = senderAddress(user);
  if (!from) {
    logger.error(`❌ Email to ${to} not sent: set SMTP_FROM (e.g. "SCOMS <noreply@your-domain.com>") — the SMTP login "${user}" is not an email address`);
    await logEmail({ to, subject, provider: host, status: 'FAILED', institutionId, purpose });
    return false;
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port: parseInt(port),
      secure: parseInt(port) === 465, // true for 465, false for other ports
      auth: {
        user,
        pass,
      },
    });

    const info = await transporter.sendMail({
      from,
      to,
      subject,
      text,
      html,
    });

    logger.info(`✉️ Email successfully sent to ${to}: MessageId: ${info.messageId}`);
    await logEmail({ to, subject, provider: host, status: 'SENT', institutionId, purpose });
    return true;
  } catch (err) {
    logger.error(`❌ Failed to send email to ${to}:`, err);
    // Graceful fallback to console output so the flow doesn't crash in dev
    logger.info(`✉️ [FALLBACK SIMULATED EMAIL]
    To:      ${to}
    Subject: ${subject}
    Message: ${text}
    ---------------------------------------------`);
    await logEmail({ to, subject, provider: host, status: 'FAILED', institutionId, purpose });
    return false;
  }
};

// ============================================================
// SMS
// ============================================================

const logSms = async ({ to, message, provider, status, institutionId, purpose, sentByStaffId }) => {
  try {
    await prisma.smsLog.create({
      data: {
        recipientPhone: to || 'unknown',
        message,
        provider,
        status,
        institutionId: institutionId || null,
        purpose: purpose || null,
        sentByStaffId: sentByStaffId || null,
      },
    });
  } catch (err) {
    logger.error('❌ Failed to write SmsLog record:', err);
  }
};

/**
 * Sends an SMS notification.
 * Falls back to logging the SMS to console in development or if Gateway is unconfigured.
 * `institutionId`/`purpose` are optional context used for usage logging/reporting and,
 * when a wallet has been provisioned for that institution, for credit enforcement.
 * `sentByStaffId` (optional) attributes a staff-initiated broadcast so that staff member
 * can see it in their own Message History.
 */
/**
 * Tamil / Hindi (any non-Latin script) go as Unicode SMS: 70 characters in one part, 67 per part when
 * longer. English SMS (Latin letters, ₹ and Indian punctuation) keep counting as 1 credit, as before.
 */
const isUnicodeSms = (text) => /[^ -ÿ₹–—‘’“”…]/.test(String(text || ''));
const smsParts = (text) => {
  if (!isUnicodeSms(text)) return 1;
  const len = [...String(text || '')].length;
  return len <= 70 ? 1 : Math.ceil(len / 67);
};

const sendSMSNotification = async ({ to, message, institutionId, purpose, sentByStaffId, logText, critical = false }) => {
  // logText: what the SMS log (visible to admins) and server logs keep instead of the message — a login
  // code or temporary password is never stored readable. critical: a login code / temporary password —
  // sent even when the institution's SMS credits are used up, so nobody is locked out of their account.
  const logged = logText || message;
  const printable = process.env.NODE_ENV === 'production' ? logged : message;
  // Feature Flag "SMS sending" (Super Admin) — switched off: skip (no credit used), keep a record
  if (!(await isFeatureOn('sms'))) {
    await logSms({ to, message: logged, provider: 'Disabled by platform', status: 'DISABLED', institutionId, purpose, sentByStaffId });
    return false;
  }
  // the student / parent switched this kind of SMS off (Student portal → Settings) — no credit used
  if (await isOptedOut({ institutionId, to, channel: 'sms', purpose })) {
    await logSms({ to, message: logged, provider: 'Recipient preference', status: 'OPTED_OUT', institutionId, purpose, sentByStaffId });
    return false;
  }
  const unicode = isUnicodeSms(message);
  const credit = critical ? { allowed: true } : await consumeInstitutionCredit(prisma.institutionSmsWallet, institutionId, 'SMS', smsParts(message));
  if (!credit.allowed) {
    logger.info(`📱 [SMS BLOCKED — ${credit.reason}] To: ${to}`);
    await logSms({ to, message: logged, provider: 'Simulated Gateway', status: 'FAILED', institutionId, purpose, sentByStaffId });
    return false;
  }

  // the gateway the Super Admin chose (SMS Administration → SMS Gateway), or the server's SMS_API_KEY
  const { activeSmsGateway, sendThrough } = require('../sms/smsGateway');
  const gateway = await activeSmsGateway();

  // SCOMS_NO_OUTBOUND=1 (the test command): never a real SMS, whichever gateway is set (shared/utils/outbound.js)
  if (require('./outbound').outboundDisabled() || !gateway.provider || gateway.provider === 'OFF' || !to) {
    logger.info(`📱 [SIMULATED SMS SENT]
    To:      ${to}
    Message: ${printable}
    ---------------------------------------------`);
    await logSms({ to, message: logged, provider: gateway.provider === 'OFF' ? 'Gateway off (Super Admin)' : 'Simulated Gateway', status: 'SIMULATED', institutionId, purpose, sentByStaffId });
    return true;
  }

  const result = await sendThrough(gateway, { to, message, unicode });
  if (result.ok) {
    logger.info(`📱 SMS successfully sent to ${to} via ${result.provider}`);
    await logSms({ to, message: logged, provider: result.provider, status: 'SENT', institutionId, purpose, sentByStaffId });
    return true;
  }
  logger.error(`❌ Failed to send SMS to ${to} via ${result.provider}: ${result.error}`);
  logger.info(`📱 [FALLBACK SIMULATED SMS]
    To:      ${to}
    Message: ${printable}
    ---------------------------------------------`);
  await logSms({ to, message: logged, provider: result.provider, status: 'FAILED', institutionId, purpose, sentByStaffId });
  return false;
};

// ============================================================
// WhatsApp (Meta WhatsApp Business Cloud API)
// ============================================================

const logWhatsapp = async ({ to, message, provider, status, institutionId, purpose }) => {
  try {
    await prisma.whatsappLog.create({
      data: {
        recipientPhone: to || 'unknown',
        message,
        provider,
        status,
        institutionId: institutionId || null,
        purpose: purpose || null,
      },
    });
  } catch (err) {
    logger.error('❌ Failed to write WhatsappLog record:', err);
  }
};

/**
 * Sends a WhatsApp notification via the Meta WhatsApp Business Cloud API.
 * Falls back to logging to console if the Cloud API isn't configured.
 * `institutionId`/`purpose` are optional context used for usage logging/reporting and,
 * when a wallet has been provisioned for that institution, for credit enforcement.
 */
const sendWhatsAppNotification = async ({ to, message, institutionId, purpose }) => {
  // Feature Flag "WhatsApp sending" (Super Admin) — switched off: skip (no credit used), keep a record
  if (!(await isFeatureOn('whatsapp'))) {
    await logWhatsapp({ to, message, provider: 'Disabled by platform', status: 'DISABLED', institutionId, purpose });
    return false;
  }
  // the student / parent switched this kind of WhatsApp off (Student portal → Settings) — no credit used
  if (await isOptedOut({ institutionId, to, channel: 'whatsapp', purpose })) {
    await logWhatsapp({ to, message, provider: 'Recipient preference', status: 'OPTED_OUT', institutionId, purpose });
    return false;
  }
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  const credit = await consumeInstitutionCredit(prisma.institutionWhatsappWallet, institutionId, 'WhatsApp');
  if (!credit.allowed) {
    logger.info(`💬 [WHATSAPP BLOCKED — ${credit.reason}] To: ${to}`);
    await logWhatsapp({ to, message, provider: 'Simulated WABA', status: 'FAILED', institutionId, purpose });
    return false;
  }

  // SCOMS_NO_OUTBOUND=1 (the test command): never a real WhatsApp message (shared/utils/outbound.js)
  const isMockMode = require('./outbound').outboundDisabled() || !accessToken || !phoneNumberId || accessToken === 'your-whatsapp-access-token' || !to;

  if (isMockMode) {
    logger.info(`💬 [SIMULATED WHATSAPP SENT]
    To:      ${to}
    Message: ${message}
    ---------------------------------------------`);
    await logWhatsapp({ to, message, provider: 'Simulated WABA', status: 'SIMULATED', institutionId, purpose });
    return true;
  }

  try {
    const response = await fetch(`https://graph.facebook.com/v18.0/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: message },
      }),
    });

    const result = await response.json();
    if (response.ok && result.messages) {
      logger.info(`💬 WhatsApp message successfully sent to ${to}`);
      await logWhatsapp({ to, message, provider: 'Meta WABA', status: 'SENT', institutionId, purpose });
      return true;
    } else {
      throw new Error(result.error?.message || 'WhatsApp Cloud API returned failure');
    }
  } catch (err) {
    logger.error(`❌ Failed to send WhatsApp message to ${to}:`, err);
    logger.info(`💬 [FALLBACK SIMULATED WHATSAPP]
    To:      ${to}
    Message: ${message}
    ---------------------------------------------`);
    await logWhatsapp({ to, message, provider: 'Meta WABA', status: 'FAILED', institutionId, purpose });
    return false;
  }
};

module.exports = {
  isUnicodeSms,
  smsParts,
  sendEmailNotification,
  senderAddress,
  sendSMSNotification,
  sendWhatsAppNotification,
};
