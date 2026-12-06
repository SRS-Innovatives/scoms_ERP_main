/**
 * Login page "Remember me" (shared/components/rememberSession.mjs) and the page's wiring.
 *   - ticked:    the session stays and the sign-in ID is remembered for next time,
 *   - unticked:  the session ends when the BROWSER closes (a session cookie is the marker: sessionStorage belongs
 *                to one tab, so a second tab or a reload must NOT sign anyone out), and no ID is kept,
 *   - safety:    cookies blocked → never sign anyone out at every page load; someone already signed in before this
 *                existed (no scope stored) is untouched; only sign-in keys are removed, not other settings.
 *   - wiring:    the four portal-picker cards are gone, alerts use react-toastify, every portal loads the check
 *                first and can resolve react-toastify.
 *
 * No browser: localStorage, sessionStorage and the cookie jar are small in-memory stand-ins.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { pathToFileURL } = require('url');

const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');

const memoryStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, _m: m };
};
/** a cookie jar behaving like document.cookie (a cookie without expiry lives until "the browser closes") */
const cookieJar = ({ blocked = false } = {}) => {
  const jar = new Map();
  return {
    get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join('; '); },
    set cookie(str) { if (blocked) return; const [pair] = String(str).split(';'); const [k, v] = pair.split('='); jar.set(k.trim(), v); },
    _closeBrowser: () => jar.clear(),
  };
};
const setup = (opts) => {
  globalThis.localStorage = memoryStorage();
  globalThis.sessionStorage = memoryStorage();
  globalThis.document = cookieJar(opts);
  globalThis.location = { protocol: 'https:' };
};
const signedIn = () => {
  ['scoms_access_token', 'scoms_refresh_token', 'scoms_user', 'scoms_admin_token', 'scoms_admin_user'].forEach((k) => localStorage.setItem(k, 'x'));
  localStorage.setItem('scoms_theme', 'dark'); // not a sign-in key: must survive
};
const stillSignedIn = () => localStorage.getItem('scoms_access_token') !== null && localStorage.getItem('scoms_refresh_token') !== null;

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push(`  ok   ${name}`);
  } catch (err) {
    failures += 1;
    results.push(`  FAIL ${name}\n       ${err.message}`);
  }
};

(async () => {
  const m = await import(pathToFileURL(path.join(__dirname, '../shared/components/rememberSession.mjs')).href);

  await test('ticked: the session is kept for good, the ID is remembered, and a browser restart does not sign you out', () => {
    setup(); signedIn();
    assert.strictEqual(m.applySessionChoice('STAFF', { remember: true, identifier: 'EMP-2025-0001' }), 'device');
    assert.strictEqual(m.getRememberedId('STAFF'), 'EMP-2025-0001');
    document._closeBrowser();
    assert.strictEqual(m.enforceSessionScope(), false);
    assert.ok(stillSignedIn());
  });

  await test('unticked: no ID is kept (and one remembered before is forgotten)', () => {
    setup(); signedIn();
    m.applySessionChoice('STAFF', { remember: true, identifier: 'EMP-1' });
    m.applySessionChoice('STAFF', { remember: false, identifier: 'EMP-1' });
    assert.strictEqual(m.getRememberedId('STAFF'), '');
  });

  await test('unticked: a reload or a second tab does NOT sign you out; closing the browser does', () => {
    setup(); signedIn();
    assert.strictEqual(m.applySessionChoice('INSTITUTE_ADMIN', { remember: false, identifier: 'a@b.in' }), 'browser');
    assert.strictEqual(m.enforceSessionScope(), false, 'same browser session (reload / another tab)');
    assert.ok(stillSignedIn());
    document._closeBrowser(); // the browser was closed: the session cookie is gone
    assert.strictEqual(m.enforceSessionScope(), true);
    assert.ok(!stillSignedIn(), 'the stored sign-in is cleared');
    ['scoms_access_token', 'scoms_refresh_token', 'scoms_user', 'scoms_admin_token', 'scoms_admin_user'].forEach((k) => assert.strictEqual(localStorage.getItem(k), null, k));
    assert.strictEqual(localStorage.getItem('scoms_theme'), 'dark', 'settings that are not a sign-in survive');
    assert.match(sessionStorage.getItem('scoms_signed_out_reason'), /browser was closed/, 'the login page can say why');
    assert.strictEqual(m.enforceSessionScope(), false, 'and it only happens once');
  });

  await test('cookies blocked: it falls back to staying signed in rather than signing you out on every page load', () => {
    setup({ blocked: true }); signedIn();
    assert.strictEqual(m.applySessionChoice('STUDENT', { remember: false, identifier: 'ADM/1' }), 'device');
    assert.strictEqual(m.enforceSessionScope(), false);
    assert.ok(stillSignedIn());
  });

  await test('someone already signed in before this existed (no scope stored) is left alone', () => {
    setup(); signedIn();
    assert.strictEqual(m.enforceSessionScope(), false);
    assert.ok(stillSignedIn());
  });

  await test('the remembered ID is kept per portal', () => {
    setup();
    m.applySessionChoice('STAFF', { remember: true, identifier: 'EMP-7' });
    m.applySessionChoice('STUDENT', { remember: true, identifier: 'ADM/9' });
    assert.strictEqual(m.getRememberedId('STAFF'), 'EMP-7');
    assert.strictEqual(m.getRememberedId('STUDENT'), 'ADM/9');
    assert.strictEqual(m.getRememberedId('SUPER_ADMIN'), '');
  });

  await test('storage that throws (private mode / blocked) never breaks the login page', () => {
    setup();
    globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
    assert.strictEqual(m.getRememberedId('STAFF'), '');
    assert.doesNotThrow(() => m.applySessionChoice('STAFF', { remember: true, identifier: 'x' }));
    assert.strictEqual(m.enforceSessionScope(), false);
  });

  await test('the login page: no portal picker, alerts through react-toastify, Remember me wired to the helper', () => {
    const src = read('../shared/components/UnifiedLoginPage.jsx');
    assert.ok(!/handleModuleSelect|visibleModules|Role Selector/.test(src), 'the four portal cards are gone');
    assert.ok(/from 'react-toastify'/.test(src) && /<ToastContainer/.test(src));
    assert.ok(!/setErrorMessage|setSuccessMessage|animate-shake/.test(src), 'no inline alert banners left');
    // one sign-in page for everyone: the choice is kept for the portal the account belongs to, and the ID for all
    assert.ok(/applySessionChoice\(target\.id,\s*\{\s*remember:\s*rememberMe/.test(src), 'the checkbox is used');
    assert.ok(/applySessionChoice\(ANY_PORTAL,\s*\{\s*remember:\s*rememberMe/.test(src), 'the ID is remembered for every portal');
    assert.ok(/getRememberedId\(/.test(src));
    assert.ok(!/Remember for 30 days/.test(src), 'the false "30 days" promise is gone (a session lasts 7 days)');
    // the exports other pages rely on
    assert.ok(/export const MODULE_ROLES/.test(src) && /export const getModuleApiUrl/.test(src));
  });

  await test('every portal loads the session check FIRST and can resolve react-toastify', () => {
    for (const d of ['IntituteAdmin_module_frontend', 'Staff_module_frontend', 'Student_module_frontend', 'SuperAdmin_module_forntend']) {
      const main = read(`../${d}/src/main.jsx`);
      const firstImport = main.split('\n').find((l) => l.startsWith('import '));
      assert.ok(/sessionScopeBoot\.mjs/.test(firstImport), `${d}: the check is the first import`);
      assert.ok(/'react-toastify'/.test(read(`../${d}/vite.config.js`)), `${d}: vite alias for react-toastify`);
      assert.ok(/"react-toastify"/.test(read(`../${d}/package.json`)), `${d}: dependency`);
    }
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
})();
