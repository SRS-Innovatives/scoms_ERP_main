/**
 * Staff app, Batch D — Lab Equipment, Expense Logging.
 *   Lab: stock is real (you cannot issue more than is free), only LAB gear can be issued (it used to be any
 *        asset of the school), damaged / disposed items are not handed out, a student must be in a class you
 *        teach, a return is recorded once, duplicate tags are a clear message, and lists are bounded.
 *   Expenses: an amount must be a real positive number (letters used to slip through), the date must exist and
 *        not be in the future, unknown filters are refused instead of failing in the database, the summary is
 *        one query, and you can only delete your OWN entry while it is still pending.
 *
 * No database: Prisma calls are stubbed.
 */
const assert = require('assert');

delete process.env.MODULE_REGISTRY_ENABLED;

const prisma = require('../shared/database/client');
const lab = require('../Staff_backend/src/controllers/labController');
const expenses = require('../Staff_backend/src/controllers/expenseController');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try {
    await fn();
    results.push(`  ok   ${name}`);
  } catch (err) {
    failures += 1;
    results.push(`  FAIL ${name}\n       ${err.message}`);
  }
};
let n = 0;
const person = (extra = {}) => { n += 1; return { id: `user-d-${n}`, staffId: `staff-d-${n}`, ...extra }; }; // fresh each time (the class lookup is cached per person)
const base = { query: {}, params: {}, body: {}, institutionId: 'inst-1' };
const call = (fn, req) => new Promise((resolve, reject) => {
  fn({ ...base, ...req }, { status() { return this; }, json: (b) => resolve(b) }, reject);
});
const callErr = (fn, req) => new Promise((resolve) => {
  fn({ ...base, ...req }, { status() { return this; }, json: () => resolve(null) }, (err) => resolve(err));
});
const teaches = (...ids) => { prisma.subjectTeacherMapping.findMany = async () => ids.map((sectionId) => ({ sectionId })); };
const day = (offset) => new Date(Date.now() + 5.5 * 3600 * 1000 + offset * 86_400_000).toISOString().slice(0, 10);

(async () => {
  // ---------------------------------------------------------------- Lab
  await test('lab list: only lab equipment of this school, with units out and units free (one grouped query)', async () => {
    let asked;
    let groupBys = 0;
    prisma.asset.findMany = async (a) => { asked = a; return [{ id: 'a1', name: 'Microscope', quantity: 5 }, { id: 'a2', name: 'Beaker set', quantity: 2 }]; };
    prisma.asset.count = async () => 2;
    prisma.equipmentIssue.groupBy = async (a) => { groupBys += 1; assert.deepStrictEqual(a.where.assetId.in, ['a1', 'a2']); assert.strictEqual(a.where.returnedAt, null); return [{ assetId: 'a1', _sum: { quantity: 3 } }]; };
    const r = await call(lab.getLabAssets, { user: person(), query: { page: '1', limit: '30', q: 'micro' } });
    assert.strictEqual(asked.where.category, 'Lab Instrument');
    assert.strictEqual(asked.where.institutionId, 'inst-1');
    assert.ok(asked.where.OR.some((c) => c.name && c.name.contains === 'micro'), 'name search');
    assert.ok(asked.select && !asked.include);
    assert.strictEqual(groupBys, 1);
    assert.deepStrictEqual([r.data[0].issuedQuantity, r.data[0].availableQuantity], [3, 2]);
    assert.deepStrictEqual([r.data[1].issuedQuantity, r.data[1].availableQuantity], [0, 2]);
    assert.strictEqual(r.meta.total, 2);
  });

  await test('a new lab item is saved clean as a LAB instrument', async () => {
    let saved;
    prisma.asset.create = async (a) => { saved = a.data; return { id: 'a9', ...a.data }; };
    const r = await call(lab.createLabAsset, { user: person(), body: { assetTag: ' LAB-014 ', name: '  Microscope ', location: ' Lab 2 ', quantity: '4', condition: 'NEEDS_REPAIR', calibrationDueDate: '2027-03-31' } });
    assert.strictEqual(saved.assetTag, 'LAB-014');
    assert.strictEqual(saved.name, 'Microscope');
    assert.strictEqual(saved.category, 'Lab Instrument');
    assert.strictEqual(saved.quantity, 4);
    assert.strictEqual(saved.calibrationDueDate.toISOString().slice(0, 10), '2027-03-31');
    assert.deepStrictEqual([r.data.issuedQuantity, r.data.availableQuantity], [0, 4]);
  });

  await test('a bad lab item is refused; a duplicate tag is a clear message, not a server error', async () => {
    let wrote = false;
    prisma.asset.create = async () => { wrote = true; return {}; };
    const ok = { assetTag: 'T1', name: 'N' };
    for (const body of [
      {}, { ...ok, assetTag: '  ' }, { ...ok, name: '' }, { ...ok, assetTag: 't'.repeat(61) }, { ...ok, quantity: 0 }, { ...ok, quantity: 2.5 },
      { ...ok, quantity: 10001 }, { ...ok, quantity: 'many' }, { ...ok, condition: 'SHINY' }, { ...ok, calibrationDueDate: '2027-02-30' }, { ...ok, location: { a: 1 } },
    ]) assert.ok(await callErr(lab.createLabAsset, { user: person(), body }), `must refuse ${JSON.stringify(body).slice(0, 60)}`);
    assert.strictEqual(wrote, false);
    prisma.asset.create = async () => { const e = new Error('unique'); e.code = 'P2002'; throw e; };
    const dup = await callErr(lab.createLabAsset, { user: person(), body: ok });
    assert.ok(dup && /already in the register/i.test(dup.message));
  });

  const stock = (asset, outstanding) => {
    prisma.$transaction = async (fn) => fn(prisma);
    prisma.student.findFirst = async (a) => (a.where.sectionId.in.includes('sec-1') ? { id: 'stu-1' } : null);
    prisma.asset.findFirst = async (a) => { stock.where = a.where; return asset; };
    prisma.equipmentIssue.groupBy = async () => (outstanding ? [{ assetId: asset?.id, _sum: { quantity: outstanding } }] : []);
    stock.created = null;
    prisma.equipmentIssue.create = async (a) => { stock.created = a.data; return { id: 'iss1', ...a.data }; };
  };
  const issue = (body, user = person()) => callErr(lab.issueEquipment, { user, body: { assetId: 'a1', studentId: 'stu-1', ...body } });

  await test('issuing: within what is free it works, and it is recorded against me and the student', async () => {
    teaches('sec-1');
    stock({ id: 'a1', name: 'Microscope', quantity: 5, condition: 'GOOD' }, 3);
    const user = person();
    const err = await issue({ quantity: 2, remarks: '  For Friday  ' }, user);
    assert.strictEqual(err, null);
    assert.strictEqual(stock.created.quantity, 2);
    assert.strictEqual(stock.created.remarks, 'For Friday');
    assert.strictEqual(stock.created.staffId, user.staffId);
    assert.strictEqual(stock.where.category, 'Lab Instrument', 'only lab gear can be issued');
    assert.strictEqual(stock.where.institutionId, 'inst-1');
  });

  await test('issuing: more than is free, or when none is free, is refused and says how many are left', async () => {
    teaches('sec-1');
    stock({ id: 'a1', name: 'Microscope', quantity: 5, condition: 'GOOD' }, 3);
    const over = await issue({ quantity: 3 });
    assert.ok(over && /Only 2 of Microscope are available/.test(over.message), over && over.message);
    stock({ id: 'a1', name: 'Microscope', quantity: 5, condition: 'GOOD' }, 5);
    const none = await issue({ quantity: 1 });
    assert.ok(none && /already issued/i.test(none.message));
    assert.strictEqual(stock.created, null);
  });

  await test('issuing: damaged / disposed gear, a non-lab asset, a bad quantity, or another class\'s student is refused', async () => {
    teaches('sec-1');
    stock({ id: 'a1', name: 'Burette', quantity: 5, condition: 'DAMAGED' }, 0);
    assert.ok(await issue({ quantity: 1 }), 'damaged');
    stock({ id: 'a1', name: 'Burette', quantity: 5, condition: 'DISPOSED' }, 0);
    assert.ok(await issue({ quantity: 1 }), 'disposed');
    stock(null, 0); // not a lab asset of this school: the category-scoped lookup finds nothing
    assert.ok(await issue({ quantity: 1 }), 'not lab gear');
    stock({ id: 'a1', name: 'Microscope', quantity: 5, condition: 'GOOD' }, 0);
    for (const quantity of [0, -1, 1.5, 'lots', 10001]) assert.ok(await issue({ quantity }), `quantity ${quantity}`);
    assert.ok(await callErr(lab.issueEquipment, { user: person(), body: { assetId: 'a1' } }), 'no student');
    teaches('sec-OTHER');
    assert.ok(await issue({ quantity: 1 }), 'a student of a class I do not teach');
    assert.strictEqual(stock.created, null, 'nothing was issued in any of these');
  });

  await test('returning: recorded once; a second tap changes nothing; someone else\'s issue is not found', async () => {
    const user = person();
    let updates = 0;
    prisma.equipmentIssue.findFirst = async (a) => (a.where.staffId === user.staffId ? { id: 'iss1', returnedAt: a.select.returnedAt && stock.alreadyBack ? new Date('2026-11-01') : null } : null);
    prisma.equipmentIssue.updateMany = async (a) => { updates += 1; assert.strictEqual(a.where.returnedAt, null, 'only if still out'); return { count: 1 }; };
    stock.alreadyBack = false;
    const first = await call(lab.returnEquipment, { user, params: { issueId: 'iss1' } });
    assert.match(first.message, /marked as returned/i);
    assert.strictEqual(updates, 1);
    stock.alreadyBack = true;
    const second = await call(lab.returnEquipment, { user, params: { issueId: 'iss1' } });
    assert.match(second.message, /already returned/i);
    assert.strictEqual(updates, 1, 'the original return time is left alone');
    assert.ok(await callErr(lab.returnEquipment, { user: person(), params: { issueId: 'iss1' } }), 'another teacher\'s issue');
  });

  await test('issued log: only my students, filtered in the query, bounded; a wrong status is refused', async () => {
    teaches('sec-1', 'sec-2');
    let asked;
    prisma.equipmentIssue.findMany = async (a) => { asked = a; return []; };
    const user = person();
    await call(lab.getIssuedEquipment, { user, query: { status: 'out' } });
    assert.deepStrictEqual(asked.where.student.sectionId.in, ['sec-1', 'sec-2']);
    assert.strictEqual(asked.where.staffId, user.staffId);
    assert.strictEqual(asked.where.returnedAt, null);
    assert.ok(asked.select && !asked.include && asked.take <= 300);
    await call(lab.getIssuedEquipment, { user, query: { status: 'returned' } });
    assert.deepStrictEqual(asked.where.returnedAt, { not: null });
    await call(lab.getIssuedEquipment, { user, query: {} });
    assert.ok(!('returnedAt' in asked.where), 'no status = everything, as before');
    assert.ok(await callErr(lab.getIssuedEquipment, { user, query: { status: 'lost' } }));
    teaches();
    let queried = false;
    prisma.equipmentIssue.findMany = async () => { queried = true; return []; };
    const none = await call(lab.getIssuedEquipment, { user: person(), query: {} });
    assert.deepStrictEqual(none.data, []);
    assert.strictEqual(queried, false);
  });

  // ---------------------------------------------------------------- Expenses
  await test('expense list: unknown status or category refused; Delete is offered only on my own pending entries; no user ids leak', async () => {
    let asked;
    prisma.expense.findMany = async (a) => {
      asked = a;
      return [
        { id: 'e1', status: 'PENDING', requestedById: 'me', title: 'Mine' },
        { id: 'e2', status: 'PENDING', requestedById: 'someone-else', title: 'Theirs' },
        { id: 'e3', status: 'APPROVED', requestedById: 'me', title: 'Decided' },
      ];
    };
    const user = { id: 'me', staffId: 'staff-acc' };
    assert.ok(await callErr(expenses.getExpenses, { user, query: { status: 'MAYBE' } }));
    assert.ok(await callErr(expenses.getExpenses, { user, query: { category: 'YACHTS' } }));
    const r = await call(expenses.getExpenses, { user, query: { status: 'PENDING' } });
    assert.strictEqual(asked.where.status, 'PENDING');
    assert.ok(asked.select && !asked.include);
    assert.deepStrictEqual(r.data.map((e) => e.canDelete), [true, false, false]);
    assert.ok(r.data.every((e) => !('requestedById' in e)));
  });

  await test('expense summary: one grouped query, zero for a status with nothing', async () => {
    let queries = 0;
    prisma.expense.groupBy = async (a) => { queries += 1; assert.deepStrictEqual(a.by, ['status']); return [{ status: 'PENDING', _count: 3, _sum: { amount: 7500 } }, { status: 'PAID', _count: 1, _sum: { amount: 1200.5 } }]; };
    const r = await call(expenses.getExpenseSummary, { user: person() });
    assert.strictEqual(queries, 1);
    assert.deepStrictEqual(r.data.pending, { count: 3, amount: 7500 });
    assert.deepStrictEqual(r.data.paid, { count: 1, amount: 1200.5 });
    assert.deepStrictEqual(r.data.approved, { count: 0, amount: 0 });
    assert.deepStrictEqual(r.data.rejected, { count: 0, amount: 0 });
  });

  await test('a good expense is saved clean, to 2 decimals, dated today at the latest, logged as me', async () => {
    let saved;
    prisma.expense.create = async (a) => { saved = a.data; return { id: 'e1', ...a.data, status: 'PENDING' }; };
    const user = { id: 'me', staffId: 'staff-acc' };
    const r = await call(expenses.createExpense, { user, body: { title: '  Electricity — October  ', category: 'UTILITIES', amount: '2500.456', expenseDate: day(0), description: '  Meter 12  ' } });
    assert.strictEqual(saved.title, 'Electricity — October');
    assert.strictEqual(saved.amount, 2500.46);
    assert.strictEqual(saved.description, 'Meter 12');
    assert.strictEqual(saved.requestedById, 'me');
    assert.strictEqual(saved.institutionId, 'inst-1');
    assert.strictEqual(r.data.canDelete, true);
    await call(expenses.createExpense, { user, body: { title: 'x', amount: 10, expenseDate: day(-3) } });
    assert.strictEqual(saved.category, 'OTHER', 'category defaults');
  });

  await test('a bad expense is refused — letters, zero, negatives, huge, future or impossible dates, unknown category', async () => {
    let wrote = false;
    prisma.expense.create = async () => { wrote = true; return {}; };
    const user = { id: 'me' };
    const ok = { title: 'T', amount: 100, expenseDate: day(0) };
    for (const body of [
      {}, { ...ok, title: '  ' }, { ...ok, title: 't'.repeat(151) }, { ...ok, description: 'd'.repeat(501) },
      { ...ok, amount: 'abc' }, { ...ok, amount: '' }, { ...ok, amount: 0 }, { ...ok, amount: -50 }, { ...ok, amount: 100_000_001 }, { ...ok, amount: NaN },
      { ...ok, expenseDate: day(2) }, { ...ok, expenseDate: '2026-02-30' }, { ...ok, expenseDate: 'yesterday' },
      { ...ok, category: 'YACHTS' },
    ]) assert.ok(await callErr(expenses.createExpense, { user, body }), `must refuse ${JSON.stringify(body).slice(0, 70)}`);
    assert.strictEqual(wrote, false);
    prisma.vendor.findFirst = async () => null;
    assert.ok(await callErr(expenses.createExpense, { user, body: { ...ok, vendorId: 'another-schools-vendor' } }), 'a vendor of another school');
  });

  await test('delete: only my own entry, only while pending — a colleague\'s or a decided expense stays', async () => {
    const user = { id: 'me' };
    let deletes = 0;
    prisma.expense.deleteMany = async (a) => { deletes += 1; assert.strictEqual(a.where.status, 'PENDING'); assert.strictEqual(a.where.requestedById, 'me'); return { count: 1 }; };
    const found = (row) => { prisma.expense.findFirst = async () => row; };
    found({ id: 'e1', status: 'PENDING', requestedById: 'me' });
    const ok = await call(expenses.deleteExpense, { user, params: { id: 'e1' } });
    assert.match(ok.message, /deleted/i);
    assert.strictEqual(deletes, 1);
    found({ id: 'e2', status: 'PENDING', requestedById: 'a-colleague' });
    const theirs = await callErr(expenses.deleteExpense, { user, params: { id: 'e2' } });
    assert.ok(theirs && /you logged yourself/i.test(theirs.message));
    found({ id: 'e3', status: 'APPROVED', requestedById: 'me' });
    assert.ok(await callErr(expenses.deleteExpense, { user, params: { id: 'e3' } }));
    found(null);
    assert.ok(await callErr(expenses.deleteExpense, { user, params: { id: 'nope' } }));
    assert.strictEqual(deletes, 1, 'only the first one was deleted');
    // approved between the check and the delete: the delete itself repeats the status test and removes nothing
    found({ id: 'e1', status: 'PENDING', requestedById: 'me' });
    prisma.expense.deleteMany = async () => ({ count: 0 });
    const raced = await callErr(expenses.deleteExpense, { user, params: { id: 'e1' } });
    assert.ok(raced && /just decided/i.test(raced.message));
  });

  console.log(results.join('\n'));
  if (failures) {
    console.error(`\n${failures} failed`);
    process.exit(1);
  }
  console.log('\nall passed');
  process.exit(0);
})();
