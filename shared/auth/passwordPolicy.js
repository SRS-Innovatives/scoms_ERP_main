/**
 * Rules for a password a person chooses (change password, "set your own password", forgot password).
 * Temporary passwords made by the system are random and do not pass through here.
 *
 *   at least 8 characters, with letters and numbers;
 *   not one of the passwords attackers try first (the list below, also with !/@/# or 123 added);
 *   not the person's own email name or mobile number.
 */
const { ValidationError } = require('../errors/customErrors');

// The most-tried passwords (public breach lists) plus the obvious school / Indian ones
const COMMON = new Set([
  'password', 'password1', 'password12', 'password123', 'passw0rd', 'p@ssw0rd', 'p@ssword', '12345678', '123456789', '1234567890',
  '11111111', '00000000', '12341234', '87654321', 'qwerty123', 'qwertyuiop', '1q2w3e4r', '1qaz2wsx', 'abc12345', 'abcd1234',
  'iloveyou', 'welcome1', 'welcome123', 'admin123', 'admin1234', 'administrator', 'letmein1', 'monkey123', 'dragon123', 'sunshine1',
  'princess1', 'football1', 'baseball1', 'superman1', 'trustno1', 'changeme', 'changeme1', 'default1', 'test1234', 'testing123',
  'student123', 'student1', 'teacher123', 'teacher1', 'parent123', 'school123', 'school1', 'college123', 'principal1', 'staff123',
  'india123', 'india1234', 'bharat123', 'krishna123', 'ganesh123', 'jaihind1', 'scoms123', 'scoms1234', 'qwerty12', 'asdf1234',
]);

// symbols do not make a common password safe: 'Password@123' is still 'password123'
const normalise = (p) => String(p).toLowerCase().replace(/[^a-z0-9]/g, '');

/** Throws a ValidationError saying what to change; returns nothing when the password is fine. */
const assertStrongPassword = (password, { email, mobile } = {}) => {
  const p = String(password || '');
  if (p.length < 8) throw new ValidationError('The new password must be at least 8 characters.');
  if (p.length > 128) throw new ValidationError('The new password is too long (at most 128 characters).');
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) throw new ValidationError('Use letters and numbers in the new password.');
  const n = normalise(p);
  // also with look-alike swaps undone (P@ssw0rd → password); trailing numbers are kept as numbers
  const head = p.toLowerCase().replace(/[\d\W_]+$/, '');
  const unleet = normalise(head.replace(/@/g, 'a').replace(/0/g, 'o').replace(/\$/g, 's').replace(/1/g, 'i').replace(/3/g, 'e'));
  const common = (x) => x && (COMMON.has(x) || COMMON.has(`${x}123`) || COMMON.has(`${x}1`));
  const base = n.replace(/\d+$/, '');
  if (COMMON.has(n) || common(base) || common(unleet) || /^(.)\1+$/.test(n)) {
    throw new ValidationError('That password is too common and easy to guess — please choose another one.');
  }
  const local = normalise(String(email || '').split('@')[0]);
  if (local.length >= 4 && n.includes(local)) throw new ValidationError('Do not use your email name in the password.');
  const digits = String(mobile || '').replace(/\D/g, '').slice(-10);
  if (digits.length === 10 && p.replace(/\D/g, '').includes(digits)) throw new ValidationError('Do not use your mobile number in the password.');
};

module.exports = { assertStrongPassword };
