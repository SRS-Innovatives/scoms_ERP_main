/**
 * Gives team members their own Super Admin login, with the SAME password as an existing Super Admin
 * (its password hash is copied — nobody needs to know or type the password here).
 *
 * Each person gets their own account, so the login code (OTP) goes to THEIR email instead of the owner's phone.
 *
 *   npm run admins:add -- a@x.com,b@y.com                       dry run — only shows what would happen
 *   npm run admins:add -- a@x.com,b@y.com --apply               creates them
 *   options:  --from owner@x.com      copy the password of this Super Admin (default: the oldest active one)
 *             --role PLATFORM_ADMIN   create Platform Admins instead (same full access)
 *
 * Safe to run again: an email that is already a Super / Platform Admin is skipped. An email that belongs to a
 * school account (student, staff, institute admin…) is NOT touched — that person needs a different email.
 */
require('dotenv').config();
const prisma = require('../shared/database/client');

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const ROLE = (opt('role') || 'SUPER_ADMIN').toUpperCase();
const FROM = opt('from');
const emails = [...new Set(args.filter((a, i) => !a.startsWith('--') && !['--from', '--role'].includes(args[i - 1]))
  .flatMap((a) => a.split(',')).map((e) => e.trim().toLowerCase()).filter(Boolean))];

(async () => {
  if (!['SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(ROLE)) throw new Error('--role must be SUPER_ADMIN or PLATFORM_ADMIN');
  if (!emails.length) throw new Error('Give the emails, e.g. npm run admins:add -- a@x.com,b@y.com');
  const bad = emails.filter((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  if (bad.length) throw new Error(`Not a valid email: ${bad.join(', ')}`);

  const source = await prisma.user.findFirst({
    where: { role: 'SUPER_ADMIN', status: 'ACTIVE', deletedAt: null, ...(FROM ? { email: { equals: FROM, mode: 'insensitive' } } : {}) },
    orderBy: { createdAt: 'asc' },
    select: { id: true, email: true, password: true },
  });
  if (!source) throw new Error(FROM ? `No active Super Admin with email ${FROM}` : 'No active Super Admin found to copy the password from');

  console.log(`${APPLY ? 'CREATING' : 'DRY RUN (add --apply to create)'} — role ${ROLE}, password copied from ${source.email}\n`);
  for (const email of emails) {
    const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true, role: true, status: true } });
    if (existing && ['SUPER_ADMIN', 'PLATFORM_ADMIN'].includes(existing.role)) { console.log(`  ${email.padEnd(34)} already ${existing.role} (${existing.status}) — skipped`); continue; }
    if (existing) { console.log(`  ${email.padEnd(34)} belongs to a ${existing.role} account — NOT changed (use another email)`); continue; }
    if (!APPLY) { console.log(`  ${email.padEnd(34)} would be created`); continue; }
    const user = await prisma.user.create({ data: { email, password: source.password, role: ROLE, status: 'ACTIVE' }, select: { id: true } });
    await prisma.auditLog.create({
      data: { userId: user.id, action: 'PLATFORM_ADMIN_ADDED', module: 'SECURITY', entity: 'User', entityId: user.id, newValues: { email, role: ROLE, passwordCopiedFrom: source.email, by: 'scripts/add-super-admins.js' } },
    }).catch(() => {});
    console.log(`  ${email.padEnd(34)} created`);
  }
  console.log(APPLY ? '\nDone. They sign in at the Super Admin portal with their email and the same password.' : '\nRun again with --apply to create them.');
  await prisma.$disconnect();
})().catch(async (e) => { console.error(e.message); await prisma.$disconnect(); process.exit(1); });
