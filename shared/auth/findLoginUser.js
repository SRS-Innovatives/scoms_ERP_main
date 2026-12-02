/**
 * Who is signing in? — one lookup for login, "forgot password" and the mobile apps.
 *
 *   1. a 6-digit SCOMS ID → that account (unique across every school)
 *   2. otherwise email or mobile (unique), or the school's own admission number / employee code
 *
 * A school's admission number or employee code is unique only inside that school, so two schools can both have
 * "1001". When more than one account matches, nobody is signed in — the person is asked for their SCOMS ID
 * (→ { ambiguous: true }), instead of the first account found being used.
 */
const { isScomsId } = require('../identity/scomsId');

/** → { user } | { user: null } | { user: null, ambiguous: true } */
const findLoginUser = async (db, identifier, { include, select } = {}) => {
  const id = String(identifier ?? '').trim();
  if (!id) return { user: null };
  const shape = include ? { include } : select ? { select } : {};
  if (isScomsId(id)) {
    const byScomsId = await db.user.findUnique({ where: { scomsId: id }, ...shape });
    if (byScomsId) return { user: byScomsId };
  }
  const matches = await db.user.findMany({
    where: { OR: [{ email: id }, { mobile: id }, { admissionNumber: id }, { employeeCode: id }] },
    take: 2,
    ...shape,
  });
  if (matches.length > 1) return { user: null, ambiguous: true };
  return { user: matches[0] || null };
};

const AMBIGUOUS_MESSAGE = 'More than one account uses this number. Please sign in with your 6-digit SCOMS ID (ask your school office if you do not know it).';

module.exports = { findLoginUser, AMBIGUOUS_MESSAGE };
