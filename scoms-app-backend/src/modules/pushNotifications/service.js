/**
 * All Prisma access for device-token registration lives here — controllers never
 * touch `prisma` directly, so the query logic can be read/tested/changed in one
 * place regardless of which route (student or staff) called it.
 */
const prisma = require('../../database/client');
const { sendPushToTokens } = require('./sender');
const { ValidationError } = require('../../../../shared');

const VALID_PLATFORMS = ['ANDROID', 'IOS'];

function assertValidPlatform(platform) {
  if (!VALID_PLATFORMS.includes(platform)) {
    throw new ValidationError(`platform must be one of: ${VALID_PLATFORMS.join(', ')}`);
  }
}

/** Registers this phone for the signed-in user. Normally the phone belongs to one person: any other account
 * it was registered for (phone re-logged-in as someone else) is dropped, so it is never left pointing at the
 * old one. `shared` = the app holds several of the same person's logins (a parent with children in two
 * schools switches between them in the app): the phone stays registered for the others too, so it gets
 * every school's notifications. Each login registers itself with its own token, so nobody can add a phone
 * to an account they are not signed in to. */
async function registerDevice({ userId, institutionId, token, platform, shared = false }) {
  assertValidPlatform(platform);

  if (!shared) await prisma.deviceToken.deleteMany({ where: { token, userId: { not: userId } } });
  return prisma.deviceToken.upsert({
    where: { token_userId: { token, userId } },
    update: { institutionId: institutionId ?? null, platform, lastSeenAt: new Date() },
    create: { userId, institutionId: institutionId ?? null, token, platform },
    select: { id: true, platform: true, lastSeenAt: true },
  });
}

/** Scoped to userId so one user can never remove another user's device token by
 * guessing/replaying its value. */
async function unregisterDevice({ userId, token }) {
  const result = await prisma.deviceToken.deleteMany({ where: { token, userId } });
  return { removed: result.count > 0 };
}

/** Looks up every device registered to these users and sends the same push to all
 * of them, then prunes any token FCM reports as dead/unregistered — the only place
 * that ever deletes a token on the server's own initiative (registration/logout
 * only ever touch the caller's own token). Called from the internal dispatch route
 * that shared/utils/notificationCenter.js hits after writing the in-app Notification
 * row, so every existing pushNotification()/pushNotificationToMany() call site
 * across every backend gets real push delivery for free, with no code duplicated
 * there and no dependency on this folder's Prisma client from outside this folder. */
async function dispatchToUsers({ userIds, title, message, link }) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!ids.length) return { recipients: 0 };

  const devices = await prisma.deviceToken.findMany({
    where: { userId: { in: ids } },
    select: { token: true },
  });
  if (!devices.length) return { recipients: 0 };

  const tokens = [...new Set(devices.map((d) => d.token))]; // one push per phone, even if two of its logins are told
  const result = await sendPushToTokens(tokens, { title, body: message, data: link ? { link } : {} });

  if (result.invalidTokens.length) {
    await prisma.deviceToken.deleteMany({ where: { token: { in: result.invalidTokens } } });
  }

  return { recipients: tokens.length, ...result };
}

module.exports = { registerDevice, unregisterDevice, dispatchToUsers, VALID_PLATFORMS };
