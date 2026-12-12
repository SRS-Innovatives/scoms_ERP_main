/**
 * Who is signing in? — one lookup for login, "forgot password" and the mobile apps.
 *
 *   1. a 6-digit SCOMS ID → that account (unique across every school)
 *   2. otherwise email or mobile (unique), or the school's own admission number / employee code
 *
 * The login ID is always lowercase: the sign-in box turns what is typed into lowercase, and so does this lookup.
 * Emails are stored in lowercase (shared/database/client.js); older ones may not be, so email also matches ignoring
 * case. A school's admission number or
 * employee code can hold capitals ("ADM/2025/00001"), so those match ignoring case: "adm/2025/00001" finds it.
 * The PASSWORD is never touched here — it stays case-sensitive.
 *
 * A school's admission number or employee code is unique only inside that school, so two schools can both have
 * "1001". When more than one account matches, nobody is signed in — the person is asked for their SCOMS ID
 * (→ { ambiguous: true }), instead of the first account found being used.
 */
const { isScomsId } = require('../identity/scomsId');

/** The login ID as the sign-in box sends it: trimmed and lowercase. */
const normalizeLoginId = (identifier) => String(identifier ?? '').trim().toLowerCase();

/** → { user } | { user: null } | { user: null, ambiguous: true } */
const findLoginUser = async (db, identifier, { include, select } = {}) => {
  const id = normalizeLoginId(identifier);
  if (!id) return { user: null };
  const shape = include ? { include } : select ? { select } : {};
  if (isScomsId(id)) {
    const byScomsId = await db.user.findUnique({ where: { scomsId: id }, ...shape });
    if (byScomsId) return { user: byScomsId };
  }
  const matches = await db.user.findMany({
    where: {
      OR: [
        // ignoring case too, so an account saved with capitals before emails were stored in lowercase still signs in
        { email: { equals: id, mode: 'insensitive' } },
        { mobile: id },
        { admissionNumber: { equals: id, mode: 'insensitive' } },
        { employeeCode: { equals: id, mode: 'insensitive' } },
      ],
    },
    take: 2,
    ...shape,
  });
  if (matches.length > 1) return { user: null, ambiguous: true };
  return { user: matches[0] || null };
};

const AMBIGUOUS_MESSAGE = 'More than one account uses this number. Please sign in with your 6-digit SCOMS ID (ask your school office if you do not know it).';

module.exports = { findLoginUser, normalizeLoginId, AMBIGUOUS_MESSAGE };
