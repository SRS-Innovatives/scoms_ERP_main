/**
 * SCOMS ID — a 6-digit number (100000–999999), unique across every school, for each student and staff member
 * (teachers, office staff, institute admins). Parents keep signing in with their mobile; platform admins have none.
 *
 *   - Given automatically when the account is created (the database client's rule below — so no code path can
 *     forget it), and to existing accounts by ensureScomsIds() at server start-up and hourly.
 *   - Random, not in order: it does not reveal how many students a school has and cannot be guessed by counting.
 *   - Never changes: promotion, a new academic year or a new class do not touch the account.
 *   - For SCOMS sign-in and screens only. The school's own admission / register / employee numbers stay as they
 *     are (official documents use those), and printed ID cards do not show the SCOMS ID.
 *
 * Uniqueness: a number is checked to be free before it is used, and the database's unique index makes a duplicate
 * impossible even if two accounts are created at the very same moment (that one save fails instead).
 */
const { randomInt } = require('crypto');

const MIN = 100000;
const MAX = 999999;
const CAPACITY = MAX - MIN + 1; // 900,000
const WARN_AT = 0.8;
const NO_SCOMS_ID = new Set(['PARENT', 'SUPER_ADMIN', 'PLATFORM_ADMIN']);

const isScomsId = (value) => /^[1-9]\d{5}$/.test(String(value ?? '').trim());
const needsScomsId = (role) => !NO_SCOMS_ID.has(role || 'STUDENT'); // the User.role default is STUDENT
const randomScomsId = () => String(randomInt(MIN, MAX + 1));

/** `count` different numbers that no account has yet. */
const freeScomsIds = async (db, count) => {
  const picked = new Set();
  for (let round = 0; picked.size < count; round += 1) {
    if (round > 50) throw new Error('Could not find free SCOMS IDs — the 6-digit range is nearly full');
    const candidates = [];
    while (candidates.length < (count - picked.size) * 2 + 5) {
      const c = randomScomsId();
      if (!picked.has(c) && !candidates.includes(c)) candidates.push(c);
    }
    const taken = new Set((await db.user.findMany({ where: { scomsId: { in: candidates } }, select: { scomsId: true } })).map((u) => u.scomsId));
    for (const c of candidates) {
      if (picked.size >= count) break;
      if (!taken.has(c)) picked.add(c);
    }
  }
  return [...picked];
};

/**
 * Database-client rule: a new student / staff account gets its SCOMS ID as it is saved (create, createMany and the
 * create half of upsert). An ID already given is kept.
 */
const middleware = (getDb) => async (params, next) => {
  if (params.model === 'User' && params.args) {
    const { action, args } = params;
    const rows = action === 'create' ? [args.data]
      : action === 'createMany' ? [].concat(args.data || [])
        : action === 'upsert' ? [args.create]
          : [];
    const missing = rows.filter((d) => d && typeof d === 'object' && !d.scomsId && needsScomsId(d.role));
    if (missing.length) {
      const ids = await freeScomsIds(getDb(), missing.length);
      missing.forEach((d, i) => { d.scomsId = ids[i]; });
    }
  }
  return next(params);
};

/** Gives every student / staff account without a SCOMS ID one. → how many were given. */
const ensureScomsIds = async (db, { batch = 500 } = {}) => {
  let given = 0;
  for (;;) {
    const users = await db.user.findMany({
      where: { scomsId: null, role: { notIn: [...NO_SCOMS_ID] } },
      select: { id: true },
      take: batch,
    });
    if (!users.length) break;
    const ids = await freeScomsIds(db, users.length);
    for (let i = 0; i < users.length; i += 1) {
      // only if still empty — never replaces an ID given meanwhile
      const r = await db.user.updateMany({ where: { id: users[i].id, scomsId: null }, data: { scomsId: ids[i] } });
      given += r.count;
    }
    if (users.length < batch) break;
  }
  return given;
};

/** How full the 6-digit range is. */
const usage = async (db) => {
  const used = await db.user.count({ where: { scomsId: { not: null } } });
  return { used, capacity: CAPACITY, percent: Math.round((used / CAPACITY) * 1000) / 10, nearlyFull: used >= CAPACITY * WARN_AT };
};

/** Start-up / hourly: fill in missing IDs and warn when the range is 80 % used. Never throws. */
const ensureOnStartup = async (db, logger) => {
  try {
    const given = await ensureScomsIds(db);
    if (given) logger.info(`🆔 Gave ${given} existing student / staff account(s) their SCOMS ID`);
    const u = await usage(db);
    if (u.nearlyFull) logger.warn(`🆔 SCOMS IDs are ${u.percent}% used (${u.used} of ${u.capacity}) — plan the move to 7 digits`);
  } catch (err) {
    logger.error(`SCOMS ID check failed: ${err.message}`);
  }
};

const startScomsIdJob = () => {
  const STATE = '__scomsIdJob';
  if (global[STATE]) return;
  global[STATE] = true;
  const db = require('../database/client');
  const logger = require('../utils/logger');
  void ensureOnStartup(db, logger);
  setInterval(() => { void ensureOnStartup(db, logger); }, 60 * 60 * 1000).unref?.();
};

module.exports = { isScomsId, needsScomsId, randomScomsId, freeScomsIds, middleware, ensureScomsIds, usage, startScomsIdJob, CAPACITY, NO_SCOMS_ID };
