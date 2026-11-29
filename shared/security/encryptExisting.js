/**
 * Encrypts sensitive fields saved before field encryption was switched on, and re-encrypts values made with
 * an older key after a key change (shared/security/fieldEncryption.js). Used by
 * scripts/encrypt-existing-data.js; `only` limits it to given record ids (tests).
 *
 * Safe to run again: rows already encrypted with the current key are skipped. A value that cannot be
 * decrypted with the configured keys is left exactly as it is (never lost).
 */
const fe = require('./fieldEncryption');

const BATCH = 100;
const delegate = (prisma, model) => prisma[model.charAt(0).toLowerCase() + model.slice(1)];

// `{ not: null }` is only valid on optional columns — Prisma rejects it on a required one (e.g. DisciplineRecord.description)
let requiredCache = null;
const isRequired = (model, field) => {
  if (!requiredCache) {
    requiredCache = new Set();
    const { Prisma } = require('@prisma/client');
    for (const m of Prisma.dmmf.datamodel.models) for (const f of m.fields) if (f.isRequired) requiredCache.add(`${m.name}.${f.name}`);
  }
  return requiredCache.has(`${model}.${field}`);
};
const needsWorkFor = (model, f, stalePrefix) => ({
  AND: [...(isRequired(model, f) ? [] : [{ [f]: { not: null } }]), { [f]: { not: '' } }, { NOT: { [f]: { startsWith: stalePrefix } } }],
});

/**
 * → { [model]: { pending, encrypted, skipped } }
 * apply: false = count only. only: { Model: [ids] } = just those rows. log(line) for progress.
 */
const encryptExisting = async (prisma, { apply = false, only = null, log = () => {} } = {}) => {
  if (!fe.isEnabled()) throw new Error('FIELD_ENCRYPTION_KEY is not set');
  const stalePrefix = `${fe.PREFIX}${fe.keys().current.id}:`;
  const out = {};
  for (const [model, fields] of Object.entries(fe.ENCRYPTED_FIELDS)) {
    if (only && !only[model]) continue;
    const db = delegate(prisma, model);
    const needsWork = {
      ...(only ? { id: { in: only[model] } } : {}),
      OR: fields.map((f) => needsWorkFor(model, f, stalePrefix)),
    };
    const pending = await db.count({ where: needsWork });
    const r = { pending, encrypted: 0, skipped: 0 };
    out[model] = r;
    if (!apply || !pending) continue;
    const seen = new Set();
    for (;;) {
      // read through the client: values come back plain (decrypted from an older key if needed); saving encrypts
      const rows = (await db.findMany({ where: needsWork, select: { id: true, ...Object.fromEntries(fields.map((f) => [f, true])) }, take: BATCH + seen.size }))
        .filter((row) => !seen.has(row.id));
      if (!rows.length) break;
      for (const row of rows) {
        seen.add(row.id);
        const plain = {};
        for (const f of fields) {
          const v = row[f];
          if (v !== null && v !== undefined && v !== '' && !fe.isEncrypted(v)) plain[f] = String(v);
        }
        if (!Object.keys(plain).length) { r.skipped += 1; continue; } // only undecryptable values: leave them
        await db.update({ where: { id: row.id }, data: plain });
        r.encrypted += 1;
      }
      log(`${model}: ${r.encrypted}/${pending}`);
      if (seen.size >= pending) break;
    }
  }
  return out;
};

module.exports = { encryptExisting };
