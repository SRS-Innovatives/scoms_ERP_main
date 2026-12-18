/**
 * Institute Profile and the dashboard's "Complete your profile" buttons:
 *   - every button the dashboard shows (Logo, Address, Phone, Email, Website) opens a page that has that field
 *     (id="profile-<key>") — a button must never lead to a page with nothing to fill in;
 *   - every field the server lets the school edit has an input on the page;
 *   - the school admin can upload, keep and remove the logo through PATCH /admin/institution-profile;
 *     anything but a PNG / JPG / WebP image up to 2 MB is refused.
 * Uses the demo school; its logo and details are put back at the end.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const prisma = require('../shared/database/client');
const { generateAccessToken } = require('../shared');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
// a real 1×1 PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

(async () => {
  const dashboard = read('IntituteAdmin_module_frontend/src/pages/dashboard/DashboardPage.jsx');
  const page = read('IntituteAdmin_module_frontend/src/pages/setup/InstituteProfilePage.jsx');
  const controller = read('IntituteAdmin_Backend/src/controllers/institutionProfileController.js');

  await test('every "Complete your profile" button opens a page with that field', () => {
    const block = dashboard.slice(dashboard.indexOf('const missing = ['), dashboard.indexOf('].filter(Boolean);', dashboard.indexOf('const missing = [')));
    const keys = [...block.matchAll(/key: '([a-z]+)'/g)].map((m) => (m[1] === 'web' ? 'website' : m[1]));
    assert.ok(keys.length >= 5, `found buttons: ${keys}`);
    assert.ok(dashboard.includes("onComplete('logo')"), 'clicking the logo opens the logo upload');
    assert.ok(dashboard.includes('/admin/setup/profile?focus='), 'buttons open the profile at their field');
    const hasField = (k) => page.includes(`id="profile-${k}"`) || page.includes(`field('${k}')`);
    const missing = ['logo', ...keys].filter((k) => !hasField(k));
    assert.deepStrictEqual(missing, [], `buttons with no field on Institute Profile: ${missing}`);
  });

  await test('every field the server lets the school edit has an input on Institute Profile', () => {
    const editable = JSON.parse(controller.match(/EDITABLE_FIELDS = (\[[^\]]+\])/)[1].replace(/'/g, '"'));
    const noInput = editable.filter((k) => k !== 'logo' && !page.includes(`field('${k}')`));
    assert.deepStrictEqual(noInput, [], `editable on the server but no input on the page: ${noInput}`);
  });

  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true, logo: true, board: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN', status: 'ACTIVE' } });
  const ADM = generateAccessToken({ id: admin.id, email: admin.email, role: admin.role, institutionId: inst.id });
  const app = require('../server/app');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const patch = async (body) => {
    const r = await fetch(`${base}/api/v1/admin/institution-profile`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADM}` }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const logoNow = async () => (await prisma.institution.findUnique({ where: { id: inst.id }, select: { logo: true } })).logo;

  try {
    await test('the school admin uploads a logo; it shows in /auth/me as a cacheable link', async () => {
      const r = await patch({ logo: PNG });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(await logoNow(), PNG);
      const me = await fetch(`${base}/api/v1/admin/auth/me`, { headers: { Authorization: `Bearer ${ADM}` } }).then((x) => x.json());
      const shown = me.data?.institution?.logo || me.data?.user?.institution?.logo;
      assert.ok(shown, 'the profile carries the logo');
      const img = await fetch(shown.startsWith('/') ? `${base}${shown}` : shown);
      assert.strictEqual(img.status, 200);
      assert.match(img.headers.get('content-type'), /image\/png/);
    });

    await test('saving other details sends the logo link back — the logo is kept', async () => {
      const me = await fetch(`${base}/api/v1/admin/auth/me`, { headers: { Authorization: `Bearer ${ADM}` } }).then((x) => x.json());
      const link = me.data?.institution?.logo || me.data?.user?.institution?.logo;
      const r = await patch({ board: 'CBSE test', logo: link });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(await logoNow(), PNG);
    });

    await test('an SVG, a non-image, a web address or a logo over 2 MB is refused; nothing changes', async () => {
      const bad = [
        'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        'data:text/html;base64,PGgxPmhpPC9oMT4=',
        'https://example.com/logo.png',
        `data:image/png;base64,${Buffer.alloc(2 * 1024 * 1024 + 10).toString('base64')}`,
        12345,
      ];
      for (const logo of bad) {
        const r = await patch({ logo });
        assert.strictEqual(r.status, 400, `${String(logo).slice(0, 30)} → ${r.status}`);
      }
      assert.strictEqual(await logoNow(), PNG);
    });

    await test('the school admin removes the logo', async () => {
      const r = await patch({ logo: null });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(await logoNow(), null);
    });
  } finally {
    await prisma.institution.update({ where: { id: inst.id }, data: { logo: inst.logo, board: inst.board } });
    server.close();
    await prisma.$disconnect();
    console.log(`instituteProfileLogo\n${results.join('\n')}`);
    process.exit(failures ? 1 : 0);
  }
})();
