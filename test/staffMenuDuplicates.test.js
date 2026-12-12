/**
 * Staff portal menu: no two menu items open the same page.
 * 15 items used to repeat another page (e.g. three lab items all opened Lab Inventory). They are gone from the menu;
 * their old addresses forward to the real page so bookmarks keep working.
 *   - every menu path has its own page (not a redirect, not a wrapper that only renders another page),
 *   - no page component is reached from two menu items,
 *   - the 15 old addresses forward to the right page,
 *   - nothing links to a removed page, and the feature catalog does not list one.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const nav = read('Staff_module_frontend/src/routes/navigationConfig.js');
const routes = read('Staff_module_frontend/src/routes/AppRoutes.jsx');

const FORWARDS = {
  'assignments/evaluate': 'assignments/submissions',
  'communication/notices': 'communication/announcements',
  'events/competitions': 'events/duties',
  'exams/internal': 'exams/marks-entry',
  'lab/return': 'lab/inventory',
  'lab/maintenance': 'lab/inventory',
  'lab/usage': 'lab/inventory',
  'leave/status': 'leave/balance',
  'leave/history': 'leave/balance',
  'library/status': 'library/return',
  'materials/subject': 'materials/library',
  'reports/performance': 'performance/subject',
  'self-attendance/monthly': 'self-attendance/my',
  'self-attendance/summary': 'self-attendance/my',
  'timetable/my': 'timetable/weekly',
};

let failures = 0;
const results = [];
const test = (name, fn) => {
  try {
    fn();
    results.push(`  ok   ${name}`);
  } catch (err) {
    failures += 1;
    results.push(`  FAIL ${name}\n       ${err.message}`);
  }
};

const menuPaths = [...nav.matchAll(/path: '\/staff\/([^'?]+)'/g)].map((m) => m[1]);
const elementFor = (p) => {
  const m = routes.match(new RegExp(`<Route path="${p.replace(/[/-]/g, (c) => `\\${c}`)}" element=\\{<(\\w+)`));
  return m ? m[1] : null;
};
const lazyFile = (comp) => (routes.match(new RegExp(`const ${comp} = lazy\\(\\(\\) => import\\('\\.\\./pages/([^']+)'\\)\\)`)) || [])[1];

test('every menu item opens its own page (no redirect, no page that only renders another page)', () => {
  const bad = [];
  for (const p of menuPaths) {
    const comp = elementFor(p);
    if (!comp) continue; // a few menu paths are drawn by a parent route (e.g. dashboard)
    if (comp === 'Navigate') { bad.push(`${p}: redirect`); continue; }
    const file = lazyFile(comp);
    if (!file) continue;
    const src = fs.readFileSync(path.join(root, 'Staff_module_frontend/src/pages', `${file}.jsx`), 'utf8');
    if (src.split('\n').length <= 12 && /return <\w+\s*\/>;/.test(src)) bad.push(`${p}: only renders another page`);
  }
  assert.deepStrictEqual(bad, []);
});

test('no page is reached from two menu items, and no address is listed twice', () => {
  assert.deepStrictEqual(menuPaths.filter((p, i) => menuPaths.indexOf(p) !== i), [], 'an address listed twice');
  const seen = new Map();
  const dup = [];
  for (const p of menuPaths) {
    const comp = elementFor(p);
    if (!comp || comp === 'Navigate') continue;
    if (seen.has(comp)) dup.push(`${comp}: ${seen.get(comp)} and ${p}`);
    seen.set(comp, p);
  }
  assert.deepStrictEqual(dup, []);
});

test('the 15 old addresses forward to the real page', () => {
  for (const [from, to] of Object.entries(FORWARDS)) {
    assert.ok(routes.includes(`<Route path="${from}" element={<Navigate to="/staff/${to}" replace />} />`), from);
    assert.ok(!menuPaths.includes(from), `${from} is not in the menu`);
    assert.ok(menuPaths.includes(to), `${to} (the real page) is in the menu`);
  }
  assert.strictEqual(menuPaths.length, 93); // 91 + My Approvals (Workflow Engine) + Online Meetings
});

test('Parent-Teacher Meetings is one top-level item, shown only when the school has the PTM module', () => {
  // the Sidebar hides a top-level item whose key is a module that is off — so PTM must stay top-level with key 'ptm'
  const block = nav.match(/\{\s*key: 'ptm',[\s\S]*?\}/);
  assert.ok(block && /path: '\/staff\/performance\/parent-notes'/.test(block[0]), 'the top-level ptm item');
  assert.ok(!/key: 'parent-notes'/.test(nav), 'no second copy under Student Performance');
});

test('nothing links to a removed page; the feature catalog does not list one', () => {
  const dashboard = read('Staff_module_frontend/src/pages/dashboard/StaffDashboardPage.jsx');
  assert.ok(!dashboard.includes("'/staff/leave/history'"));
  const catalog = read('shared/constants/featureCatalog.js');
  for (const from of Object.keys(FORWARDS)) {
    if (from === 'timetable/my') continue; // also the name of an API route (/timetable/my), not a page here
    assert.ok(!new RegExp(`staff: \\[[^\\]]*'${from}'`).test(catalog), `catalog still lists ${from}`);
  }
});

console.log(results.join('\n'));
if (failures) {
  console.error(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall passed');
