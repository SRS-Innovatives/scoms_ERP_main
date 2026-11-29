/**
 * Encrypts the sensitive fields of records saved before field encryption was switched on, and re-encrypts
 * values made with an older key after a key change (shared/security/encryptExisting.js).
 *
 *   npm run security:encrypt-existing              dry run — only counts what would change
 *   npm run security:encrypt-existing -- --apply   does it (safe to run again: done records are skipped)
 *
 * Needs FIELD_ENCRYPTION_KEY (and DATABASE_URL) in the environment. TAKE A DATABASE BACKUP FIRST, and keep
 * two safe copies of the key: without it the encrypted fields can never be read again.
 */
require('dotenv').config();
const prisma = require('../shared/database/client');
const fe = require('../shared/security/fieldEncryption');
const { encryptExisting } = require('../shared/security/encryptExisting');

const APPLY = process.argv.includes('--apply');

(async () => {
  if (!fe.isEnabled()) {
    console.error('FIELD_ENCRYPTION_KEY is not set — nothing can be encrypted. Make one with: npm run security:new-key');
    process.exit(1);
  }
  console.log(`${APPLY ? 'ENCRYPTING' : 'DRY RUN (add -- --apply to encrypt)'} — key id ${fe.keys().current.id}\n`);
  const result = await encryptExisting(prisma, { apply: APPLY, log: (line) => process.stdout.write(`  … ${line}          \r`) });
  let total = 0;
  for (const [model, r] of Object.entries(result)) {
    total += r.pending;
    const what = !r.pending ? 'all encrypted' : APPLY ? `${r.encrypted} encrypted${r.skipped ? `, ${r.skipped} could not be read with the configured keys (left as they are)` : ''}` : `${r.pending} to encrypt`;
    console.log(`  ${model.padEnd(18)} ${what}`);
  }
  console.log(APPLY ? '\nFinished.' : `\n${total} record(s) would be encrypted. Run again with -- --apply to do it.`);
  await prisma.$disconnect();
})().catch(async (e) => { console.error(e.message); await prisma.$disconnect(); process.exit(1); });
