/**
 * Where online meetings run (Super Admin → Integrations → Video meeting server, table PlatformVideoSettings):
 *
 *   JITSI_PUBLIC  free meet.jit.si — the room opens in its own tab / the phone's browser (free meet.jit.si cuts
 *                 calls embedded in another page after 5 minutes). The default, and what happens with no row.
 *   JITSI_OWN     the platform's own Jitsi server (docs/jitsi-server-setup.md) — the call runs INSIDE the
 *                 portals and the parent app, and nobody gets in without a one-time pass from SCOMS:
 *                 a token (JWT, signed with the server's App secret) for that one room only, valid until 30
 *                 minutes after the meeting's end; the teacher / office gets host rights, parents don't.
 *
 * A meeting's own Google Meet / Zoom link (provider LINK) is never affected.
 */
const jwt = require('jsonwebtoken');
const prisma = require('../database/client');

const PROVIDERS = ['JITSI_PUBLIC', 'JITSI_OWN'];
const JOIN_LATE_MINS = 30;

let cached = null; // { at, value }
const CACHE_MS = 60 * 1000;
const forgetVideoSettings = () => { cached = null; };

const readRow = () => prisma.platformVideoSettings.findUnique({ where: { id: 'singleton' } }).catch(() => null);

/** the settings in use → { provider, serverUrl, domain, appId, appSecret } (own server only when complete) */
const activeVideo = async () => {
  if (!cached || Date.now() - cached.at > CACHE_MS) cached = { at: Date.now(), value: await readRow() };
  const s = cached.value;
  if (s?.provider === 'JITSI_OWN' && s.serverUrl && s.appId && s.appSecret) {
    const u = new URL(s.serverUrl);
    return { provider: 'JITSI_OWN', serverUrl: `${u.protocol}//${u.host}`, domain: u.host, appId: s.appId, appSecret: s.appSecret };
  }
  return { provider: 'JITSI_PUBLIC', serverUrl: 'https://meet.jit.si', domain: 'meet.jit.si' };
};

/**
 * The one-time pass for one person into one room of the own server. Claims as the official Jitsi token
 * authentication expects (prosody token auth): aud "jitsi", iss = App ID, sub = the server's domain,
 * room = the room name, context.user = name + whether they are a host.
 */
const passFor = (video, { roomName, displayName, userId, host, scheduledAt, durationMins }) => {
  const nowSec = Math.floor(Date.now() / 1000);
  const endSec = Math.floor(new Date(scheduledAt).getTime() / 1000) + (durationMins + JOIN_LATE_MINS) * 60;
  return jwt.sign(
    {
      aud: 'jitsi',
      iss: video.appId,
      sub: video.domain,
      room: roomName,
      nbf: nowSec - 60,
      exp: Math.max(endSec, nowSec + 10 * 60),
      moderator: host,
      context: {
        user: { id: userId, name: displayName, moderator: host ? 'true' : 'false', affiliation: host ? 'owner' : 'member' },
        features: { recording: false, livestreaming: false },
      },
    },
    video.appSecret,
    { algorithm: 'HS256', header: { typ: 'JWT' } },
  );
};

/**
 * How to open a meeting → { url, mode, embed? }
 *   mode EXTERNAL: open `url` in a new tab / the phone's browser (meet.jit.si, or a Google Meet / Zoom link)
 *   mode EMBED:    show the call inside SCOMS with embed { domain, roomName, jwt, displayName } (own server);
 *                  `url` still works on its own (the pass is in it) — used by the staff app's Start
 */
const joinTarget = async (meeting, { displayName, userId, host }) => {
  if (meeting.provider === 'LINK') return { url: meeting.externalUrl, mode: 'EXTERNAL' };
  const video = await activeVideo();
  if (video.provider === 'JITSI_OWN') {
    const token = passFor(video, { roomName: meeting.roomName, displayName, userId, host, scheduledAt: meeting.scheduledAt, durationMins: meeting.durationMins });
    return {
      url: `${video.serverUrl}/${meeting.roomName}?jwt=${token}#config.prejoinConfig.enabled=false&userInfo.displayName=%22${encodeURIComponent(displayName)}%22`,
      mode: 'EMBED',
      embed: { domain: video.domain, roomName: meeting.roomName, jwt: token, displayName, host },
    };
  }
  return { url: `https://meet.jit.si/${meeting.roomName}#userInfo.displayName=%22${encodeURIComponent(displayName || 'Guest')}%22`, mode: 'EXTERNAL' };
};

// ---------------------------------------------------------------- Super Admin page

const mask = (v) => (v ? `••••${String(v).slice(-4)}` : null);

const videoSettingsForPage = async () => {
  forgetVideoSettings();
  const s = await readRow();
  const active = await activeVideo();
  return {
    provider: s?.provider || 'JITSI_PUBLIC',
    serverUrl: s?.serverUrl || null,
    appId: s?.appId || null,
    appSecretSaved: Boolean(s?.appSecret),
    appSecretShown: mask(s?.appSecret),
    active: { provider: active.provider, domain: active.domain },
    updatedBy: s?.updatedBy || null,
    updatedAt: s?.updatedAt || null,
  };
};

const cleanServerUrl = (v) => {
  let u;
  try { u = new URL(String(v || '').trim()); } catch { throw Object.assign(new Error('Enter the server address, e.g. https://meet.yourschool.in'), { status: 400 }); }
  if (u.protocol !== 'https:') throw Object.assign(new Error('The server address must start with https://'), { status: 400 });
  if (u.hostname === 'meet.jit.si') throw Object.assign(new Error('meet.jit.si is the free server — choose "Free Jitsi" instead'), { status: 400 });
  return `https://${u.host}`;
};

/** saves the choice; an empty App secret keeps the saved one */
const saveVideoSettings = async ({ provider, serverUrl, appId, appSecret, updatedBy }) => {
  if (!PROVIDERS.includes(provider)) throw Object.assign(new Error('Choose Free Jitsi or Own Jitsi server'), { status: 400 });
  const saved = await readRow();
  const data = { provider, updatedBy: updatedBy || null };
  if (provider === 'JITSI_OWN' || serverUrl !== undefined) {
    if (serverUrl) data.serverUrl = cleanServerUrl(serverUrl);
    if (appId !== undefined) data.appId = String(appId || '').trim() || null;
    if (typeof appSecret === 'string' && appSecret.trim()) data.appSecret = appSecret.trim();
  }
  if (provider === 'JITSI_OWN') {
    const missing = [
      !(data.serverUrl || saved?.serverUrl) && 'server address',
      !(data.appId ?? saved?.appId) && 'App ID',
      !(data.appSecret || saved?.appSecret) && 'App secret',
    ].filter(Boolean);
    if (missing.length) throw Object.assign(new Error(`Own Jitsi server: enter the ${missing.join(', ')}`), { status: 400 });
    if ((data.appSecret || '').length && data.appSecret.length < 16) throw Object.assign(new Error('The App secret looks too short — copy the whole JWT_APP_SECRET'), { status: 400 });
  }
  await prisma.platformVideoSettings.upsert({ where: { id: 'singleton' }, update: data, create: { id: 'singleton', ...data } });
  forgetVideoSettings();
  return videoSettingsForPage();
};

/**
 * Test connection: the server answers over HTTPS and serves Jitsi's embed script (external_api.js).
 * (Whether it accepts our passes shows on the first real meeting; the setup guide sets the same App ID / secret.)
 */
const testVideoServer = async () => {
  const video = await activeVideo();
  if (video.provider !== 'JITSI_OWN') return { ok: true, message: 'Using the free meet.jit.si — nothing to test' };
  try {
    const res = await fetch(`${video.serverUrl}/external_api.js`, { method: 'GET', signal: AbortSignal.timeout(10_000) });
    const text = res.ok ? await res.text() : '';
    if (res.ok && /JitsiMeetExternalAPI/.test(text)) return { ok: true, message: `${video.domain} is a working Jitsi server` };
    return { ok: false, message: `${video.domain} answered ${res.status} but is not serving Jitsi (external_api.js missing)` };
  } catch (err) {
    return { ok: false, message: `Could not reach ${video.domain}: ${err.cause?.code || err.message}` };
  }
};

module.exports = { activeVideo, joinTarget, passFor, videoSettingsForPage, saveVideoSettings, testVideoServer, forgetVideoSettings, PROVIDERS };
