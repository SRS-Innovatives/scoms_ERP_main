/**
 * One server for everything (DigitalOcean App Platform — docs/digitalocean.md):
 *   server/webApp.js serves the 4 web portals beside the API.
 *   - a page address deep inside a portal opens THAT portal (a refresh on /student/profile is the Student app),
 *   - / and unknown pages open the Institute Admin app; /api/* and /health are never answered with a page,
 *   - a missing asset is a 404, not a page; hashed assets cache for a year, pages never stale,
 *   - pages carry the Vercel site's headers (CSP report-only, so payment scripts are never blocked),
 *   - nothing is mounted when the portals are not built or SERVE_WEB=off (local development: API only),
 *   - .do/app.yaml: Bangalore, health check, migrations before deploy, portals built with the app's own address,
 *   - the server refuses weak sign-in secrets in production (a placeholder left from the app spec, short, or equal).
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const express = require('express');
const { mountWeb, portalOf, isApiPath, PORTALS } = require('../server/webApp');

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

/** a fake dist-web: each portal's index.html says which portal it is, plus one hashed asset */
const fakeBuild = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scoms-web-'));
  for (const p of PORTALS) {
    fs.mkdirSync(path.join(root, p, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(root, p, 'index.html'), `<!doctype html><title>${p}</title>`);
  }
  fs.writeFileSync(path.join(root, 'admin', 'assets', 'index-AbC123.js'), 'console.log(1)');
  fs.writeFileSync(path.join(root, 'admin', 'favicon.svg'), '<svg/>');
  return root;
};

const get = (server, urlPath) => new Promise((resolve, reject) => {
  const { port } = server.address();
  http.get({ host: '127.0.0.1', port, path: urlPath }, (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
  }).on('error', reject);
});

const withApp = async (root, fn) => {
  const app = express();
  app.get('/health', (req, res) => res.json({ ok: true }));
  app.get('/api/v1/admin/ping', (req, res) => res.json({ pong: true }));
  const mounted = mountWeb(app, { root });
  app.use((req, res) => res.status(404).json({ notFound: req.path }));
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  try { return await fn(server, mounted); } finally { server.close(); }
};

(async () => {
  await test('which portal a path belongs to', () => {
    assert.strictEqual(portalOf('/student/profile'), 'student');
    assert.strictEqual(portalOf('/staff'), 'staff');
    assert.strictEqual(portalOf('/super-admin/integrations'), 'super-admin');
    assert.strictEqual(portalOf('/admin/student/list'), 'admin');
    assert.strictEqual(portalOf('/'), 'admin');
    assert.strictEqual(portalOf('/studentx'), 'admin', 'only the exact portal prefix');
    assert.ok(isApiPath('/api/v1/staff/x') && isApiPath('/health') && !isApiPath('/admin/api'));
  });

  await test('a refresh deep inside each portal opens that portal; / opens Institute Admin', async () => {
    const root = fakeBuild();
    await withApp(root, async (server, mounted) => {
      assert.strictEqual(mounted, true);
      for (const [p, want] of [['/student/profile', 'student'], ['/staff/attendance/take', 'staff'], ['/super-admin/dashboard', 'super-admin'], ['/admin/student/list', 'admin'], ['/', 'admin'], ['/login', 'admin']]) {
        const r = await get(server, p);
        assert.strictEqual(r.status, 200, p);
        assert.ok(r.body.includes(`<title>${want}</title>`), `${p} → ${want}, got ${r.body}`);
        assert.strictEqual(r.headers['cache-control'], 'no-cache', `${p}: pages are never stale`);
      }
    });
  });

  await test('the API and /health are never answered with a page', async () => {
    const root = fakeBuild();
    await withApp(root, async (server) => {
      assert.deepStrictEqual(JSON.parse((await get(server, '/health')).body), { ok: true });
      assert.deepStrictEqual(JSON.parse((await get(server, '/api/v1/admin/ping')).body), { pong: true });
      const missing = await get(server, '/api/v1/nothing-here');
      assert.strictEqual(missing.status, 404);
      assert.ok(!missing.body.includes('<title>'), 'a missing API address is not a web page');
    });
  });

  await test('assets: hashed files cached a year, a missing file is a 404 (not a page)', async () => {
    const root = fakeBuild();
    await withApp(root, async (server) => {
      const js = await get(server, '/admin/assets/index-AbC123.js');
      assert.strictEqual(js.status, 200);
      assert.strictEqual(js.headers['cache-control'], 'public, max-age=31536000, immutable');
      assert.strictEqual((await get(server, '/admin/favicon.svg')).headers['cache-control'], 'public, max-age=3600');
      assert.strictEqual((await get(server, '/admin/assets/gone-old.js')).status, 404);
    });
  });

  await test('pages carry the Vercel headers; the content policy only reports, never blocks', async () => {
    const root = fakeBuild();
    await withApp(root, async (server) => {
      const h = (await get(server, '/admin/login')).headers;
      assert.strictEqual(h['x-frame-options'], 'DENY');
      assert.strictEqual(h['x-content-type-options'], 'nosniff');
      assert.ok(/max-age=31536000/.test(h['strict-transport-security']));
      assert.ok(/checkout\.razorpay\.com/.test(h['content-security-policy-report-only']));
      assert.strictEqual(h['content-security-policy'], undefined, 'no enforced policy on pages');
    });
  });

  await test('not built, or SERVE_WEB=off: nothing mounted (API only)', async () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'scoms-web-empty-'));
    await withApp(empty, async (server, mounted) => {
      assert.strictEqual(mounted, false);
      assert.strictEqual((await get(server, '/admin/login')).status, 404);
    });
    const before = process.env.SERVE_WEB;
    process.env.SERVE_WEB = 'off';
    try {
      await withApp(fakeBuild(), async (server, mounted) => assert.strictEqual(mounted, false));
    } finally {
      if (before === undefined) delete process.env.SERVE_WEB; else process.env.SERVE_WEB = before;
    }
  });

  await test('the combined server mounts the portals after every API route; API headers stay strict', () => {
    const src = fs.readFileSync(path.join(__dirname, '../server/app.js'), 'utf8');
    assert.ok(src.indexOf("require('./webApp').mountWeb(app)") > src.indexOf('combinedMobileRouter()'), 'after the API');
    assert.ok(src.indexOf("require('./webApp').mountWeb(app)") < src.indexOf('app.use(errorHandler)'));
    assert.ok(/app\.use\(\['\/api', '\/health'\], helmet\(\)\)/.test(src));
  });

  await test('.do/app.yaml: Bangalore, 1 GB, health check, migrations first, portals built with the app address', () => {
    // Windows checkouts (core.autocrlf) can give the file CRLF line endings; the patterns below expect LF.
    const spec = fs.readFileSync(path.join(__dirname, '../.do/app.yaml'), 'utf8').replace(/\r\n/g, '\n');
    assert.ok(/^region: blr$/m.test(spec));
    assert.ok(/instance_size_slug: apps-s-1vcpu-1gb/.test(spec));
    assert.ok(/http_path: \/health/.test(spec));
    assert.ok(/kind: PRE_DEPLOY[\s\S]*run_command: npx prisma migrate deploy/.test(spec));
    assert.ok(/build_command: .*node scripts\/build-web\.mjs/.test(spec));
    assert.ok(/run_command: node server\/server\.js/.test(spec));
    assert.ok(/key: SCOMS_API_URL\s+scope: BUILD_TIME\s+value: \$\{APP_URL\}/.test(spec));
    assert.ok(/cluster_name: scoms-db/.test(spec));
    for (const k of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'SMS_API_KEY', 'SMTP_PASSWORD', 'FIELD_ENCRYPTION_KEY']) {
      assert.ok(new RegExp(`key: ${k}[^\\n]*\\n\\s+scope: RUN_TIME\\n\\s+type: SECRET`).test(spec), `${k} is a secret`);
    }
  });

  await test('weak sign-in secrets are refused in production (placeholder, short, the same twice)', () => {
    const load = (env) => {
      try {
        execFileSync(process.execPath, ['-e', "require('./shared/auth/jwt')"], { cwd: path.join(__dirname, '..'), env: { PATH: process.env.PATH, ...env }, stdio: 'pipe' });
        return 'started';
      } catch (err) { return String(err.stderr); }
    };
    const strong = 'a'.repeat(20) + 'Zx9'.repeat(10);
    assert.match(load({ NODE_ENV: 'production', JWT_ACCESS_SECRET: 'CHANGE_ME', JWT_REFRESH_SECRET: strong }), /refusing to start/);
    assert.match(load({ NODE_ENV: 'production', JWT_ACCESS_SECRET: 'short-secret', JWT_REFRESH_SECRET: strong }), /refusing to start/);
    assert.match(load({ NODE_ENV: 'production', JWT_ACCESS_SECRET: strong, JWT_REFRESH_SECRET: strong }), /refusing to start/);
    assert.strictEqual(load({ NODE_ENV: 'production', JWT_ACCESS_SECRET: strong, JWT_REFRESH_SECRET: `${strong}2` }), 'started');
    assert.strictEqual(load({ NODE_ENV: 'development', JWT_ACCESS_SECRET: 'dev', JWT_REFRESH_SECRET: 'dev2' }), 'started', 'local development is not blocked');
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
