/**
 * The platform team's own Super Admin logins — created by the server itself when it starts, so no shell is needed
 * on the host (Render's free plan has none).
 *
 * Each missing email gets a Super Admin account with the SAME password as the existing (oldest active) Super Admin:
 * its password hash is copied, nobody types the password anywhere. Because every person has their own account, the
 * login code (OTP) goes to THEIR email, not the owner's phone.
 *
 *   - TEAM_SUPER_ADMINS below, plus any in the SUPER_ADMIN_EMAILS environment variable (comma-separated)
 *   - only creates what is missing: an existing admin is never changed (their own new password stays)
 *   - an email that belongs to a school account (student, staff, institute admin…) is never touched
 *   - to take someone's access away: remove them here AND mark their account inactive in Super Admin → Users
 *     (an account that still exists is never re-created or re-activated)
 */
const TEAM_SUPER_ADMINS = [
  'v.marieswaran513@gmail.com',
  'sivasunil088@gmail.com',
  'dine8903956@gmail.com',
];

const ADMIN_ROLES = ['SUPER_ADMIN', 'PLATFORM_ADMIN'];
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const teamEmails = () => [...new Set([...TEAM_SUPER_ADMINS, ...String(process.env.SUPER_ADMIN_EMAILS || '').split(',')]
  .map((e) => e.trim().toLowerCase()).filter(isEmail))];

/**
 * → { source, results: [{ email, status: 'created' | 'would-create' | 'exists' | 'other-account', role? }] }
 * apply=false only reports what would happen.
 */
const ensurePlatformAdmins = async (prisma, { emails = teamEmails(), role = 'SUPER_ADMIN', from = null, apply = true, by = 'server start' } = {}) => {
  if (!ADMIN_ROLES.includes(role)) throw new Error('role must be SUPER_ADMIN or PLATFORM_ADMIN');
  const list = [...new Set(emails.map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
  const bad = list.filter((e) => !isEmail(e));
  if (bad.length) throw new Error(`Not a valid email: ${bad.join(', ')}`);
  if (!list.length) return { source: null, results: [] };

  const source = await prisma.user.findFirst({
    where: { role: 'SUPER_ADMIN', status: 'ACTIVE', deletedAt: null, ...(from ? { email: { equals: from, mode: 'insensitive' } } : {}) },
    orderBy: { createdAt: 'asc' },
    select: { id: true, email: true, password: true },
  });
  if (!source) throw new Error(from ? `No active Super Admin with email ${from}` : 'No active Super Admin found to copy the password from');

  const results = [];
  for (const email of list) {
    const existing = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true, role: true } });
    if (existing) { results.push({ email, status: ADMIN_ROLES.includes(existing.role) ? 'exists' : 'other-account', role: existing.role }); continue; }
    if (!apply) { results.push({ email, status: 'would-create' }); continue; }
    const user = await prisma.user.create({ data: { email, password: source.password, role, status: 'ACTIVE' }, select: { id: true } });
    await prisma.auditLog.create({
      data: { userId: user.id, action: 'PLATFORM_ADMIN_ADDED', module: 'SECURITY', entity: 'User', entityId: user.id, newValues: { email, role, passwordCopiedFrom: source.email, by } },
    }).catch(() => {});
    results.push({ email, status: 'created' });
  }
  return { source: source.email, results };
};

/** Called once when a server starts — logs what it did, never stops the server. */
const ensureTeamAdminsOnStart = (prisma, logger) => ensurePlatformAdmins(prisma)
  .then(({ source, results }) => {
    const created = results.filter((r) => r.status === 'created').map((r) => r.email);
    const blocked = results.filter((r) => r.status === 'other-account');
    if (created.length) logger.info(`🔑 Super Admin login created for ${created.join(', ')} (same password as ${source})`);
    blocked.forEach((r) => logger.warn(`Super Admin not created for ${r.email}: that email already belongs to a ${r.role} account`));
  })
  .catch((err) => logger.warn(`Could not check the team's Super Admin logins: ${err.message}`));

module.exports = { TEAM_SUPER_ADMINS, teamEmails, ensurePlatformAdmins, ensureTeamAdminsOnStart };
