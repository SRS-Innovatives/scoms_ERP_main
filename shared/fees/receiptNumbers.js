/**
 * Fee receipt numbers — `<INSTITUTION CODE>/<year>/<000123>`, one running number per institution.
 *
 * Taken INSIDE the payment's transaction from InstitutionCounter: the counter row is locked until
 * that transaction ends, so two payments at the same moment (two fee-office counters, an online
 * payment and its webhook, …) can never get the same number. Before this, every path used
 * "count of receipts + 1", which two payments at once could both get — and online receipts were
 * "ONLINE/<year>/<n>" counted per institution, so two schools' first online payments clashed (the
 * receipt number is unique across the platform) after the money was already taken.
 *
 * The counter starts from the institution's receipt count, so numbering simply continues; a number
 * that already exists (an old receipt) is skipped.
 */
const { generateReceiptNumber } = require('../utils/idGenerators');

const NAME = 'FEE_RECEIPT';

/** `n` new receipt numbers for this institution. `tx` must be a transaction client. */
const takeReceiptNumbers = async (tx, institutionId, n = 1) => {
  if (!(n > 0)) return [];
  const where = { institutionId_name: { institutionId, name: NAME } };
  const inst = await tx.institution.findUnique({ where: { id: institutionId }, select: { code: true } });
  const code = inst?.code || 'SCOMS';
  if (!(await tx.institutionCounter.findUnique({ where, select: { value: true } }))) {
    const count = await tx.feeReceipt.count({ where: { institutionId } });
    // ON CONFLICT DO NOTHING — two first payments at once both get here; one row wins
    await tx.institutionCounter.createMany({ data: [{ institutionId, name: NAME, value: count }], skipDuplicates: true });
  }
  const out = [];
  for (let guard = 0; out.length < n; guard += 1) {
    if (guard > n + 500) throw new Error('Could not find a free receipt number');
    const { value } = await tx.institutionCounter.update({ where, data: { value: { increment: 1 } }, select: { value: true } });
    const number = generateReceiptNumber(code, value);
    if (!(await tx.feeReceipt.findUnique({ where: { receiptNumber: number }, select: { id: true } }))) out.push(number);
  }
  return out;
};

const takeReceiptNumber = async (tx, institutionId) => (await takeReceiptNumbers(tx, institutionId, 1))[0];

module.exports = { takeReceiptNumbers, takeReceiptNumber };
