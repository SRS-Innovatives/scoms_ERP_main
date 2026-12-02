/**
 * The "your SCOMS account is ready" email — sent when an account is registered (student, parent, staff,
 * institute admin) and, with reason 'reset', when an admin issues a new password.
 *
 * Built for email clients, not browsers: tables for layout, inline styles only, a 600px card, no external
 * images (the logo is drawn with a table cell, so nothing has to be hosted and nothing is blocked), a hidden
 * preview line, and a plain-text version for clients that do not show HTML. Every value from the database is
 * HTML-escaped — a name like `<b>` or `&` must never change the email.
 *
 * Works with any SMTP provider (Resend, Gmail, SES…) through shared/utils/notifications.js.
 */

const BRAND = '#4F46E5'; // the logo indigo (shared/styles/theme.css brand-600)
const BRAND_DARK = '#3730A3';
const INK = '#0F172A';
const MUTED = '#475569';
const FAINT = '#94A3B8';
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace";

/** Where each portal's login page is (on the web app, WEB_APP_URL). */
const LOGIN_PATH = {
  'Super Admin': '/super-admin/login',
  'Institute Admin': '/admin/login',
  Staff: '/staff/login',
  'Student & Parent': '/student/login',
};

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** The login page for a portal, or null when the web address is not configured / not a real https(s) URL. */
const loginUrlFor = (portal, base = process.env.WEB_APP_URL) => {
  const root = String(base || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(root)) return null;
  return `${root}${LOGIN_PATH[portal] || '/'}`;
};

/**
 * @param {object} p
 * @param {string} p.name            the person's name (or empty)
 * @param {string} p.institutionName the school / college (or empty → "SCOMS")
 * @param {string} p.portal          'Super Admin' | 'Institute Admin' | 'Staff' | 'Student & Parent'
 * @param {string} p.loginId         what they type to sign in
 * @param {string} p.password        the temporary password
 * @param {'new'|'reset'} [p.reason]
 * @param {string|null} [p.loginUrl] defaults to WEB_APP_URL + the portal's login path
 * @returns {{ subject: string, html: string, text: string }}
 */
const registrationEmail = ({ name, institutionName, portal, loginId, password, reason = 'new', loginUrl = loginUrlFor(portal) }) => {
  const isReset = reason === 'reset';
  const who = institutionName || 'SCOMS';
  const greetingName = name || 'there';
  const e = {
    who: escapeHtml(who),
    name: escapeHtml(greetingName),
    portal: escapeHtml(portal),
    loginId: escapeHtml(loginId),
    password: escapeHtml(password),
    url: loginUrl ? escapeHtml(loginUrl) : null,
  };

  const subject = `${who} — ${isReset ? 'your new SCOMS password' : 'your SCOMS account is ready'}`;
  const heading = isReset ? 'Your password has been reset' : `Welcome to ${e.who}`;
  const intro = isReset
    ? `A new temporary password has been issued for your SCOMS <b>${e.portal}</b> account. Your old password no longer works, and you have been signed out on every device.`
    : `Your SCOMS <b>${e.portal}</b> account has been created. Use the details below to sign in for the first time.`;
  const preview = isReset ? 'Your new SCOMS sign-in details are inside.' : 'Your SCOMS account is ready — your sign-in details are inside.';

  const row = (label, value, mono) => `
                <tr>
                  <td style="padding:10px 0;border-bottom:1px solid #E0E7FF;font-family:${FONT};font-size:13px;color:${MUTED};width:42%;">${label}</td>
                  <td style="padding:10px 0;border-bottom:1px solid #E0E7FF;font-family:${mono ? MONO : FONT};font-size:${mono ? '16px' : '14px'};font-weight:700;color:${INK};letter-spacing:${mono ? '1px' : '0'};word-break:break-all;">${value}</td>
                </tr>`;

  const button = e.url
    ? `
          <tr>
            <td align="center" style="padding:8px 32px 4px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" bgcolor="${BRAND}" style="border-radius:10px;">
                    <a href="${e.url}" target="_blank" style="display:inline-block;padding:14px 32px;font-family:${FONT};font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:10px;">Sign in to SCOMS</a>
                  </td>
                </tr>
              </table>
              <p style="margin:10px 0 0;font-family:${FONT};font-size:12px;color:${FAINT};">Or open: <a href="${e.url}" style="color:${BRAND_DARK};word-break:break-all;">${e.url}</a></p>
            </td>
          </tr>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F1F5F9;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${preview}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F1F5F9;">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;">

          <!-- header -->
          <tr>
            <td bgcolor="${BRAND}" style="background-color:${BRAND};padding:24px 32px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="40" height="40" align="center" valign="middle" bgcolor="#FFFFFF" style="width:40px;height:40px;border-radius:10px;background-color:#FFFFFF;font-family:${FONT};font-size:22px;font-weight:800;color:${BRAND};line-height:40px;">S</td>
                  <td style="padding-left:12px;">
                    <div style="font-family:${FONT};font-size:20px;font-weight:800;letter-spacing:2px;color:#FFFFFF;line-height:1.1;">SCOMS</div>
                    <div style="font-family:${FONT};font-size:11px;color:#C7D2FE;letter-spacing:0.5px;">Smart Campus Organization Management System</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- greeting -->
          <tr>
            <td style="padding:32px 32px 8px;">
              <h1 style="margin:0 0 12px;font-family:${FONT};font-size:22px;line-height:1.3;font-weight:800;color:${INK};">${heading}</h1>
              <p style="margin:0 0 8px;font-family:${FONT};font-size:15px;line-height:1.6;color:${INK};">Dear ${e.name},</p>
              <p style="margin:0;font-family:${FONT};font-size:15px;line-height:1.6;color:${MUTED};">${intro}</p>
            </td>
          </tr>

          <!-- sign-in details -->
          <tr>
            <td style="padding:20px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#EEF2FF;border:1px solid #C7D2FE;border-radius:12px;">
                <tr>
                  <td style="padding:6px 20px 10px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${row('Institution', e.who)}${row('Portal', e.portal)}${row('Login ID', e.loginId, true)}${row('Temporary password', e.password, true)}
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
${button}
          <!-- what happens next -->
          <tr>
            <td style="padding:24px 32px 8px;">
              <p style="margin:0 0 8px;font-family:${FONT};font-size:14px;font-weight:700;color:${INK};">What happens next</p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr><td valign="top" style="padding:3px 10px 3px 0;font-family:${FONT};font-size:14px;font-weight:800;color:${BRAND};">1</td><td style="padding:3px 0;font-family:${FONT};font-size:14px;line-height:1.5;color:${MUTED};">Sign in with the login ID and temporary password above.</td></tr>
                <tr><td valign="top" style="padding:3px 10px 3px 0;font-family:${FONT};font-size:14px;font-weight:800;color:${BRAND};">2</td><td style="padding:3px 0;font-family:${FONT};font-size:14px;line-height:1.5;color:${MUTED};">You will be asked to choose your own password straight away.</td></tr>
                <tr><td valign="top" style="padding:3px 10px 3px 0;font-family:${FONT};font-size:14px;font-weight:800;color:${BRAND};">3</td><td style="padding:3px 0;font-family:${FONT};font-size:14px;line-height:1.5;color:${MUTED};">After that, the temporary password stops working.</td></tr>
              </table>
            </td>
          </tr>

          <!-- security -->
          <tr>
            <td style="padding:16px 32px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFFBEB;border:1px solid #FDE68A;border-radius:10px;">
                <tr>
                  <td style="padding:12px 16px;font-family:${FONT};font-size:13px;line-height:1.5;color:#92400E;">
                    <b>Keep this password private.</b> Do not forward this email or share the password with anyone. If you did not expect this email, contact ${e.who} straight away.
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- footer -->
          <tr>
            <td style="padding:20px 32px;border-top:1px solid #E2E8F0;background-color:#F8FAFC;">
              <p style="margin:0;font-family:${FONT};font-size:12px;line-height:1.6;color:${FAINT};">
                Sent by ${e.who} through SCOMS — Smart Campus Organization Management System.<br>
                This is an automatic message about your account; replies are not read.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `Dear ${greetingName},`,
    '',
    isReset
      ? `A new temporary password has been issued for your SCOMS ${portal} account. Your old password no longer works.`
      : `Your SCOMS ${portal} account at ${who} has been created.`,
    '',
    `Institution:        ${who}`,
    `Portal:             ${portal}`,
    `Login ID:           ${loginId}`,
    `Temporary password: ${password}`,
    ...(loginUrl ? ['', `Sign in: ${loginUrl}`] : []),
    '',
    'You will be asked to choose your own password when you sign in; the temporary password then stops working.',
    'Keep this password private and do not forward this email.',
    '',
    `— ${who}, via SCOMS`,
  ].join('\n');

  return { subject, html, text };
};

module.exports = { registrationEmail, loginUrlFor, escapeHtml, LOGIN_PATH };
