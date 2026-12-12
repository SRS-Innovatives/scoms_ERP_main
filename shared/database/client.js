/**
 * Prisma Client Singleton Connection Manager
 */

const { PrismaClient } = require('@prisma/client');
const logger = require('../utils/logger');

let prisma;

/**
 * Interactive transactions ($transaction(async (tx) => ...)) default to a 5s limit. In
 * production every query is a network round trip to Supabase (~0.5-2s from Render), so a
 * multi-step create (institution onboarding, student admission) ran past 5s and failed
 * with P2028 "Transaction already closed". Raised for every transaction; a call that
 * passes its own { timeout } still wins. Tunable without a deploy via env.
 */
const transactionOptions = {
  maxWait: Number(process.env.PRISMA_TX_MAX_WAIT_MS || 10000), // waiting for a pooled connection
  timeout: Number(process.env.PRISMA_TX_TIMEOUT_MS || 30000), // the transaction itself
};

if (process.env.NODE_ENV === 'production') {
  prisma = new PrismaClient({ transactionOptions });
} else {
  if (!global.__prisma) {
    global.__prisma = new PrismaClient({
      transactionOptions,
      // Query logging floods stdout (every findMany + Prisma's SELECT 1 ping). Opt in with PRISMA_QUERY_LOG=1.
      log: process.env.PRISMA_QUERY_LOG === '1'
        ? ['query', 'info', 'warn', 'error']
        : ['warn', 'error'],
    });
  }
  prisma = global.__prisma;
}

/**
 * Blank → null for OPTIONAL UNIQUE text columns (User.mobile/email/userCode, Student
 * rollNumber/sectionId, FeePayment.idempotencyKey...). Forms send an empty field as '',
 * and '' is a real value to a unique index: the first record saved with no phone takes
 * '' and every later one fails with "already exists". NULLs never collide. The column
 * list is read from the schema itself, so a new optional unique field is covered too.
 */
const { Prisma } = require('@prisma/client');

const BLANKABLE_UNIQUE = Object.fromEntries(
  Prisma.dmmf.datamodel.models
    .map((m) => {
      const optionalText = (name) => {
        const f = m.fields.find((x) => x.name === name);
        return f && f.kind === 'scalar' && f.type === 'String' && !f.isRequired;
      };
      const names = new Set([
        ...m.fields.filter((f) => f.isUnique).map((f) => f.name),
        ...(m.uniqueFields || []).flat(),
      ]);
      return [m.name, [...names].filter(optionalText)];
    })
    .filter(([, fields]) => fields.length > 0)
);

const blankToNull = (data, fields) => {
  if (!data || typeof data !== 'object') return;
  for (const f of fields) if (data[f] === '') data[f] = null;
};

if (!prisma.__blankUniqueGuard) {
  prisma.$use(async (params, next) => {
    const fields = BLANKABLE_UNIQUE[params.model];
    if (fields && params.args) {
      const { action, args } = params;
      if (['create', 'update', 'updateMany'].includes(action)) {
        [].concat(args.data || []).forEach((d) => blankToNull(d, fields));
      } else if (action === 'createMany') {
        [].concat(args.data || []).forEach((d) => blankToNull(d, fields));
      } else if (action === 'upsert') {
        blankToNull(args.create, fields);
        blankToNull(args.update, fields);
      }
    }
    return next(params);
  });
  prisma.__blankUniqueGuard = true;
}

// Account emails are saved in lowercase, whichever screen saves them — the sign-in box only sends lowercase
// (shared/auth/findLoginUser.js), so "Admin@School.in" must never be stored as typed.
const lowerEmail = (data) => {
  if (data && typeof data === 'object' && typeof data.email === 'string') data.email = data.email.trim().toLowerCase();
  if (data && typeof data === 'object' && data.email && typeof data.email === 'object' && typeof data.email.set === 'string') {
    data.email.set = data.email.set.trim().toLowerCase();
  }
};
if (!prisma.__lowercaseEmail) {
  prisma.$use(async (params, next) => {
    if (params.model === 'User' && params.args) {
      const { action, args } = params;
      if (['create', 'update', 'updateMany', 'createMany'].includes(action)) [].concat(args.data || []).forEach(lowerEmail);
      else if (action === 'upsert') { lowerEmail(args.create); lowerEmail(args.update); }
    }
    return next(params);
  });
  prisma.__lowercaseEmail = true;
}

// SCOMS ID: every new student / staff account gets its 6-digit platform ID as it is saved (shared/identity/scomsId.js)
if (!prisma.__scomsId) {
  prisma.$use(require('../identity/scomsId').middleware(() => prisma));
  prisma.__scomsId = true;
}

// Sensitive personal data (Aadhaar, bank, health, documents …) is encrypted at rest — saved encrypted,
// read decrypted, for every query (shared/security/fieldEncryption.js). Registered after the blank guard.
if (!prisma.__fieldEncryption) {
  const fieldEncryption = require('../security/fieldEncryption');
  // a masked value (•••• 1234) sent back by a form is dropped, so it can never overwrite the real one
  prisma.$use(require('../security/sensitiveFields').maskedWriteGuard);
  prisma.$use(fieldEncryption.middleware);
  prisma.__fieldEncryption = true;
  try {
    if (!fieldEncryption.isEnabled() && process.env.NODE_ENV === 'production') {
      logger.warn('⚠️  FIELD_ENCRYPTION_KEY is not set — sensitive personal data (Aadhaar, bank, health, documents) is stored WITHOUT encryption.');
    }
  } catch (err) {
    logger.error(`Field encryption key is invalid: ${err.message}`);
    throw err; // a malformed key must stop the server rather than write unreadable data
  }
}

prisma.$connect()
  .then(() => {
    logger.info('PostgreSQL Prisma database client connected successfully.');
  })
  .catch((err) => {
    logger.error('Failed to connect to PostgreSQL Prisma database:', err);
  });

module.exports = prisma;
