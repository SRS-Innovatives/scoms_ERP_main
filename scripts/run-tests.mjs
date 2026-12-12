/**
 * `npm test` — runs every test file (the list is `npm run test:all` in package.json) with real messages switched OFF.
 *
 * The tests read the real .env. Before this, they sent SMS through Fast2SMS for real, to made-up phone numbers (refused
 * only because the account had no credit yet). Now:
 *   - SCOMS_NO_OUTBOUND=1 makes every SMS, email, WhatsApp, push and AI call a simulated one (shared/utils/outbound.js),
 *     whatever gateway is set — in .env or saved by a Super Admin in the database;
 *   - the message keys are also blanked, as a second guard (.env never overrides a value already set).
 * The database the tests use is unchanged (DATABASE_URL from .env).
 */
import { spawnSync } from 'node:child_process';

const SAFE_ENV = {
  SCOMS_NO_OUTBOUND: '1',
  SMS_API_KEY: '',
  SMTP_HOST: '',
  SMTP_USER: '',
  SMTP_PASSWORD: '',
  WHATSAPP_ACCESS_TOKEN: '',
  WHATSAPP_PHONE_NUMBER_ID: '',
  FIREBASE_SERVICE_ACCOUNT_JSON: '',
  OPENAI_API_KEY: '',
  ALERT_WEBHOOK_URL: '',
  ALERT_EMAIL_TO: '',
};

const result = spawnSync('npm', ['run', 'test:all'], { stdio: 'inherit', shell: true, env: { ...process.env, ...SAFE_ENV } });
process.exit(result.status ?? 1);
