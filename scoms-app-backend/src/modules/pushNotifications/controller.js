/**
 * Thin HTTP layer: read the request, call the service, format the response.
 * No Prisma calls here — see service.js.
 */
const { sendSuccess, ValidationError, AuthenticationError } = require('../../../../shared');
const { registerDevice, unregisterDevice, dispatchToUsers, VALID_PLATFORMS } = require('./service');

const register = async (req, res, next) => {
  try {
    const { token, platform, shared } = req.body;
    if (!token || !platform) throw new ValidationError('token and platform are required');
    if (!VALID_PLATFORMS.includes(platform)) {
      throw new ValidationError(`platform must be one of: ${VALID_PLATFORMS.join(', ')}`);
    }

    const record = await registerDevice({
      userId: req.user.id,
      institutionId: req.user.institutionId,
      token,
      platform,
      shared: shared === true, // the app holds more than one of this person's logins
    });

    return sendSuccess(res, record, 'Device registered for push notifications');
  } catch (err) {
    next(err);
  }
};

const unregister = async (req, res, next) => {
  try {
    const { token } = req.body;
    if (!token) throw new ValidationError('token is required');

    const result = await unregisterDevice({ userId: req.user.id, token });
    return sendSuccess(res, result, 'Device unregistered');
  } catch (err) {
    next(err);
  }
};

/**
 * Server-to-server only — called by shared/utils/notificationCenter.js from any
 * backend (web or mobile) right after it writes an in-app Notification row, so
 * push delivery piggybacks on every existing notification event with no changes
 * needed at any of those call sites. Authenticated by a shared secret, never by
 * end-user JWT, since there is no end user making this request.
 */
const dispatch = async (req, res, next) => {
  try {
    const secret = req.get('x-internal-secret');
    if (!process.env.INTERNAL_PUSH_SECRET || secret !== process.env.INTERNAL_PUSH_SECRET) {
      throw new AuthenticationError('Invalid internal request');
    }

    const { userIds, title, message, link } = req.body;
    if (!Array.isArray(userIds) || !title || !message) {
      throw new ValidationError('userIds, title and message are required');
    }

    const result = await dispatchToUsers({ userIds, title, message, link });
    return sendSuccess(res, result, 'Push dispatch complete');
  } catch (err) {
    next(err);
  }
};

/**
 * A test notification to yourself: saved in the in-app list and pushed to every phone this account is signed
 * in on (the push goes through the normal path, so this also proves the whole chain works). Tells the app
 * whether real push is set up on the server yet (Firebase) and how many phones are registered.
 */
const testPush = async (req, res, next) => {
  try {
    const { pushNotification } = require('../../../../shared/utils/notificationCenter');
    const { isConfigured } = require('./sender');
    const prisma = require('../../database/client');
    const devices = await prisma.deviceToken.count({ where: { userId: req.user.id } });
    await pushNotification({
      userId: req.user.id, institutionId: req.user.institutionId || null, type: 'TEST',
      title: 'Test notification', message: 'Notifications are working on this phone.', link: '/notifications',
    });
    const configured = isConfigured();
    const message = !configured
      ? 'Push is not switched on at the server yet (Firebase) — the test is in your Notifications list'
      : devices === 0 ? 'This phone is not registered for push yet — allow notifications and open the app again'
        : `Test sent to ${devices} phone${devices === 1 ? '' : 's'}`;
    return sendSuccess(res, { pushConfigured: configured, devices }, message);
  } catch (err) {
    next(err);
  }
};

module.exports = { register, unregister, dispatch, testPush };
