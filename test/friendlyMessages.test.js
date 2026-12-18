/**
 * Pop-up messages in the web portals:
 *   - every message (success or error) stays 5 seconds, pauses under the mouse, and a repeat of the same message
 *     is counted (×2) instead of stacking another copy (shared/components/ToastStack.jsx + toastQueue.mjs);
 *   - an error's technical words are put in plain words (shared/components/friendlyError.mjs); plain messages
 *     are left as they are;
 *   - all four portals use that one pop-up and offer BOTH sets of names (success/error… and notifySuccess/
 *     notifyError…), and no page asks for a name its portal lacks — 17 Institute Admin screens once called
 *     error()/success(), which did not exist there, and crashed instead of showing the message;
 *   - the login page's messages also stay 5 seconds and go through the same plain words;
 *   - the server's own error wording (shared/middleware/errorHandler.js) is plain too.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

// the server-wording check passes a fake fault through the error handler: never let it send a real alert
delete process.env.ALERT_WEBHOOK_URL;
delete process.env.ALERT_EMAIL_TO;

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const PORTALS = ['SuperAdmin_module_forntend', 'IntituteAdmin_module_frontend', 'Staff_module_frontend', 'Student_module_frontend'];
const NAMES = ['success', 'error', 'info', 'warning', 'notifySuccess', 'notifyError', 'notifyInfo', 'notifyWarning', 'toasts', 'addToast', 'removeToast'];
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : /\.(jsx?|tsx?)$/.test(d.name) ? [path.join(dir, d.name)] : []));

(async () => {
  const { friendlyError, fieldWords } = await import(pathToFileURL(path.join(ROOT, 'shared/components/friendlyError.mjs')).href);
  const { TOAST_MS, nextToasts } = await import(pathToFileURL(path.join(ROOT, 'shared/components/toastQueue.mjs')).href);

  await test('technical errors become plain words with a clear title', () => {
    const cases = [
      ['Failed to fetch', 'No connection', /Can't reach SCOMS\. Check your internet/],
      ['NetworkError when attempting to fetch resource.', 'No connection', /Can't reach SCOMS/],
      ['Load failed', 'No connection', /Can't reach SCOMS/],
      ['API Error: 500', 'Server problem', /Something went wrong on our side/],
      ['Internal server error', 'Server problem', /Something went wrong on our side/],
      ['Download failed with status 502', 'Server problem', /on our side/],
      ['Unexpected token < in JSON at position 0', 'Server problem', /on our side/],
      ['Service temporarily unavailable: cannot connect to the database. Please try again shortly.', 'Server problem', /database/],
      ['API Error: 403', 'Not allowed', /don't have permission/],
      ['API Error: 404', 'Not found', /no longer exists/],
      ['Record to update/delete was not found.', 'Not found', /no longer exists/],
      ['API Error: 413', 'Too large', /too large/],
      ['request entity too large', 'Too large', /too large/],
      ['API Error: 429', 'Too many tries', /wait a minute/],
      ['API Error: 401', 'Signed out', /sign in again/],
      ['jwt expired', 'Signed out', /sign in again/],
      ['Invalid input: Argument dob: Invalid value provided. Expected DateTime', 'Please check', /"date of birth"/],
      ['Invalid input: Argument `admissionNo`: Invalid value', 'Please check', /"admission number"/],
      ["Cannot read properties of undefined (reading 'map')", 'Something went wrong', /Refresh the page/],
      ['x.filter is not a function', 'Something went wrong', /Refresh the page/],
      ['Failed to fetch dynamically imported module: /assets/Page-abc.js', 'Page updated', /Refresh the page to load the new version/],
      ['', 'Something went wrong', /Please try again/],
      ['API Error', 'Something went wrong', /Please try again/],
    ];
    for (const [raw, title, re] of cases) {
      const out = friendlyError(raw);
      assert.strictEqual(out.title, title, `"${raw}" → title "${out.title}"`);
      assert.match(out.message, re, `"${raw}" → "${out.message}"`);
      assert.ok(!/fetch|API Error|Argument|undefined|JSON|status \d/i.test(out.message), `still technical: "${out.message}"`);
    }
  });

  await test("a page's own lead-in is kept, reworded: \"Failed to load exams: Failed to fetch\"", () => {
    const out = friendlyError('Failed to load exams: Failed to fetch');
    assert.strictEqual(out.title, 'No connection');
    assert.match(out.message, /^Couldn't load exams\. Can't reach SCOMS/);
    assert.match(friendlyError('Upload failed: API Error: 413').message, /^Upload didn't work\. The file or data is too large/);
    assert.match(friendlyError('Failed to save profile: Internal server error').message, /^Couldn't save profile\. Something went wrong on our side/);
  });

  await test('plain messages are shown as they are; a page title other than "Error" is kept', () => {
    for (const plain of ['Remarks are required', 'Only a University institution has affiliated colleges to manage', 'Fill in [date] before sending', 'Too many wrong passwords — this account is locked for 10 more minutes.', 'Failed to save profile: The logo must be 2 MB or smaller.']) {
      assert.strictEqual(friendlyError(plain).message, plain);
    }
    assert.strictEqual(friendlyError('Remarks are required', 'Not saved').title, 'Not saved');
    assert.strictEqual(friendlyError('Remarks are required', 'Error').title, "Couldn't complete that");
    assert.strictEqual(friendlyError(new Error('Failed to fetch')).title, 'No connection');
    assert.strictEqual(fieldWords('sectionId'), 'section');
    assert.strictEqual(fieldWords('date_of_birth'), 'date of birth');
  });

  await test('every message stays 5 seconds; a repeat is counted, not stacked; at most 5 on screen', () => {
    assert.strictEqual(TOAST_MS, 5000);
    let list = nextToasts([], { message: 'A', type: 'error', title: 'T' }, 1);
    list = nextToasts(list, { message: 'A', type: 'error', title: 'T' }, 2);
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].count, 2);
    assert.strictEqual(list[0].seen, 2, 'the repeat restarts its 5 seconds');
    list = nextToasts(list, { message: 'A', type: 'success', title: 'T' }, 3);
    assert.strictEqual(list.length, 2, 'a success with the same words is a different message');
    for (let i = 0; i < 10; i += 1) list = nextToasts(list, { message: `m${i}`, type: 'info', title: '' }, 10 + i);
    assert.strictEqual(list.length, 5);
    assert.strictEqual(list[4].message, 'm9');
    const stack = read('shared/components/ToastStack.jsx');
    assert.match(stack, /onMouseEnter=\{\(\) => setPaused\(true\)\}/, 'pauses under the mouse');
    assert.match(stack, /animationPlayState: paused \? 'paused' : 'running'/, 'the time bar pauses too');
    assert.match(stack, /\$\{TOAST_MS\}ms linear/, 'the time bar runs for TOAST_MS');
    assert.match(stack, /role=\{urgent \? 'alert' : 'status'\}/, 'errors are announced to screen readers');
  });

  await test('all four portals use the one pop-up, with plain-word errors and both sets of names', () => {
    for (const dir of PORTALS) {
      const ctx = read(`${dir}/src/context/NotificationContext.jsx`);
      assert.match(ctx, /<ToastStack /, `${dir}: uses ToastStack`);
      assert.match(ctx, /friendlyError\(message, title\)/, `${dir}: errors go through friendlyError`);
      assert.ok(!/setTimeout/.test(ctx), `${dir}: no timer of its own (ToastStack keeps the 5 seconds)`);
      for (const n of NAMES) assert.match(ctx, new RegExp(`\\b${n}\\b[,:\\n ]`), `${dir}: offers ${n}`);
    }
  });

  await test('no page asks useNotification() for a name its portal does not offer', () => {
    const bad = [];
    for (const dir of PORTALS) {
      for (const file of walk(path.join(ROOT, dir, 'src'))) {
        const src = fs.readFileSync(file, 'utf8');
        for (const m of src.matchAll(/(?:const|let)\s*\{([^}]*)\}\s*=\s*useNotification\(\)/g)) {
          for (const part of m[1].split(',').map((p) => p.trim()).filter(Boolean)) {
            const name = part.split(':')[0].trim();
            if (!NAMES.includes(name)) bad.push(`${path.relative(ROOT, file)}: ${name}`);
          }
        }
        for (const m of src.matchAll(/useNotification\(\)\.(\w+)/g)) if (!NAMES.includes(m[1])) bad.push(`${path.relative(ROOT, file)}: ${m[1]}`);
      }
    }
    assert.deepStrictEqual(bad, []);
  });

  await test('the login page: 5 seconds for every message, errors in plain words', () => {
    const login = read('shared/components/UnifiedLoginPage.jsx');
    const notify = login.slice(login.indexOf('const notify = {'), login.indexOf('};', login.indexOf('const notify = {')));
    assert.match(notify, /friendlyError\(message\)/);
    assert.strictEqual((notify.match(/autoClose: TOAST_MS/g) || []).length, 3, notify);
    assert.match(login, /pauseOnHover/);
  });

  await test("the server's own error wording is plain", async () => {
    const errorHandler = require('../shared/middleware/errorHandler');
    const run = (err, env) => {
      const before = process.env.NODE_ENV;
      if (env) process.env.NODE_ENV = env;
      let out = null;
      const res = { status(c) { this.code = c; return this; }, json(b) { out = { status: this.code, ...b }; return this; } };
      try { errorHandler(err, { originalUrl: '/t', method: 'POST', ip: '::1', headers: {} }, res, () => {}); } finally { process.env.NODE_ENV = before; }
      return out;
    };
    const v = Object.assign(new Error('Invalid `prisma.student.create()` invocation:\n\nArgument `dob`: Invalid value provided. Expected DateTime, provided String.'), { name: 'PrismaClientValidationError' });
    let r = run(v);
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.message, 'Please check "date of birth": the value isn\'t in the right format.');
    const missing = Object.assign(new Error('Invalid `prisma.staff.create()` invocation:\n\nArgument `firstName` is missing.'), { name: 'PrismaClientValidationError' });
    assert.strictEqual(run(missing).message, 'Please fill in "first name".');
    r = run(Object.assign(new Error('Not found'), { code: 'P2025', meta: {} }));
    assert.strictEqual(r.status, 404);
    assert.match(r.message, /no longer exists/);
    r = run(Object.assign(new Error('request entity too large'), { type: 'entity.too.large', status: 413 }));
    assert.strictEqual(r.status, 413);
    assert.match(r.message, /too large/);
    r = run(new TypeError('x is undefined'), 'production');
    assert.strictEqual(r.status, 500);
    assert.match(r.message, /Something went wrong on our side/);
  });

  console.log(`friendlyMessages\n${results.join('\n')}`);
  process.exit(failures ? 1 : 0);
})();
