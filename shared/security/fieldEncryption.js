/**
 * Field-level encryption for sensitive personal data (AES-256-GCM).
 *
 * The listed fields are encrypted when saved and decrypted when read, for every query, automatically
 * (shared/database/client.js registers `middleware` below) — including records created or updated inside
 * another record (nested writes) and records read through `include` / `select`. A copy of the database or a
 * backup no longer shows Aadhaar numbers, bank accounts, health records or uploaded documents.
 *
 * Key:   FIELD_ENCRYPTION_KEY — 32 random bytes, base64 (`npm run security:new-key` makes one). Kept only in
 *        the server's secret settings + two offline backups: without it the encrypted fields cannot be read.
 * Rotation: put the old key in FIELD_ENCRYPTION_KEY_PREVIOUS (comma-separated for several) and a new one in
 *        FIELD_ENCRYPTION_KEY; old values keep reading, new saves use the new key
 *        (scripts/encrypt-existing-data.js re-encrypts everything with the new key).
 * Stored as `enc:v1:<key id>:<base64(iv | tag | ciphertext)>`; anything without that prefix is old plain
 *        text and is read as it is (so turning encryption on never breaks existing records).
 *
 * Fail-safe rules:
 *   - no key configured → values are saved as plain text, as before (and a warning is logged at start-up);
 *   - a value that cannot be decrypted (wrong / missing key, tampered) is returned unchanged — never as
 *     empty — so saving a form back can never wipe the real value; it is logged once per key id.
 *   - the database cannot filter / sort / group by an encrypted field (no code does — keep it that way).
 */
const crypto = require('crypto');

const PREFIX = 'enc:v1:';

/** model → fields encrypted at rest */
const ENCRYPTED_FIELDS = {
  Student: ['aadhaarNumber', 'religion', 'category', 'subCaste', 'medicalConditions', 'allergies', 'bankAccountNumber', 'bankIfscCode'],
  Parent: ['annualIncome'],
  Staff: ['bankAccountNumber', 'panNumber'],
  HealthRecord: ['symptoms', 'diagnosis', 'actionTaken'],
  DisciplineRecord: ['description', 'actionTaken'],
  Appointment: ['purpose'],
  StudentRiskNote: ['note'],
  FeeRefund: ['bankAccount'],
  StudentDocument: ['fileData'],
  StaffDocument: ['fileData'],
  InstitutionPaymentGateway: ['secret'], // each institution's payment gateway key / salt (shared/payments)
  PlatformSmsSettings: ['credentials'], // the SMS gateway's keys (Super Admin → SMS Gateway, shared/sms/smsGateway.js)
  PlatformVideoSettings: ['appSecret'], // the own Jitsi server's token secret (shared/meetings/videoProvider.js)
};

// ------------------------------------------------------------------ keys
let cache = { raw: null, current: null, byId: new Map() };
const keyId = (key) => crypto.createHash('sha256').update(key).digest('hex').slice(0, 8);
const parseKey = (b64) => {
  const k = Buffer.from(String(b64).trim(), 'base64');
  if (k.length !== 32) throw new Error('FIELD_ENCRYPTION_KEY must be 32 bytes, base64-encoded (npm run security:new-key)');
  return k;
};
/** Read lazily (tests and key changes need no restart of this module). */
const keys = () => {
  const raw = `${process.env.FIELD_ENCRYPTION_KEY || ''}|${process.env.FIELD_ENCRYPTION_KEY_PREVIOUS || ''}`;
  if (cache.raw === raw) return cache;
  const byId = new Map();
  let current = null;
  if (process.env.FIELD_ENCRYPTION_KEY) {
    const k = parseKey(process.env.FIELD_ENCRYPTION_KEY);
    current = { id: keyId(k), key: k };
    byId.set(current.id, k);
  }
  String(process.env.FIELD_ENCRYPTION_KEY_PREVIOUS || '').split(',').map((s) => s.trim()).filter(Boolean).forEach((b64) => {
    const k = parseKey(b64);
    byId.set(keyId(k), k);
  });
  cache = { raw, current, byId };
  return cache;
};
const isEnabled = () => Boolean(keys().current);
const isEncrypted = (v) => typeof v === 'string' && v.startsWith(PREFIX);

// ------------------------------------------------------------------ values
const encryptValue = (plain) => {
  if (typeof plain !== 'string' || plain === '' || isEncrypted(plain)) return plain; // null / empty / already encrypted
  const { current } = keys();
  if (!current) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', current.key, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `${PREFIX}${current.id}:${Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64')}`;
};

const warned = new Set();
const decryptValue = (value) => {
  if (!isEncrypted(value)) return value;
  const rest = value.slice(PREFIX.length);
  const sep = rest.indexOf(':');
  const id = rest.slice(0, sep);
  const key = keys().byId.get(id);
  if (!key) {
    if (!warned.has(id)) { warned.add(id); require('../utils/logger').error(`Field encryption: no key for key id ${id} — encrypted values are left unreadable (set FIELD_ENCRYPTION_KEY / _PREVIOUS)`); }
    return value;
  }
  try {
    const buf = Buffer.from(rest.slice(sep + 1), 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    if (!warned.has(`bad:${id}`)) { warned.add(`bad:${id}`); require('../utils/logger').error(`Field encryption: a value with key id ${id} failed its integrity check (tampered or corrupted) — left as it is`); }
    return value;
  }
};

// ------------------------------------------------------------------ walking Prisma args / results
let RELATIONS = null; // model → { relationField: targetModel }
const relations = () => {
  if (RELATIONS) return RELATIONS;
  const { Prisma } = require('@prisma/client');
  RELATIONS = Object.fromEntries(Prisma.dmmf.datamodel.models.map((m) => [m.name, Object.fromEntries(m.fields.filter((f) => f.kind === 'object').map((f) => [f.name, f.type]))]));
  return RELATIONS;
};
const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []);

/** Encrypts the sensitive fields of one `data` object (and of the records written inside it). */
const encryptData = (model, data) => {
  if (!data || typeof data !== 'object') return;
  if (Array.isArray(data)) { data.forEach((d) => encryptData(model, d)); return; }
  const fields = ENCRYPTED_FIELDS[model];
  if (fields) {
    for (const f of fields) {
      if (!(f in data)) continue;
      const v = data[f];
      if (v && typeof v === 'object' && 'set' in v) v.set = encryptValue(v.set);
      else data[f] = encryptValue(v);
    }
  }
  const rel = relations()[model] || {};
  for (const [field, target] of Object.entries(rel)) {
    const op = data[field];
    if (!op || typeof op !== 'object') continue;
    asList(op.create).forEach((d) => encryptData(target, d));
    if (op.createMany) encryptData(target, op.createMany.data);
    asList(op.connectOrCreate).forEach((c) => encryptData(target, c?.create));
    asList(op.upsert).forEach((u) => { encryptData(target, u?.create); encryptData(target, u?.update); });
    asList(op.update).forEach((u) => encryptData(target, u && 'data' in u && 'where' in u ? u.data : u));
    asList(op.updateMany).forEach((u) => encryptData(target, u?.data));
  }
};

/** Decrypts every encrypted string in a query result, wherever it is (includes, selects, lists). */
const decryptResult = (v, depth = 0) => {
  if (depth > 12 || v === null || v === undefined) return v;
  if (typeof v === 'string') return isEncrypted(v) ? decryptValue(v) : v;
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i += 1) v[i] = decryptResult(v[i], depth + 1); return v; }
  if (typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    for (const k of Object.keys(v)) v[k] = decryptResult(v[k], depth + 1);
  }
  return v;
};

const WRITES = new Set(['create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'upsert']);

/** Prisma middleware: encrypt on the way in, decrypt on the way out. */
const middleware = async (params, next) => {
  if (params.model && WRITES.has(params.action) && params.args && isEnabled()) {
    if (params.action === 'upsert') { encryptData(params.model, params.args.create); encryptData(params.model, params.args.update); }
    else encryptData(params.model, params.args.data);
  }
  const result = await next(params);
  // only stored values can be encrypted — nothing to do when no key was ever configured
  return keys().byId.size ? decryptResult(result) : result;
};

/** A new random key (base64) — for `npm run security:new-key`. */
const newKey = () => crypto.randomBytes(32).toString('base64');

module.exports = { ENCRYPTED_FIELDS, PREFIX, middleware, encryptValue, decryptValue, isEncrypted, isEnabled, keys, newKey, _internals: { encryptData, decryptResult } };
