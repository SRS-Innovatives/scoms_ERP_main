/**
 * Gives team members their own Super Admin login, with the SAME password as an existing Super Admin
 * (its password hash is copied — nobody needs to know or type the password here).
 *
 * The servers already do this for the team list in shared/auth/platformAdmins.js every time they start, so on
 * Render nothing needs to be run. This script is for a one-off email, or to check what would happen.
 *
 *   npm run admins:add                                           dry run for the team list
 *   npm run admins:add -- a@x.com,b@y.com --apply                creates them
 *   options:  --from owner@x.com      copy the password of this Super Admin (default: the oldest active one)
 *             --role PLATFORM_ADMIN   create Platform Admins instead (same full access)
 */
require('dotenv').config();
const prisma = require('../shared/database/client');
const { ensurePlatformAdmins, teamEmails } = require('../shared/auth/platformAdmins');

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const given = args.filter((a, i) => !a.startsWith('--') && !['--from', '--role'].includes(args[i - 1])).flatMap((a) => a.split(','));

const SAY = {
  created: 'created',
  'would-create': 'would be created',
  exists: (r) => `already ${r.role} — skipped`,
  'other-account': (r) => `belongs to a ${r.role} account — NOT changed (use another email)`,
};

(async () => {
  const role = (opt('role') || 'SUPER_ADMIN').toUpperCase();
  const { source, results } = await ensurePlatformAdmins(prisma, { emails: given.length ? given : teamEmails(), role, from: opt('from'), apply: APPLY, by: 'scripts/add-super-admins.js' });
  console.log(`${APPLY ? 'CREATING' : 'DRY RUN (add --apply to create)'} — role ${role}, password copied from ${source}\n`);
  for (const r of results) console.log(`  ${r.email.padEnd(34)} ${typeof SAY[r.status] === 'function' ? SAY[r.status](r) : SAY[r.status]}`);
  console.log(APPLY ? '\nDone. They sign in at the Super Admin portal with their email and the same password.' : '\nRun again with --apply to create them.');
  await prisma.$disconnect();
})().catch(async (e) => { console.error(e.message); await prisma.$disconnect(); process.exit(1); });
