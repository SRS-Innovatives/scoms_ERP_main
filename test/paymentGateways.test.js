/**
 * Each institution's own payment gateway (shared/payments): Super Admin sets it up (secret encrypted, never
 * shown), only a tested gateway can be switched on, and money is credited ONLY when the gateway's own
 * status API confirms the full amount — through the pop-up confirm, the return page, the webhook or the
 * reconcile job, once. Razorpay, PhonePe (v2) and Paytm are driven end to end against a fake gateway (the
 * fake Paytm checks our signature the way Paytm does). Receipt numbers never repeat.
 *
 * Runs the combined API on a random local port. Uses a throw-away student + fee and removes them after.
 */
const assert = require('assert');
const crypto = require('crypto');

if (!process.env.FIELD_ENCRYPTION_KEY) process.env.FIELD_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
process.env.PAYMENT_RECONCILE_JOB = 'off';

const prisma = require('../shared/database/client');
const { generateAccessToken, hashPassword } = require('../shared');
const paytm = require('../shared/payments/providers/paytm');
const { takeReceiptNumbers } = require('../shared/fees/receiptNumbers');
const { startPayment } = require('../shared/payments/orders');
const { settle } = require('../shared/payments/settle');
const { runOnce } = require('../shared/payments/reconcileJob');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};

// ------------------------------------------------------------------ a fake gateway behind fetch()
const realFetch = global.fetch;
let gateway = () => ({ status: 500, json: { error: 'no fake set' } });
const gatewayCalls = [];
global.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(url, init);
  gatewayCalls.push({ url: u, method: init.method || 'GET', body: init.body, headers: init.headers || {} });
  const r = await gateway(u, init);
  return new Response(JSON.stringify(r.json ?? {}), { status: r.status || 200, headers: { 'content-type': 'application/json' } });
};

const RZP = { id: 'rzp_test_ScomsFake123', secret: 'fake_razorpay_secret_value' };
const PAYTM_KEY = 'Zz9@Yy8#Xx7$Ww6%'; // 16 characters, made up
const TAG = `pg${Date.now()}`;

(async () => {
  const app = require('../server/app');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const api = async (method, path, token, body, { redirect = 'follow', form = false } = {}) => {
    const headers = { ...(token && { Authorization: `Bearer ${token}` }) };
    let payload;
    if (body !== undefined) {
      if (form) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams(body).toString(); } else { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    }
    const r = await realFetch(`${base}${path}`, { method, headers, body: payload, redirect });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* html */ }
    return { status: r.status, json, text, headers: r.headers };
  };

  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true, code: true } });
  const year = await prisma.academicYear.findFirst({ where: { institutionId: inst.id }, select: { id: true } });
  const superAdmin = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN', status: 'ACTIVE' } });
  const before = await prisma.institutionPaymentGateway.findMany({ where: { institutionId: inst.id } });
  const studentUser = await prisma.user.create({ data: { institutionId: inst.id, email: `${TAG}@pay.test.invalid`, password: await hashPassword('Pay@Test12345'), role: 'STUDENT', status: 'ACTIVE' } });
  const student = await prisma.student.create({ data: { userId: studentUser.id, institutionId: inst.id, admissionNumber: `${TAG}-S`, firstName: 'Pay', lastName: 'Tester', email: studentUser.email, dob: new Date('2012-01-01'), gender: 'OTHER' } });
  const structure = await prisma.feeStructure.create({
    data: {
      institutionId: inst.id, academicYearId: year.id, name: `${TAG} fee`, totalAmount: 20000, status: 'PUBLISHED',
      dueDate: new Date(Date.now() + 60 * 24 * 3600 * 1000), policyOverride: { partialPayment: 'ALLOWED', minPaymentType: 'NONE' },
    },
  });
  const fee = await prisma.studentFeeAssignment.create({ data: { feeStructureId: structure.id, studentId: student.id, totalAmount: 20000, dueAmount: 20000 } });

  const tok = (u, extra = {}) => generateAccessToken({ id: u.id, email: u.email, role: u.role, institutionId: u.institutionId, ...extra });
  const SA = tok(superAdmin);
  const ADM = tok(admin);
  const STU = tok(studentUser, { studentId: student.id });
  const due = async () => (await prisma.studentFeeAssignment.findUnique({ where: { id: fee.id } })).paidAmount;
  const paymentsOf = () => prisma.feePayment.findMany({ where: { studentId: student.id }, include: { receipt: true } });
  const SAG = `/api/v1/super-admin/institutions/${inst.id}/payment-gateways`;
  // start clean: no gateway switched on for this institution during the test
  await prisma.institutionPaymentGateway.updateMany({ where: { institutionId: inst.id }, data: { isActive: false } });

  try {
    // ============================================================ no gateway: test payments (dev only)
    await test('no gateway on a development server: a test payment works, and only with the server-made signature', async () => {
      const init = await api('POST', '/api/v1/student/fees/pay/initiate', STU, { studentFeeAssignmentId: fee.id, amount: 100 });
      assert.strictEqual(init.status, 200, init.text);
      assert.strictEqual(init.json.data.checkout.type, 'SIMULATED');
      const forged = await api('POST', '/api/v1/student/fees/pay/verify', STU, { paymentOrderId: init.json.data.paymentOrderId, razorpayPaymentId: init.json.data.paymentId, razorpaySignature: 'f'.repeat(64) });
      assert.ok(!forged.json?.data?.receipt, 'no receipt for a forged signature');
      assert.strictEqual(await due(), 0, 'a forged signature credits nothing');
      const ok = await api('POST', '/api/v1/student/fees/pay/verify', STU, { paymentOrderId: init.json.data.paymentOrderId, razorpayPaymentId: init.json.data.paymentId, razorpaySignature: init.json.data.signature });
      assert.strictEqual(ok.status, 200, ok.text);
      assert.ok(ok.json.data.receipt.receiptNumber.startsWith(`${inst.code}/`), `receipt uses the institution code: ${ok.json.data.receipt.receiptNumber}`);
      assert.strictEqual(await due(), 100);
    });

    await test('a production server without a gateway refuses online payment (no pretend money)', async () => {
      const env = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        await assert.rejects(startPayment(prisma, { institutionId: inst.id, purpose: 'STUDENT_FEE', amount: 10, studentId: student.id, assignmentId: fee.id, apiBase: base }), /not set up for this institution/);
      } finally { process.env.NODE_ENV = env; }
    });

    // ============================================================ Super Admin set-up
    await test('Super Admin saves Razorpay keys: tested at once, the secret is stored encrypted and never sent back', async () => {
      gateway = (u) => (u.startsWith('https://api.razorpay.com/v1/orders?count=1') ? { json: { items: [] } } : { status: 404 });
      const r = await api('PUT', `${SAG}/razorpay`, SA, { environment: 'TEST', merchantId: RZP.id, secret: RZP.secret });
      assert.strictEqual(r.status, 200, r.text);
      assert.strictEqual(r.json.data.result.ok, true);
      assert.ok(!r.text.includes(RZP.secret), 'the secret is not in the answer');
      // a plain client (no decrypting middleware) sees what is really stored
      const { PrismaClient } = require('@prisma/client');
      const plain = new PrismaClient();
      try {
        const raw = await plain.institutionPaymentGateway.findUnique({ where: { institutionId_provider: { institutionId: inst.id, provider: 'RAZORPAY' } }, select: { secret: true } });
        assert.match(raw.secret, /^enc:v1:/, 'encrypted at rest');
        assert.ok(!raw.secret.includes(RZP.secret));
      } finally { await plain.$disconnect(); }
      const auth = gatewayCalls[gatewayCalls.length - 1].headers.Authorization;
      assert.strictEqual(auth, `Basic ${Buffer.from(`${RZP.id}:${RZP.secret}`).toString('base64')}`, 'the decrypted secret was used for the test call');
    });

    await test('wrong-looking keys are refused; a live key cannot be saved as Test', async () => {
      const a = await api('PUT', `${SAG}/razorpay`, SA, { environment: 'TEST', merchantId: 'abc', secret: 'x' });
      assert.strictEqual(a.status, 400);
      const b = await api('PUT', `${SAG}/razorpay`, SA, { environment: 'TEST', merchantId: 'rzp_live_Abc123', secret: 'x' });
      assert.strictEqual(b.status, 400);
      assert.match(b.json.message, /real money/);
    });

    await test('the Institute Admin cannot change the gateway, and sees it masked', async () => {
      const w = await api('PUT', `${SAG}/razorpay`, ADM, { environment: 'TEST', merchantId: RZP.id, secret: 'hack' });
      assert.ok([401, 403].includes(w.status), `admin write blocked (${w.status})`);
      const s = await api('GET', '/api/v1/admin/payments/gateway', ADM);
      assert.strictEqual(s.status, 200, s.text);
      const g = s.json.data.gateways.find((x) => x.provider === 'RAZORPAY');
      assert.ok(g.merchantId.includes('••••') && !s.text.includes(RZP.id) && !s.text.includes(RZP.secret), 'masked, no secret');
    });

    await test('a gateway whose test failed cannot be switched on', async () => {
      gateway = (u) => (u.includes('/oauth/token') ? { status: 401, json: { code: 'UNAUTHORIZED' } } : { status: 404 });
      const r = await api('PUT', `${SAG}/phonepe`, SA, { environment: 'TEST', merchantId: 'SCOMSCLIENT', secret: 'wrong', config: { clientVersion: '1' } });
      assert.strictEqual(r.json.data.result.ok, false);
      const on = await api('POST', `/api/v1/super-admin/institutions/${inst.id}/payment-gateways-active`, SA, { provider: 'PHONEPE' });
      assert.ok(on.status >= 400, `refused (${on.status})`);
      assert.match(on.json.message, /Test connection/);
    });

    // ============================================================ Razorpay
    let rzpOrder;
    await test('Razorpay: the pop-up payment is credited only after Razorpay\'s API lists it captured, with the full amount', async () => {
      const on = await api('POST', `/api/v1/super-admin/institutions/${inst.id}/payment-gateways-active`, SA, { provider: 'RAZORPAY' });
      assert.strictEqual(on.status, 200, on.text);
      gateway = (u, init) => {
        if (u === 'https://api.razorpay.com/v1/orders' && init.method === 'POST') return { json: { id: 'order_FAKE1', amount: JSON.parse(init.body).amount } };
        if (u === 'https://api.razorpay.com/v1/orders/order_FAKE1/payments') return { json: { items: [{ id: 'pay_FAKE1', status: 'captured', amount: 100000, method: 'upi' }] } };
        return { status: 404 };
      };
      const init = await api('POST', '/api/v1/student/fees/pay/initiate', STU, { studentFeeAssignmentId: fee.id, amount: 1000 });
      assert.strictEqual(init.status, 200, init.text);
      rzpOrder = init.json.data;
      assert.strictEqual(rzpOrder.checkout.type, 'RAZORPAY');
      assert.strictEqual(rzpOrder.key, RZP.id);
      const sig = crypto.createHmac('sha256', RZP.secret).update('order_FAKE1|pay_FAKE1').digest('hex');
      const v = await api('POST', '/api/v1/student/fees/pay/verify', STU, { studentFeeAssignmentId: fee.id, razorpayOrderId: 'order_FAKE1', razorpayPaymentId: 'pay_FAKE1', razorpaySignature: sig });
      assert.strictEqual(v.status, 200, v.text);
      assert.strictEqual(await due(), 1100);
      const p = (await paymentsOf()).find((x) => x.transactionReference === 'pay_FAKE1');
      assert.strictEqual(p.paymentMode, 'RAZORPAY');
      assert.strictEqual(p.amountPaid, 1000);
    });

    await test('confirming the same payment again does not credit it twice', async () => {
      const sig = crypto.createHmac('sha256', RZP.secret).update('order_FAKE1|pay_FAKE1').digest('hex');
      const again = await api('POST', '/api/v1/student/fees/pay/verify', STU, { razorpayOrderId: 'order_FAKE1', razorpayPaymentId: 'pay_FAKE1', razorpaySignature: sig });
      assert.strictEqual(again.status, 200, again.text);
      assert.strictEqual(await due(), 1100);
      assert.strictEqual((await paymentsOf()).filter((x) => x.transactionReference === 'pay_FAKE1').length, 1);
    });

    await test('the gateway reporting less money than the order is NOT credited', async () => {
      gateway = (u, init) => {
        if (u === 'https://api.razorpay.com/v1/orders' && init.method === 'POST') return { json: { id: 'order_FAKE2' } };
        if (u.endsWith('/orders/order_FAKE2/payments')) return { json: { items: [{ id: 'pay_FAKE2', status: 'captured', amount: 100, method: 'card' }] } };
        return { status: 404 };
      };
      const init = await api('POST', '/api/v1/student/fees/pay/initiate', STU, { studentFeeAssignmentId: fee.id, amount: 500 });
      const v = await api('POST', '/api/v1/student/fees/pay/verify', STU, { paymentOrderId: init.json.data.paymentOrderId, razorpayPaymentId: 'pay_FAKE2', razorpaySignature: 'x' });
      assert.ok(v.status >= 400, `refused (${v.status})`);
      assert.strictEqual(await due(), 1100, 'nothing credited');
      const o = await prisma.paymentOrder.findUnique({ where: { id: init.json.data.paymentOrderId } });
      assert.strictEqual(o.status, 'FAILED');
      assert.match(o.failureReason, /does not match|expected/);
    });

    await test('another student cannot confirm or read someone else\'s payment', async () => {
      const otherUser = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'STUDENT', NOT: { id: studentUser.id } }, include: { student: true } });
      if (!otherUser?.student) return;
      const t = tok(otherUser, { studentId: otherUser.student.id });
      const r = await api('GET', `/api/v1/student/fees/pay/orders/${rzpOrder.paymentOrderId}`, t);
      assert.ok(r.status >= 400, `blocked (${r.status})`);
    });

    // ============================================================ PhonePe (v2)
    const phonepeState = { state: 'PENDING', amount: 0 };
    await test('PhonePe: payer goes to PhonePe, comes back, the status API confirms → receipt, then back to the portal', async () => {
      gateway = (u, init) => {
        if (u.includes('/v1/oauth/token')) return { json: { access_token: 'tok-fake', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'O-Bearer' } };
        if (u.endsWith('/checkout/v2/pay')) { const b = JSON.parse(init.body); phonepeState.amount = b.amount; return { json: { orderId: `OMO${b.merchantOrderId}`, state: 'PENDING', redirectUrl: `https://mercury-uat.phonepe.com/transact/uat_v2?token=${b.merchantOrderId}` } }; }
        if (u.includes('/checkout/v2/order/')) {
          assert.strictEqual(init.headers.Authorization, 'O-Bearer tok-fake');
          return { json: { orderId: 'OMO1', state: phonepeState.state, amount: phonepeState.amount, paymentDetails: [{ transactionId: `OM${Date.now()}`, paymentMode: 'UPI_INTENT', state: phonepeState.state }] } };
        }
        return { status: 404 };
      };
      const saved = await api('PUT', `${SAG}/phonepe`, SA, { environment: 'TEST', merchantId: 'SCOMSCLIENT', secret: 'phonepe-secret', config: { clientVersion: '1' } });
      assert.strictEqual(saved.json.data.result.ok, true, saved.text);
      assert.strictEqual((await api('POST', `/api/v1/super-admin/institutions/${inst.id}/payment-gateways-active`, SA, { provider: 'PHONEPE' })).status, 200);
      const returnUrl = 'http://localhost:5199/student/fees/pay';
      const init = await api('POST', '/api/v1/student/fees/pay/initiate', STU, { studentFeeAssignmentId: fee.id, amount: 1500, returnUrl });
      assert.strictEqual(init.status, 200, init.text);
      assert.strictEqual(init.json.data.checkout.type, 'REDIRECT');
      assert.match(init.json.data.checkout.url, /^https:\/\/mercury-uat\.phonepe\.com\//);
      const payCall = gatewayCalls.filter((c) => c.url.endsWith('/checkout/v2/pay')).pop();
      assert.strictEqual(JSON.parse(payCall.body).amount, 150000, 'paise');
      assert.match(JSON.parse(payCall.body).paymentFlow.merchantUrls.redirectUrl, new RegExp(`/api/v1/payments/return/${init.json.data.paymentOrderId}$`));
      phonepeState.state = 'COMPLETED';
      const back = await api('GET', `/api/v1/payments/return/${init.json.data.paymentOrderId}`, null, undefined, { redirect: 'manual' });
      assert.strictEqual(back.status, 303);
      assert.strictEqual(back.headers.get('location'), `${returnUrl}?payment=${init.json.data.paymentOrderId}&status=PAID`);
      assert.strictEqual(await due(), 2600);
      const st = await api('GET', `/api/v1/student/fees/pay/orders/${init.json.data.paymentOrderId}`, STU);
      assert.strictEqual(st.json.data.status, 'PAID');
      assert.ok(st.json.data.receipt.receiptNumber.startsWith(`${inst.code}/`));
      assert.strictEqual((await paymentsOf()).filter((p) => p.paymentMode === 'PHONEPE').length, 1);
    });

    await test('PhonePe webhook: a payment confirmed later (payer closed the page) is recorded once', async () => {
      phonepeState.state = 'PENDING';
      const init = await api('POST', '/api/v1/student/fees/pay/initiate', STU, { studentFeeAssignmentId: fee.id, amount: 400 });
      const o = await prisma.paymentOrder.findUnique({ where: { id: init.json.data.paymentOrderId } });
      const early = await settle(prisma, o.id);
      assert.strictEqual(early.status, 'PENDING');
      phonepeState.state = 'COMPLETED';
      const hook = { event: 'checkout.order.completed', payload: { merchantOrderId: o.merchantOrderId, state: 'COMPLETED', amount: 999999 } };
      const [a, b] = await Promise.all([api('POST', '/api/v1/payments/webhook/phonepe', null, hook), api('POST', '/api/v1/payments/webhook/phonepe', null, hook)]);
      assert.strictEqual(a.status, 200, a.text);
      assert.strictEqual(b.status, 200, b.text);
      assert.strictEqual(await due(), 3000, 'the order amount (₹400), not the webhook body, and only once');
    });

    await test('the result page for the app\'s in-app browser shows the receipt, with a locked-down page policy', async () => {
      const o = await prisma.paymentOrder.findFirst({ where: { studentId: student.id, provider: 'PHONEPE', status: 'PAID' } });
      const r = await api('GET', `/api/v1/payments/done/${o.id}`);
      assert.strictEqual(r.status, 200);
      assert.match(r.text, /Payment received/);
      assert.match(r.headers.get('content-security-policy'), /script-src 'none'/);
    });

    // ============================================================ Paytm
    await test('Paytm: signed initiate (the fake Paytm checks our signature) → hand-off page → result posted back → status API confirms', async () => {
      const paytmState = { status: 'PENDING', amount: '0.00' };
      gateway = (u, init) => {
        const sent = init.body ? JSON.parse(init.body) : null;
        const signed = sent && paytm._internals.verifySignature(JSON.stringify(sent.body), PAYTM_KEY, sent.head.signature);
        if (u.includes('/theia/api/v1/initiateTransaction')) {
          if (!signed) return { json: { body: { resultInfo: { resultStatus: 'F', resultCode: '2005', resultMsg: 'Checksum provided is invalid' } } } };
          paytmState.amount = sent.body.txnAmount.value;
          return { json: { body: { resultInfo: { resultStatus: 'S', resultCode: '0000', resultMsg: 'Success' }, txnToken: 'TXNTOKENFAKE' } } };
        }
        if (u.endsWith('/v3/order/status')) {
          if (!signed) return { json: { body: { resultInfo: { resultStatus: 'F', resultCode: '2005' } } } };
          return { json: { body: { resultInfo: { resultStatus: paytmState.status, resultMsg: 'x' }, txnId: 'PAYTMTXN1', txnAmount: paytmState.amount, paymentMode: 'UPI' } } };
        }
        return { status: 404 };
      };
      const saved = await api('PUT', `${SAG}/paytm`, SA, { environment: 'TEST', merchantId: 'ScomsTestMid01', secret: PAYTM_KEY });
      assert.strictEqual(saved.json.data.result.ok, true, saved.text);
      assert.strictEqual((await api('POST', `/api/v1/super-admin/institutions/${inst.id}/payment-gateways-active`, SA, { provider: 'PAYTM' })).status, 200);
      const init = await api('POST', '/api/v1/student/fees/pay/initiate', STU, { studentFeeAssignmentId: fee.id, amount: 750 });
      assert.strictEqual(init.status, 200, init.text);
      const id = init.json.data.paymentOrderId;
      assert.strictEqual(init.json.data.checkout.url, `${base}/api/v1/payments/pay/${id}`);
      const page = await api('GET', `/api/v1/payments/pay/${id}`);
      assert.match(page.text, /action="https:\/\/securestage\.paytmpayments\.com\/theia\/api\/v1\/showPaymentPage\?mid=ScomsTestMid01&amp;orderId=SC/);
      assert.match(page.text, /name="txnToken" value="TXNTOKENFAKE"/);
      assert.match(page.headers.get('content-security-policy'), /form-action https:\/\/securestage\.paytmpayments\.com/);
      paytmState.status = 'TXN_SUCCESS';
      const o = await prisma.paymentOrder.findUnique({ where: { id } });
      // Paytm posts the form back — even a forged "TXN_SUCCESS" form is only a hint; the status API decides
      const back = await api('POST', `/api/v1/payments/return/${id}`, null, { ORDERID: o.merchantOrderId, STATUS: 'TXN_SUCCESS', TXNAMOUNT: '1.00' }, { redirect: 'manual', form: true });
      assert.strictEqual(back.status, 303);
      assert.match(back.headers.get('location'), new RegExp(`done/${id}$`));
      assert.strictEqual(await due(), 3750);
      assert.strictEqual((await paymentsOf()).find((p) => p.transactionReference === 'PAYTMTXN1').paymentMode, 'PAYTM');
    });

    await test('Paytm: a failed payment is marked failed and credits nothing', async () => {
      gateway = (u, init) => {
        if (u.includes('initiateTransaction')) return { json: { body: { resultInfo: { resultStatus: 'S' }, txnToken: 'T2' } } };
        if (u.endsWith('/v3/order/status')) return { json: { body: { resultInfo: { resultStatus: 'TXN_FAILURE', resultMsg: 'Bank declined' } } } };
        return { status: 404, json: init && {} };
      };
      const init = await api('POST', '/api/v1/student/fees/pay/initiate', STU, { studentFeeAssignmentId: fee.id, amount: 300 });
      const out = await settle(prisma, init.json.data.paymentOrderId);
      assert.strictEqual(out.status, 'FAILED');
      assert.match(out.order.failureReason, /Bank declined/);
      assert.strictEqual(await due(), 3750);
    });

    // ============================================================ concurrency, counter, reconcile
    await test('the same payment confirmed 4 times at once is credited once', async () => {
      gateway = (u) => {
        if (u.includes('initiateTransaction')) return { json: { body: { resultInfo: { resultStatus: 'S' }, txnToken: 'T3' } } };
        if (u.endsWith('/v3/order/status')) return { json: { body: { resultInfo: { resultStatus: 'TXN_SUCCESS' }, txnId: 'PAYTMTXN-RACE', txnAmount: '250.00', paymentMode: 'CC' } } };
        return { status: 404 };
      };
      const init = await api('POST', '/api/v1/student/fees/pay/initiate', STU, { studentFeeAssignmentId: fee.id, amount: 250 });
      const outs = await Promise.all([1, 2, 3, 4].map(() => settle(prisma, init.json.data.paymentOrderId)));
      assert.ok(outs.every((o) => o.status === 'PAID'));
      assert.strictEqual((await paymentsOf()).filter((p) => p.transactionReference === 'PAYTMTXN-RACE').length, 1);
      assert.strictEqual(await due(), 4000);
    });

    await test('receipt numbers taken at the same moment never repeat', async () => {
      const lists = await Promise.all([1, 2, 3, 4, 5].map(() => prisma.$transaction((tx) => takeReceiptNumbers(tx, inst.id, 2))));
      const all = lists.flat();
      assert.strictEqual(new Set(all).size, all.length, all.join(', '));
    });

    await test('the reconcile job records a payment whose payer never came back', async () => {
      gateway = (u) => {
        if (u.includes('initiateTransaction')) return { json: { body: { resultInfo: { resultStatus: 'S' }, txnToken: 'T4' } } };
        if (u.endsWith('/v3/order/status')) return { json: { body: { resultInfo: { resultStatus: 'TXN_SUCCESS' }, txnId: 'PAYTMTXN-LATE', txnAmount: '200.00', paymentMode: 'NB' } } };
        return { status: 404 };
      };
      const init = await api('POST', '/api/v1/student/fees/pay/initiate', STU, { studentFeeAssignmentId: fee.id, amount: 200 });
      await prisma.paymentOrder.update({ where: { id: init.json.data.paymentOrderId }, data: { createdAt: new Date(Date.now() - 10 * 60 * 1000) } });
      const r = await runOnce();
      assert.ok(r.paid >= 1, JSON.stringify(r));
      assert.strictEqual(await due(), 4200);
    });

    await test('the Institute Admin sees every attempt and can ask the gateway again', async () => {
      const l = await api('GET', '/api/v1/admin/payments/orders?search=Tester', ADM);
      assert.strictEqual(l.status, 200, l.text);
      const statuses = new Set(l.json.data.items.map((i) => i.status));
      assert.ok(statuses.has('PAID') && statuses.has('FAILED'), [...statuses].join(','));
      assert.ok(l.json.data.items.every((i) => i.payer === 'Pay Tester'));
      const failed = l.json.data.items.find((i) => i.status === 'FAILED');
      const c = await api('POST', `/api/v1/admin/payments/orders/${failed.id}/check`, ADM);
      assert.strictEqual(c.status, 200, c.text);
    });

    // ============================================================ pre-admission
    await test('pre-admission application fee: confirmed by the gateway → the application is marked paid once', async () => {
      await prisma.institutionPaymentGateway.updateMany({ where: { institutionId: inst.id }, data: { isActive: false } });
      const appRow = await prisma.preAdmissionApplication.create({ data: { institutionId: inst.id, applicationNumber: `${TAG}-APP`, studentFirstName: 'Applicant', parentPhone: '9000000000', feeAmount: 350 } });
      try {
        const pay = await startPayment(prisma, { institutionId: inst.id, purpose: 'PRE_ADMISSION', amount: appRow.feeAmount, applicationId: appRow.id, client: 'WEBSITE', apiBase: base });
        const proof = { paymentId: pay.checkout.paymentId, signature: pay.checkout.signature };
        const [x, y] = await Promise.all([settle(prisma, pay.paymentOrderId, { proof }), settle(prisma, pay.paymentOrderId, { proof })]);
        assert.ok(x.status === 'PAID' && y.status === 'PAID');
        const a = await prisma.preAdmissionApplication.findUnique({ where: { id: appRow.id } });
        assert.strictEqual(a.feePaid, true);
        assert.strictEqual(a.feePaymentId, proof.paymentId);
      } finally {
        await prisma.paymentOrder.deleteMany({ where: { preAdmissionApplicationId: appRow.id } });
        await prisma.preAdmissionApplication.delete({ where: { id: appRow.id } });
      }
    });
  } finally {
    global.fetch = realFetch;
    // throw-away data out; the institution's gateways back exactly as they were
    const pays = await prisma.feePayment.findMany({ where: { studentId: student.id }, select: { id: true } });
    await prisma.paymentAllocation.deleteMany({ where: { feePaymentId: { in: pays.map((p) => p.id) } } });
    await prisma.feeReceipt.deleteMany({ where: { studentId: student.id } });
    await prisma.lateFeeEntry.deleteMany({ where: { studentFeeAssignmentId: fee.id } }).catch(() => {});
    await prisma.studentFeeCredit.deleteMany({ where: { studentId: student.id } }).catch(() => {});
    await prisma.feePayment.deleteMany({ where: { studentId: student.id } });
    await prisma.paymentOrder.deleteMany({ where: { studentId: student.id } });
    await prisma.feeInstallment.deleteMany({ where: { studentFeeAssignmentId: fee.id } });
    await prisma.studentFeeAssignment.delete({ where: { id: fee.id } });
    await prisma.feeStructure.delete({ where: { id: structure.id } });
    await prisma.student.delete({ where: { id: student.id } });
    await prisma.refreshToken.deleteMany({ where: { userId: studentUser.id } }).catch(() => {});
    await prisma.user.delete({ where: { id: studentUser.id } });
    await prisma.institutionPaymentGateway.deleteMany({ where: { institutionId: inst.id, id: { notIn: before.map((b) => b.id) } } });
    for (const b of before) {
      // eslint-disable-next-line no-await-in-loop
      await prisma.institutionPaymentGateway.update({ where: { id: b.id }, data: { isActive: b.isActive, merchantId: b.merchantId, secret: b.secret, environment: b.environment, config: b.config ?? undefined } });
    }
    server.close();
  }

  console.log('Institution payment gateways (shared/payments)');
  console.log(results.join('\n'));
  console.log(failures ? `${failures} failed` : 'all passed');
  await prisma.$disconnect();
  process.exit(failures ? 1 : 0);
})().catch(async (err) => { console.error(err); global.fetch = realFetch; await prisma.$disconnect(); process.exit(1); });
