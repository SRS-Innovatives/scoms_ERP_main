/**
 * The account email (shared/email/registrationEmail.js) sent when an account is registered — and when an admin
 * issues a new password — plus the From address needed by Resend.
 *   - it carries the login details, the right portal, and a Sign-in button only when WEB_APP_URL is set,
 *   - every value is HTML-escaped (a name like "<script>" must never become markup),
 *   - it is built for email clients: inline styles, tables, no <style>/<script>, no images to host,
 *   - registering an account actually sends this HTML (and a plain-text copy),
 *   - SMTP_FROM is used for the From; with Resend's SMTP login ("resend") and no SMTP_FROM there is no valid From.
 */
const assert = require('assert');

const { registrationEmail, loginUrlFor, LOGIN_PATH } = require('../shared/email/registrationEmail');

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
const base = { name: 'Asha Kumar', institutionName: 'Delhi Public School', portal: 'Student & Parent', loginId: 'ADM/2026/00042', password: 'Kt7vR4mq2X' };

(async () => {
  await test('a new account: subject, greeting, all the login details, the next steps', () => {
    const m = registrationEmail({ ...base, loginUrl: null });
    assert.strictEqual(m.subject, 'Delhi Public School — your SCOMS account is ready');
    for (const s of ['Welcome to Delhi Public School', 'Dear Asha Kumar,', 'Student &amp; Parent', 'ADM/2026/00042', 'Kt7vR4mq2X', 'choose your own password', 'Keep this password private']) {
      assert.ok(m.html.includes(s), `html has "${s}"`);
    }
    assert.ok(m.html.includes('your sign-in details are inside'), 'a preview line for the inbox');
  });

  await test('a reset: different subject and wording, same details', () => {
    const m = registrationEmail({ ...base, reason: 'reset', loginUrl: null });
    assert.strictEqual(m.subject, 'Delhi Public School — your new SCOMS password');
    assert.ok(m.html.includes('Your password has been reset'));
    assert.ok(m.html.includes('signed out on every device'));
    assert.ok(m.html.includes('Kt7vR4mq2X'));
  });

  await test('the plain-text copy has everything too (for clients that do not show HTML)', () => {
    const m = registrationEmail({ ...base, loginUrl: 'https://scoms.example.in/student/login' });
    for (const s of ['Dear Asha Kumar,', 'Login ID:           ADM/2026/00042', 'Temporary password: Kt7vR4mq2X', 'Sign in: https://scoms.example.in/student/login']) assert.ok(m.text.includes(s), s);
    assert.ok(!/<[a-z]/i.test(m.text), 'no markup in the text copy');
  });

  await test('the Sign-in button goes to the right portal, only when the web address is set', () => {
    assert.strictEqual(loginUrlFor('Staff', 'https://scoms-erp-main.vercel.app/'), 'https://scoms-erp-main.vercel.app/staff/login');
    assert.strictEqual(loginUrlFor('Institute Admin', 'https://x.in'), 'https://x.in/admin/login');
    assert.strictEqual(loginUrlFor('Super Admin', 'https://x.in'), 'https://x.in/super-admin/login');
    assert.strictEqual(loginUrlFor('Student & Parent', 'https://x.in'), 'https://x.in/student/login');
    assert.strictEqual(loginUrlFor('Staff', ''), null, 'not configured → no button');
    assert.strictEqual(loginUrlFor('Staff', 'javascript:alert(1)'), null, 'never a script link');
    assert.strictEqual(loginUrlFor('Staff', 'not a url'), null);
    assert.ok(!registrationEmail({ ...base, loginUrl: null }).html.includes('Sign in to SCOMS'));
    const withButton = registrationEmail({ ...base, loginUrl: 'https://x.in/student/login' }).html;
    assert.ok(withButton.includes('href="https://x.in/student/login"') && withButton.includes('Sign in to SCOMS'));
    assert.deepStrictEqual(Object.keys(LOGIN_PATH).sort(), ['Institute Admin', 'Staff', 'Student & Parent', 'Super Admin']);
  });

  await test('names and values are escaped — nothing from the database can become markup', () => {
    const m = registrationEmail({ ...base, name: '<script>alert(1)</script>', institutionName: 'A & B "School"', loginId: '<b>x</b>', loginUrl: null });
    assert.ok(!m.html.includes('<script>alert'), 'no live script');
    assert.ok(m.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(m.html.includes('A &amp; B &quot;School&quot;'));
    assert.ok(m.html.includes('&lt;b&gt;x&lt;/b&gt;'));
  });

  await test('built for email clients: inline styles, no <style>/<script>/<img>, a 600px card', () => {
    const { html } = registrationEmail({ ...base, loginUrl: 'https://x.in/student/login' });
    assert.ok(!/<style[\s>]/i.test(html) && !/<script[\s>]/i.test(html), 'no style or script blocks (Gmail strips them)');
    assert.ok(!/<img[\s>]/i.test(html), 'no images that need hosting or get blocked');
    assert.ok(!/\sclass=/i.test(html), 'no classes — only inline styles');
    assert.ok(/width="600"/.test(html) && /max-width:600px/.test(html));
    assert.ok(/role="presentation"/.test(html), 'layout tables are marked presentational for screen readers');
  });

  await test('registering an account sends this HTML and text (not the old plain text only)', async () => {
    const notifications = require('../shared/utils/notifications');
    let sent;
    const saved = { email: notifications.sendEmailNotification, sms: notifications.sendSMSNotification };
    notifications.sendEmailNotification = async (args) => { sent = args; return true; };
    notifications.sendSMSNotification = async () => true;
    try {
      const { sendLoginDetails } = require('../shared/auth/tempPassword');
      const r = await sendLoginDetails({ email: 'asha@gmail.com', name: 'Asha', institutionName: 'DPS', loginId: 'ADM/1', password: 'Kt7vR4mq2X', role: 'STAFF', lang: 'EN' });
      assert.strictEqual(r.email, true);
      assert.strictEqual(sent.subject, 'DPS — your SCOMS account is ready');
      assert.ok(sent.html.includes('Kt7vR4mq2X') && sent.html.includes('Staff'));
      assert.ok(sent.text.includes('Temporary password: Kt7vR4mq2X'));
      assert.strictEqual(sent.purpose, 'LOGIN_DETAILS');
    } finally {
      notifications.sendEmailNotification = saved.email;
      notifications.sendSMSNotification = saved.sms;
    }
  });

  await test('From address: SMTP_FROM wins; Resend\'s login "resend" alone gives no valid From; an email login still works', () => {
    const { senderAddress } = require('../shared/utils/notifications');
    const before = process.env.SMTP_FROM;
    try {
      process.env.SMTP_FROM = 'SCOMS <noreply@school.in>';
      assert.strictEqual(senderAddress('resend'), 'SCOMS <noreply@school.in>');
      delete process.env.SMTP_FROM;
      assert.strictEqual(senderAddress('resend'), null, 'Resend would refuse "From: resend"');
      assert.strictEqual(senderAddress('notifications@school.in'), '"SCOMS Notifications" <notifications@school.in>');
    } finally {
      if (before === undefined) delete process.env.SMTP_FROM; else process.env.SMTP_FROM = before;
    }
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
