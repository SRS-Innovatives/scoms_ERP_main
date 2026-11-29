/**
 * Password Hashing & Verification Helper using bcryptjs
 */

const bcrypt = require('bcryptjs');

// cost 12 (was 10): each guess against a stolen hash takes ~4x longer. Older hashes still verify and are
// upgraded at the person's next successful login (needsRehash, shared/auth/unifiedAuth.js).
const COST = 12;

const hashPassword = async (plainPassword) => {
  const salt = await bcrypt.genSalt(COST);
  return bcrypt.hash(plainPassword, salt);
};

const needsRehash = (hashed) => { try { return bcrypt.getRounds(hashed) < COST; } catch { return false; } };

const comparePassword = async (plainPassword, hashedPassword) => {
  return bcrypt.compare(plainPassword, hashedPassword);
};

module.exports = {
  hashPassword,
  comparePassword,
  needsRehash,
};
