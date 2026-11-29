/**
 * Locks one account after repeated wrong passwords — on top of the per-IP login limit (rateLimiter.js), which an
 * attacker using many IP addresses can get around.
 *
 *   8 wrong passwords in a row → locked for 15 minutes (it unlocks by itself; a lock that never expired would let
 *   anyone lock a real user out for good). A correct password resets the count; a password reset or the school's
 *   "Send new password" unlocks at once. Every lock is written to the audit log (ACCOUNT_LOCKED).
 */
const MAX_FAILED = 8;
const LOCK_MINUTES = 15;

/** Minutes left on a lock, or 0. */
const lockedMinutes = (user, now = new Date()) => (user?.lockedUntil && user.lockedUntil > now ? Math.ceil((user.lockedUntil - now) / 60000) : 0);

/** A wrong password: count it; lock at MAX_FAILED. → { locked, left } */
const recordFailure = async (db, user, req) => {
  const failed = (user.failedLogins || 0) + 1;
  if (failed >= MAX_FAILED) {
    const until = new Date(Date.now() + LOCK_MINUTES * 60000);
    await db.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: until } });
    await db.auditLog.create({
      data: { institutionId: user.institutionId || null, userId: user.id, action: 'ACCOUNT_LOCKED', module: 'SECURITY', entity: 'User', entityId: user.id, ipAddress: req?.ip || null, newValues: { reason: `${MAX_FAILED} wrong passwords in a row`, lockedUntil: until } },
    }).catch(() => {});
    return { locked: true, left: 0 };
  }
  await db.user.update({ where: { id: user.id }, data: { failedLogins: failed } });
  return { locked: false, left: MAX_FAILED - failed };
};

/** A correct password: clear the count (only writes when there is something to clear). */
const recordSuccess = async (db, user) => {
  if (user.failedLogins || user.lockedUntil) await db.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
};

/** Password reset / new temporary password: unlock now. */
const unlockData = { failedLogins: 0, lockedUntil: null };

module.exports = { MAX_FAILED, LOCK_MINUTES, lockedMinutes, recordFailure, recordSuccess, unlockData };
