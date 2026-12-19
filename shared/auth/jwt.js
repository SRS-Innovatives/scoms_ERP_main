/**
 * JWT Access Token & Refresh Token Signer and Verifier
 *
 * Security note: this used to fall back to hardcoded secrets
 * ("scoms_super_secret_access_key_2026" / "...refresh_key_2026") whenever the real env
 * vars were unset — meaning anyone who had ever seen this source (it's in git history)
 * could forge a valid token for any user, including Super Admin, on any deployment that
 * forgot to set JWT_ACCESS_SECRET/JWT_REFRESH_SECRET. This now fails loudly at startup
 * instead of silently degrading to a known, public secret. Every real deployment
 * (including this one, via .env) already sets both, so this changes nothing about
 * normal operation — it only removes the silent unsafe fallback.
 */

const jwt = require('jsonwebtoken');

const JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET;
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;
const JWT_ACCESS_EXPIRES = process.env.JWT_ACCESS_EXPIRES || '1d';
const JWT_REFRESH_EXPIRES = process.env.JWT_REFRESH_EXPIRES || '7d';

const MAKE_KEY = 'node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"';

/**
 * Lists every problem with the two login keys, in plain words, naming the key but never showing its value.
 * A placeholder ("CHANGE_ME" from .do/app.yaml), a short key or the same key twice would let anyone who guesses it
 * sign in as any user, so on a live server these stop the start. Exported for tests.
 */
const checkJwtSecrets = (env = process.env) => {
  const problems = [];
  const live = env.NODE_ENV === 'production';
  for (const name of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    const raw = env[name];
    if (raw === undefined || raw === '') { problems.push(`${name} is not set.`); continue; }
    const s = String(raw);
    if (!live) continue;
    if (s.length < 32) problems.push(`${name} is only ${s.length} characters long (needs at least 32).`);
    if (/^change[_-]?me$/i.test(s)) problems.push(`${name} is still the placeholder "CHANGE_ME".`);
    else {
      const m = s.match(/^(secret|password|scoms)/i);
      if (m) problems.push(`${name} starts with "${m[1].toLowerCase()}", which looks like an old default or guessable key.`);
    }
  }
  const a = env.JWT_ACCESS_SECRET, r = env.JWT_REFRESH_SECRET;
  if (live && a && r && a === r) problems.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET are the same — they must be two different keys.');
  return problems;
};

const jwtSecretError = (problems) =>
  'Login keys problem — refusing to start:\n'
  + problems.map((p) => `  • ${p}`).join('\n')
  + `\nFix: make a new key with  ${MAKE_KEY}  (run it twice for two keys), put them in this service's environment settings, `
  + 'and use the SAME pair on every SCOMS server. Everyone will need to sign in again once.';

{
  const problems = checkJwtSecrets();
  if (problems.length) throw new Error(jwtSecretError(problems));
}

const generateAccessToken = (payload) => {
  return jwt.sign(payload, JWT_ACCESS_SECRET, { expiresIn: JWT_ACCESS_EXPIRES, algorithm: 'HS256' });
};

const generateRefreshToken = (payload) => {
  return jwt.sign(payload, JWT_REFRESH_SECRET, { expiresIn: JWT_REFRESH_EXPIRES, algorithm: 'HS256' });
};

const verifyAccessToken = (token) => {
  return jwt.verify(token, JWT_ACCESS_SECRET, { algorithms: ['HS256'] });
};

const verifyRefreshToken = (token) => {
  return jwt.verify(token, JWT_REFRESH_SECRET, { algorithms: ['HS256'] });
};

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  checkJwtSecrets,
};
