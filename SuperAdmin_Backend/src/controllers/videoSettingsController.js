/**
 * Super Admin → Integrations → Video meeting server — free meet.jit.si or the platform's own Jitsi server
 * (shared/meetings/videoProvider.js). The App secret is saved encrypted and only ever shown masked; the audit
 * log records the change, never the secret.
 */
const { prisma, sendSuccess, ValidationError } = require('../../../shared');
const video = require('../../../shared/meetings/videoProvider');

const getVideoSettings = async (req, res, next) => {
  try { return sendSuccess(res, await video.videoSettingsForPage(), 'Video meeting server'); } catch (err) { next(err); }
};

const saveVideoSettings = async (req, res, next) => {
  try {
    const { provider, serverUrl, appId, appSecret } = req.body || {};
    const before = await video.videoSettingsForPage();
    let after;
    try {
      after = await video.saveVideoSettings({ provider, serverUrl, appId, appSecret, updatedBy: req.user.email || req.user.id });
    } catch (err) {
      if (err.status === 400) throw new ValidationError(err.message);
      throw err;
    }
    await prisma.auditLog.create({
      data: {
        userId: req.user.id, action: 'VIDEO_SERVER_SETTINGS', module: 'MEETINGS', entity: 'PlatformVideoSettings', entityId: 'singleton',
        oldValues: JSON.stringify({ provider: before.provider, serverUrl: before.serverUrl, appId: before.appId }),
        newValues: JSON.stringify({ provider: after.provider, serverUrl: after.serverUrl, appId: after.appId, appSecretChanged: Boolean(appSecret && String(appSecret).trim()) }),
        ipAddress: req.ip || '',
      },
    }).catch(() => {});
    return sendSuccess(res, after, after.active.provider === 'JITSI_OWN' ? `Meetings now run on ${after.active.domain}` : 'Meetings use the free meet.jit.si');
  } catch (err) { next(err); }
};

const testVideoServer = async (req, res, next) => {
  try {
    video.forgetVideoSettings();
    const r = await video.testVideoServer();
    return sendSuccess(res, r, r.message);
  } catch (err) { next(err); }
};

module.exports = { getVideoSettings, saveVideoSettings, testVideoServer };
