// The login-key startup check names the exact key and problem, and never prints the key itself.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');

const good1 = 'a'.repeat(40) + '1';
const good2 = 'b'.repeat(40) + '2';
// Loading the module runs the check on this process's settings, so give it good keys first.
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || good1;
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || good2;
const { checkJwtSecrets } = require('../shared/auth/jwt');
const prod = (a, r) => ({ NODE_ENV: 'production', JWT_ACCESS_SECRET: a, JWT_REFRESH_SECRET: r });

test('good keys pass', () => {
  assert.deepStrictEqual(checkJwtSecrets(prod(good1, good2)), []);
});

test('missing key is named', () => {
  const p = checkJwtSecrets({ NODE_ENV: 'production', JWT_ACCESS_SECRET: good1 });
  assert.deepStrictEqual(p, ['JWT_REFRESH_SECRET is not set.']);
});

test('short key says its length', () => {
  const p = checkJwtSecrets(prod('x'.repeat(20), good2));
  assert.deepStrictEqual(p, ['JWT_ACCESS_SECRET is only 20 characters long (needs at least 32).']);
});

test('old scoms default and placeholder are named', () => {
  const p = checkJwtSecrets(prod('scoms_super_secret_access_key_2026_xxxxxxxx', 'CHANGE_ME'));
  assert.ok(p.some((s) => s.startsWith('JWT_ACCESS_SECRET starts with "scoms"')));
  assert.ok(p.includes('JWT_REFRESH_SECRET is still the placeholder "CHANGE_ME".'));
});

test('same key twice is called out', () => {
  const p = checkJwtSecrets(prod(good1, good1));
  assert.deepStrictEqual(p, ['JWT_ACCESS_SECRET and JWT_REFRESH_SECRET are the same — they must be two different keys.']);
});

test('outside production only missing keys stop the start', () => {
  assert.deepStrictEqual(checkJwtSecrets({ JWT_ACCESS_SECRET: 'short', JWT_REFRESH_SECRET: 'short' }), []);
  assert.deepStrictEqual(checkJwtSecrets({ JWT_ACCESS_SECRET: 'short' }), ['JWT_REFRESH_SECRET is not set.']);
});

test('real startup message lists the problem and hides the key value', () => {
  const secret = 'scoms_super_secret_access_key_2026';
  let out = '';
  try {
    execFileSync(process.execPath, ['-e', "require('./shared/auth/jwt')"], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, NODE_ENV: 'production', JWT_ACCESS_SECRET: secret, JWT_REFRESH_SECRET: good2 },
      stdio: 'pipe',
    });
    assert.fail('should not start');
  } catch (e) { out = String(e.stderr || ''); }
  assert.match(out, /Login keys problem — refusing to start/);
  assert.match(out, /JWT_ACCESS_SECRET starts with "scoms"/);
  assert.match(out, /SAME pair on every SCOMS server/);
  assert.ok(!out.includes(secret), 'key value must not be printed');
});
