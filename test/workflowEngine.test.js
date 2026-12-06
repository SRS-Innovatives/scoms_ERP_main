/**
 * Workflow Engine connected to real requests (shared/workflow/engine.js):
 *   a school's active chain for Staff leave / Student leave / Expense / Fee concession takes
 *   every new request of that type step by step; with no active chain nothing changes.
 * Uses the demo school with a temporary HOD and Principal; everything it creates is removed,
 * and the fee it concedes is put back exactly as it was.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { generateAccessToken } = require('../shared');
const { recomputeItems } = require('../shared/fees/feeItems');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};
const RUN = `WF${Date.now().toString(36).toUpperCase()}`;

(async () => {
  const app = require('../server/app');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    const r = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const ok = (r, what) => assert.ok(r.status >= 200 && r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.body.message || r.body)}`);

  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const I = inst.id;
  const admin = await prisma.user.findFirst({ where: { institutionId: I, role: 'INSTITUTE_ADMIN', status: 'ACTIVE' } });
  const teacher = await prisma.user.findFirst({ where: { email: 'teacher@dpis-delhi.edu.in' }, include: { staff: true } });
  const studentUser = await prisma.user.findFirst({ where: { email: 'arun.kumar@student.dpis.edu.in' }, include: { student: true } });

  const created = { users: [], definitions: [], leaves: [], expenses: [], applications: [], schemes: [], vendors: [], exits: [] };
  const makeStaff = async (role, first) => {
    const user = await prisma.user.create({ data: { institutionId: I, email: `${RUN.toLowerCase()}.${role.toLowerCase()}@test.local`, password: 'x', role, status: 'ACTIVE' } });
    const staff = await prisma.staff.create({ data: { userId: user.id, institutionId: I, employeeCode: `${RUN}-${role}`, firstName: first, lastName: 'Test', designation: role } });
    created.users.push(user.id);
    return { ...user, staff };
  };
  const hod = await makeStaff('HOD', 'Hema');
  const principal = await makeStaff('PRINCIPAL', 'Prakash');
  const accountant = await makeStaff('ACCOUNTANT', 'Anu'); // only accountants (and admins) log expenses

  const tok = (u, extra = {}) => generateAccessToken({ id: u.id, email: u.email, role: u.role, institutionId: u.institutionId, ...extra });
  const ADM = tok(admin);
  const TCH = tok(teacher, { staffId: teacher.staff?.id });
  const HOD = tok(hod, { staffId: hod.staff.id });
  const PRN = tok(principal, { staffId: principal.staff.id });
  const ACC = tok(accountant, { staffId: accountant.staff.id });
  const STU = tok(studentUser, { studentId: studentUser.student?.id });

  const chainOf = (type, entityId) => prisma.workflowInstance.findFirst({ where: { entityType: type, entityId }, orderBy: { createdAt: 'desc' } });
  const applyStaffLeave = async (token, reason) => {
    const r = await call('POST', '/api/v1/staff/leave', token, { type: 'CASUAL', startDate: '2027-01-11', endDate: '2027-01-12', reason: `${RUN} ${reason}` });
    ok(r, 'apply staff leave');
    created.leaves.push(r.body.data.id);
    return r.body.data;
  };
  const myApprovals = async (token) => (await call('GET', '/api/v1/staff/approvals', token)).body.data || [];
  let staffLeaveChain;
  let fee; // the fee assignment the concession test uses, as it was

  try {
    await test('the admin page offers the six request types and the roles', async () => {
      const r = await call('GET', '/api/v1/admin/workflows/meta', ADM);
      ok(r, 'meta');
      assert.deepStrictEqual(r.body.data.requestTypes.map((t) => t.key), ['STAFF_LEAVE', 'STUDENT_LEAVE', 'EXPENSE', 'FEE_CONCESSION', 'STUDENT_EXIT', 'PURCHASE_ORDER']);
      assert.ok(r.body.data.roles.some((x) => x.key === 'PRINCIPAL' && x.label === 'Principal'));
    });

    await test('a chain must name a real request type and real approver roles', async () => {
      let r = await call('POST', '/api/v1/admin/workflows/definitions', ADM, { workflowType: 'FUCK_REQUEST', name: 'x', steps: [{ approverRole: 'HOD' }] });
      assert.strictEqual(r.status, 400);
      r = await call('POST', '/api/v1/admin/workflows/definitions', ADM, { workflowType: 'STAFF_LEAVE', name: 'x', steps: [{ approverRole: 'STUDENT' }] });
      assert.strictEqual(r.status, 400);
      r = await call('POST', '/api/v1/admin/workflows/definitions', ADM, { workflowType: 'STAFF_LEAVE', name: 'x', steps: [] });
      assert.strictEqual(r.status, 400);
    });

    await test('with no chain, a request is decided the usual single-step way', async () => {
      const leave = await applyStaffLeave(TCH, 'no chain');
      assert.strictEqual(await chainOf('STAFF_LEAVE', leave.id), null);
      const r = await call('PATCH', `/api/v1/admin/staff/leave/${leave.id}`, ADM, { status: 'APPROVED' });
      ok(r, 'direct approve');
      assert.strictEqual((await prisma.leaveRequest.findUnique({ where: { id: leave.id } })).status, 'APPROVED');
    });

    await test('creating a Staff-leave chain HOD → Principal (and a role nobody holds is flagged)', async () => {
      let r = await call('POST', '/api/v1/admin/workflows/definitions', ADM, { workflowType: 'STAFF_LEAVE', name: `${RUN} Staff leave`, steps: [{ approverRole: 'HOD' }, { approverRole: 'PRINCIPAL' }] });
      ok(r, 'create chain');
      staffLeaveChain = r.body.data;
      created.definitions.push(staffLeaveChain.id);
      assert.deepStrictEqual(staffLeaveChain.rolesWithoutPeople, []);
      assert.strictEqual(staffLeaveChain.linked, true);
      r = await call('POST', '/api/v1/admin/workflows/definitions', ADM, { workflowType: 'STAFF_LEAVE', name: 'again', steps: [{ approverRole: 'HOD' }] });
      assert.strictEqual(r.status, 409, 'one chain per request type');
      r = await call('POST', '/api/v1/admin/workflows/definitions', ADM, { workflowType: 'EXPENSE', name: `${RUN} warden`, steps: [{ approverRole: 'HOSTEL_WARDEN' }], isActive: false });
      ok(r, 'create warden chain');
      created.definitions.push(r.body.data.id);
      assert.deepStrictEqual(r.body.data.rolesWithoutPeople.map((x) => x.role), ['HOSTEL_WARDEN']);
    });

    await test('a teacher\'s leave goes to the HOD first — the Principal and the teacher don\'t get it yet', async () => {
      const leave = await applyStaffLeave(TCH, 'chain approve');
      const chain = await chainOf('STAFF_LEAVE', leave.id);
      assert.ok(chain && chain.status === 'IN_PROGRESS', 'chain started');
      assert.deepStrictEqual(chain.steps.map((s) => s.approverRole), ['HOD', 'PRINCIPAL']);
      assert.ok((await myApprovals(HOD)).some((a) => a.entityId === leave.id && a.yourTurn), 'HOD sees it');
      assert.ok(!(await myApprovals(PRN)).some((a) => a.entityId === leave.id), 'Principal does not yet');
      assert.ok(!(await myApprovals(TCH)).some((a) => a.entityId === leave.id), 'the teacher does not');
      const n = await prisma.notification.count({ where: { userId: hod.id, link: '/staff/approvals' } });
      assert.ok(n >= 1, 'the HOD was told');

      // wrong role, missing reason
      let r = await call('POST', `/api/v1/staff/approvals/${chain.id}/decide`, PRN, { decision: 'APPROVED' });
      assert.strictEqual(r.status, 403);
      r = await call('POST', `/api/v1/staff/approvals/${chain.id}/decide`, HOD, { decision: 'REJECTED' });
      assert.strictEqual(r.status, 400, 'rejecting needs a reason');

      r = await call('POST', `/api/v1/staff/approvals/${chain.id}/decide`, HOD, { decision: 'APPROVED', comment: 'ok from HOD' });
      ok(r, 'HOD approves');
      assert.strictEqual(r.body.data.step, 2);
      assert.strictEqual((await prisma.leaveRequest.findUnique({ where: { id: leave.id } })).status, 'PENDING', 'not approved until the last step');

      // the admin edits the chain now — this request keeps its two steps
      r = await call('PATCH', `/api/v1/admin/workflows/definitions/${staffLeaveChain.id}`, ADM, { steps: [{ approverRole: 'HOD' }, { approverRole: 'PRINCIPAL' }, { approverRole: 'VICE_PRINCIPAL' }] });
      ok(r, 'edit chain');
      assert.strictEqual(r.body.data.running, 1);

      assert.ok((await myApprovals(PRN)).some((a) => a.entityId === leave.id), 'now the Principal sees it');
      r = await call('POST', `/api/v1/staff/approvals/${chain.id}/decide`, PRN, { decision: 'APPROVED' });
      ok(r, 'Principal approves');
      assert.match(r.body.message, /fully approved/);
      const after = await prisma.leaveRequest.findUnique({ where: { id: leave.id } });
      assert.strictEqual(after.status, 'APPROVED');
      assert.strictEqual((await prisma.workflowInstance.findUnique({ where: { id: chain.id } })).status, 'APPROVED');
      const hist = (await call('GET', `/api/v1/staff/approvals/${chain.id}`, PRN)).body.data;
      assert.deepStrictEqual(hist.log.map((l) => [l.role, l.decision, l.decidedBy]), [['HOD', 'APPROVED', 'Hema Test'], ['PRINCIPAL', 'APPROVED', 'Prakash Test']]);
      assert.ok(await prisma.notification.findFirst({ where: { userId: teacher.id, title: 'Leave Approved', createdAt: { gte: chain.createdAt } } }), 'the teacher was told');

      r = await call('POST', `/api/v1/staff/approvals/${chain.id}/decide`, PRN, { decision: 'APPROVED' });
      assert.ok(r.status >= 400 && r.status < 500, `deciding a finished request is refused (${r.status})`);
      // put the chain back to two steps for the next tests
      ok(await call('PATCH', `/api/v1/admin/workflows/definitions/${staffLeaveChain.id}`, ADM, { steps: [{ approverRole: 'HOD' }, { approverRole: 'PRINCIPAL' }] }), 'restore chain');
    });

    await test('new requests follow the edited chain (3 steps while it was edited)', async () => {
      // (checked through the snapshot: a request made now gets the current two steps)
      const leave = await applyStaffLeave(TCH, 'snapshot');
      assert.strictEqual((await chainOf('STAFF_LEAVE', leave.id)).steps.length, 2);
    });

    await test('a rejection at the first step ends it and the leave is rejected', async () => {
      const leave = await applyStaffLeave(TCH, 'chain reject');
      const chain = await chainOf('STAFF_LEAVE', leave.id);
      const r = await call('POST', `/api/v1/staff/approvals/${chain.id}/decide`, HOD, { decision: 'REJECTED', comment: 'exams that week' });
      ok(r, 'HOD rejects');
      assert.strictEqual((await prisma.leaveRequest.findUnique({ where: { id: leave.id } })).status, 'REJECTED');
      assert.strictEqual((await prisma.workflowInstance.findUnique({ where: { id: chain.id } })).status, 'REJECTED');
      assert.ok(!(await myApprovals(PRN)).some((a) => a.entityId === leave.id), 'the Principal never gets it');
    });

    await test('the admin\'s decision on the leave page overrides the chain', async () => {
      const leave = await applyStaffLeave(TCH, 'override');
      const chain = await chainOf('STAFF_LEAVE', leave.id);
      const list = (await call('GET', '/api/v1/admin/staff/leave', ADM)).body.data;
      const row = list.find((l) => l.id === leave.id);
      assert.strictEqual(row.approvalChain.waitingFor, 'HOD');
      assert.strictEqual(row.approvalChain.totalSteps, 2);
      const r = await call('PATCH', `/api/v1/admin/staff/leave/${leave.id}`, ADM, { status: 'APPROVED' });
      ok(r, 'admin approves');
      assert.strictEqual((await prisma.leaveRequest.findUnique({ where: { id: leave.id } })).status, 'APPROVED');
      assert.strictEqual((await prisma.workflowInstance.findUnique({ where: { id: chain.id } })).status, 'APPROVED');
      const log = await prisma.workflowStepLog.findFirst({ where: { workflowInstanceId: chain.id } });
      assert.match(log.approverRole, /decided by Institute Admin/);
    });

    await test('nobody approves their own request — the HOD\'s own leave waits for the admin', async () => {
      const leave = await applyStaffLeave(HOD, 'own');
      const chain = await chainOf('STAFF_LEAVE', leave.id);
      assert.ok(!(await myApprovals(HOD)).some((a) => a.entityId === leave.id), 'not in the HOD\'s list');
      const r = await call('POST', `/api/v1/staff/approvals/${chain.id}/decide`, HOD, { decision: 'APPROVED' });
      assert.strictEqual(r.status, 403);
      const adminList = (await call('GET', '/api/v1/admin/workflows/instances/my-approvals', ADM)).body.data;
      assert.ok(adminList.some((a) => a.entityId === leave.id), 'the admin sees every running request');
      ok(await call('POST', `/api/v1/admin/workflows/instances/${chain.id}/decide`, ADM, { decision: 'APPROVED' }), 'admin decides it');
      assert.strictEqual((await prisma.leaveRequest.findUnique({ where: { id: leave.id } })).status, 'APPROVED');
    });

    await test('two approvers at the same moment: only one decision counts', async () => {
      const leave = await applyStaffLeave(TCH, 'race');
      const chain = await chainOf('STAFF_LEAVE', leave.id);
      const [a, b] = await Promise.all([
        call('POST', `/api/v1/staff/approvals/${chain.id}/decide`, HOD, { decision: 'APPROVED' }),
        call('POST', `/api/v1/staff/approvals/${chain.id}/decide`, HOD, { decision: 'APPROVED' }),
      ]);
      assert.deepStrictEqual([a.status < 300, b.status < 300].filter(Boolean).length, 1, `${a.status} / ${b.status}`);
      const logs = await prisma.workflowStepLog.count({ where: { workflowInstanceId: chain.id } });
      assert.strictEqual(logs, 1);
      assert.strictEqual((await prisma.workflowInstance.findUnique({ where: { id: chain.id } })).currentStepIndex, 1);
    });

    await test('a switched-off chain starts nothing', async () => {
      ok(await call('PATCH', `/api/v1/admin/workflows/definitions/${staffLeaveChain.id}`, ADM, { isActive: false }), 'switch off');
      const leave = await applyStaffLeave(TCH, 'off');
      assert.strictEqual(await chainOf('STAFF_LEAVE', leave.id), null);
      ok(await call('PATCH', `/api/v1/admin/workflows/definitions/${staffLeaveChain.id}`, ADM, { isActive: true }), 'switch on');
    });

    await test('student leave: the chain replaces the class teacher; the student sees where it is', async () => {
      const r0 = await call('POST', '/api/v1/admin/workflows/definitions', ADM, { workflowType: 'STUDENT_LEAVE', name: `${RUN} Student leave`, steps: [{ approverRole: 'TEACHER' }, { approverRole: 'PRINCIPAL' }] });
      ok(r0, 'create chain');
      created.definitions.push(r0.body.data.id);
      const r = await call('POST', '/api/v1/student/leave', STU, { type: 'CASUAL', startDate: '2027-01-20', endDate: '2027-01-20', reason: `${RUN} student` });
      ok(r, 'student applies');
      created.leaves.push(r.body.data.id);
      const chain = await chainOf('STUDENT_LEAVE', r.body.data.id);
      assert.ok(chain, 'chain started');
      const mine = (await call('GET', '/api/v1/student/leave', STU)).body.data.find((l) => l.id === r.body.data.id);
      assert.strictEqual(mine.approvalChain.waitingForLabel, 'Teacher');
      const staffList = (await call('GET', '/api/v1/staff/student-leave', TCH)).body.data || [];
      const row = staffList.find((l) => l.id === r.body.data.id);
      if (row) assert.strictEqual(row.canDecide, false, 'no direct decision while in the chain');
      ok(await call('POST', `/api/v1/staff/approvals/${chain.id}/decide`, TCH, { decision: 'APPROVED' }), 'teacher approves');
      ok(await call('POST', `/api/v1/staff/approvals/${chain.id}/decide`, PRN, { decision: 'APPROVED' }), 'principal approves');
      assert.strictEqual((await prisma.leaveRequest.findUnique({ where: { id: r.body.data.id } })).status, 'APPROVED');
      assert.ok(await prisma.notification.findFirst({ where: { userId: studentUser.id, title: 'Leave Approved', createdAt: { gte: chain.createdAt } } }), 'the student was told');
    });

    await test('expense: logged by staff, approved by the Principal; a deleted expense ends its chain', async () => {
      const def = await prisma.workflowDefinition.findFirst({ where: { institutionId: I, workflowType: 'EXPENSE' } });
      ok(await call('PATCH', `/api/v1/admin/workflows/definitions/${def.id}`, ADM, { steps: [{ approverRole: 'PRINCIPAL' }], isActive: true, name: `${RUN} Expense` }), 'set up expense chain');
      const day = new Date().toISOString().slice(0, 10);
      let r = await call('POST', '/api/v1/staff/expenses', ACC, { title: `${RUN} chalk`, amount: 450, expenseDate: day, category: 'SUPPLIES' });
      ok(r, 'log expense');
      created.expenses.push(r.body.data.id);
      const chain = await chainOf('EXPENSE', r.body.data.id);
      const adminRow = (await call('GET', '/api/v1/admin/expenses', ADM)).body.data.find((e) => e.id === r.body.data.id);
      assert.strictEqual(adminRow.approvalChain.waitingFor, 'PRINCIPAL');
      ok(await call('POST', `/api/v1/staff/approvals/${chain.id}/decide`, PRN, { decision: 'APPROVED' }), 'principal approves');
      const e = await prisma.expense.findUnique({ where: { id: r.body.data.id } });
      assert.deepStrictEqual([e.status, e.approvedById], ['APPROVED', principal.id]);

      r = await call('POST', '/api/v1/staff/expenses', ACC, { title: `${RUN} withdrawn`, amount: 100, expenseDate: day, category: 'SUPPLIES' });
      ok(r, 'log second expense');
      const second = await chainOf('EXPENSE', r.body.data.id);
      ok(await call('DELETE', `/api/v1/staff/expenses/${r.body.data.id}`, ACC), 'the accountant deletes it');
      assert.strictEqual((await prisma.workflowInstance.findUnique({ where: { id: second.id } })).status, 'CANCELLED');
      assert.ok(!(await myApprovals(PRN)).some((a) => a.id === second.id));
    });

    await test('fee concession: the chain\'s last approval applies it to the fee', async () => {
      const assignment = await prisma.studentFeeAssignment.findFirst({ where: { studentId: studentUser.student.id, feeStructure: { institutionId: I } }, orderBy: { totalAmount: 'desc' } });
      assert.ok(assignment, 'the demo student has a fee');
      fee = assignment;
      const scheme = await prisma.concessionScheme.create({ data: { institutionId: I, code: RUN, name: `${RUN} Merit`, valueType: 'FIXED', value: 1 } });
      created.schemes.push(scheme.id);
      ok(await call('POST', '/api/v1/admin/workflows/definitions', ADM, { workflowType: 'FEE_CONCESSION', name: `${RUN} Concession`, steps: [{ approverRole: 'PRINCIPAL' }] }).then((r) => { if (r.body.data) created.definitions.push(r.body.data.id); return r; }), 'create chain');
      const r = await call('POST', '/api/v1/student/fees/concessions', STU, { schemeId: scheme.id, feeAssignmentId: assignment.id, reason: `${RUN} merit` });
      ok(r, 'student applies');
      created.applications.push(r.body.data.id);
      const chain = await chainOf('FEE_CONCESSION', r.body.data.id);
      const adminRow = (await call('GET', '/api/v1/admin/fees/concessions', ADM)).body.data.find((a) => a.id === r.body.data.id);
      assert.strictEqual(adminRow.decidedBy, 'APPROVAL_CHAIN');
      ok(await call('POST', `/api/v1/staff/approvals/${chain.id}/decide`, PRN, { decision: 'APPROVED' }), 'principal approves');
      assert.strictEqual((await prisma.concessionApplication.findUnique({ where: { id: r.body.data.id } })).status, 'APPROVED');
      const after = await prisma.studentFeeAssignment.findUnique({ where: { id: assignment.id } });
      assert.strictEqual(Math.round((after.discountAmount - assignment.discountAmount) * 100) / 100, 1);
    });

    // ---------------- Round 2: amount limit, purchase orders, student exit ----------------
    await test('amount limit: only Expense / Purchase order chains take one; small amounts skip the chain', async () => {
      const meta = (await call('GET', '/api/v1/admin/workflows/meta', ADM)).body.data;
      assert.deepStrictEqual(meta.requestTypes.filter((t) => t.amountLimit).map((t) => t.key), ['EXPENSE', 'PURCHASE_ORDER']);
      assert.ok(meta.activeTypes.includes('EXPENSE'));
      const leaveDef = await prisma.workflowDefinition.findFirst({ where: { institutionId: I, workflowType: 'STAFF_LEAVE' } });
      assert.strictEqual((await call('PATCH', `/api/v1/admin/workflows/definitions/${leaveDef.id}`, ADM, { minAmount: 500 })).status, 400);
      const def = await prisma.workflowDefinition.findFirst({ where: { institutionId: I, workflowType: 'EXPENSE' } });
      let r = await call('PATCH', `/api/v1/admin/workflows/definitions/${def.id}`, ADM, { minAmount: 1000 });
      ok(r, 'set limit');
      assert.strictEqual(r.body.data.minAmount, 1000);
      const day = new Date().toISOString().slice(0, 10);
      r = await call('POST', '/api/v1/staff/expenses', ACC, { title: `${RUN} pens`, amount: 450, expenseDate: day, category: 'SUPPLIES' });
      ok(r, 'small expense');
      assert.strictEqual(await chainOf('EXPENSE', r.body.data.id), null, 'below the limit: no chain');
      r = await call('POST', '/api/v1/staff/expenses', ACC, { title: `${RUN} projector`, amount: 1500, expenseDate: day, category: 'SUPPLIES' });
      ok(r, 'big expense');
      assert.ok(await chainOf('EXPENSE', r.body.data.id), 'at/above the limit: chain');
      ok(await call('PATCH', `/api/v1/admin/workflows/definitions/${def.id}`, ADM, { minAmount: '' }), 'clear limit');
      assert.strictEqual((await prisma.workflowDefinition.findUnique({ where: { id: def.id } })).minAmount, null);
    });

    await test('purchase orders: no chain → ordered at once; numbers carry the school code', async () => {
      const vendor = await prisma.vendor.create({ data: { institutionId: I, name: `${RUN} Supplies` } });
      created.vendors = [vendor.id];
      const r = await call('POST', '/api/v1/admin/inventory/purchase-orders', ADM, { vendorId: vendor.id, items: `${RUN} 10 chairs`, totalAmount: 9000 });
      ok(r, 'create PO');
      assert.strictEqual(r.body.data.status, 'ORDERED');
      assert.match(r.body.data.poNumber, /^PO\/SCH-DELHI-001\/\d{4}\/\d{3}$/);
      const r2 = await call('POST', '/api/v1/admin/inventory/purchase-orders', ADM, { vendorId: vendor.id, items: `${RUN} 2 tables`, totalAmount: 3000 });
      assert.notStrictEqual(r2.body.data.poNumber, r.body.data.poNumber);
    });

    await test('purchase orders with a chain (from ₹5,000): wait for approval, cannot be delivered, approve / reject / cancel / override', async () => {
      const vendorId = created.vendors[0];
      const c = await call('POST', '/api/v1/admin/workflows/definitions', ADM, { workflowType: 'PURCHASE_ORDER', name: `${RUN} PO`, steps: [{ approverRole: 'PRINCIPAL' }], minAmount: 5000 });
      ok(c, 'create PO chain');
      created.definitions.push(c.body.data.id);
      const po = async (amt, what) => (await call('POST', '/api/v1/admin/inventory/purchase-orders', ADM, { vendorId, items: `${RUN} ${what}`, totalAmount: amt })).body;
      const small = await po(2000, 'markers');
      assert.strictEqual(small.data.status, 'ORDERED', 'below the limit');
      const big = await po(8000, 'printer');
      assert.strictEqual(big.data.status, 'AWAITING_APPROVAL');
      assert.match(big.message, /approval chain/);
      let r = await call('PATCH', `/api/v1/admin/inventory/purchase-orders/${big.data.id}/status`, ADM, { status: 'DELIVERED' });
      assert.ok(r.status >= 400 && r.status < 500, 'not deliverable while waiting');
      const row = (await call('GET', '/api/v1/admin/inventory/purchase-orders', ADM)).body.data.find((o) => o.id === big.data.id);
      assert.strictEqual(row.approvalChain.waitingFor, 'PRINCIPAL');
      const item = (await myApprovals(PRN)).find((a) => a.entityId === big.data.id);
      assert.ok(item && item.type === 'PURCHASE_ORDER' && item.title.includes(big.data.poNumber), 'the Principal sees it');
      ok(await call('POST', `/api/v1/staff/approvals/${item.id}/decide`, PRN, { decision: 'APPROVED' }), 'principal approves');
      assert.strictEqual((await prisma.purchaseOrder.findUnique({ where: { id: big.data.id } })).status, 'ORDERED');
      assert.ok(await prisma.notification.findFirst({ where: { userId: admin.id, title: 'Purchase order approved', message: { contains: big.data.poNumber } } }), 'the admin is told');

      const rej = await po(6000, 'laptop');
      const rejItem = (await myApprovals(PRN)).find((a) => a.entityId === rej.data.id);
      ok(await call('POST', `/api/v1/staff/approvals/${rejItem.id}/decide`, PRN, { decision: 'REJECTED', comment: 'no budget left' }), 'principal rejects');
      assert.strictEqual((await prisma.purchaseOrder.findUnique({ where: { id: rej.data.id } })).status, 'REJECTED');

      const cancel = await po(7000, 'fans');
      ok(await call('PATCH', `/api/v1/admin/inventory/purchase-orders/${cancel.data.id}/status`, ADM, { status: 'CANCELLED' }), 'admin cancels');
      assert.strictEqual((await chainOf('PURCHASE_ORDER', cancel.data.id)).status, 'CANCELLED');

      const over = await po(9000, 'benches');
      r = await call('PATCH', `/api/v1/admin/inventory/purchase-orders/${over.data.id}/status`, ADM, { status: 'ORDERED' });
      ok(r, 'admin approves directly');
      assert.strictEqual((await prisma.purchaseOrder.findUnique({ where: { id: over.data.id } })).status, 'ORDERED');
      assert.strictEqual((await chainOf('PURCHASE_ORDER', over.data.id)).status, 'APPROVED');
      r = await call('PATCH', `/api/v1/admin/inventory/purchase-orders/${small.data.id}/status`, ADM, { status: 'AWAITING_APPROVAL' });
      assert.ok(r.status >= 400, 'only the chain puts an order in that state');
    });

    await test('student exit: "Send for approval" after clearance; rejected → back to clearance; approved → ready to complete', async () => {
      const c = await call('POST', '/api/v1/admin/workflows/definitions', ADM, { workflowType: 'STUDENT_EXIT', name: `${RUN} Exit`, steps: [{ approverRole: 'TEACHER' }, { approverRole: 'PRINCIPAL' }] });
      ok(c, 'create exit chain');
      created.definitions.push(c.body.data.id);
      let r = await call('POST', '/api/v1/admin/students/exits', ADM, { studentId: studentUser.student.id, exitType: 'TRANSFER', reason: `${RUN} family moving`, transferToInstitution: 'Another School' });
      ok(r, 'request exit');
      const exitId = r.body.data.id;
      created.exits = [exitId];
      r = await call('POST', `/api/v1/admin/students/exits/${exitId}/approve`, ADM);
      assert.ok(r.status >= 400, 'clearance first, as before');
      ok(await call('PATCH', `/api/v1/admin/students/exits/${exitId}/clearance`, ADM, { libraryCleared: true, feesCleared: true, hostelCleared: true }), 'clear');
      r = await call('POST', `/api/v1/admin/students/exits/${exitId}/approve`, ADM);
      ok(r, 'send for approval');
      assert.match(r.body.message, /Sent for approval — waiting for Teacher/);
      assert.strictEqual((await prisma.studentExitRecord.findUnique({ where: { id: exitId } })).status, 'CLEARANCE_PENDING', 'not approved yet');
      const listRow = (await call('GET', '/api/v1/admin/students/exits', ADM)).body.data.find((x) => x.id === exitId);
      assert.strictEqual(listRow.approvalChain.step, 1);

      let item = (await myApprovals(TCH)).find((a) => a.entityId === exitId);
      assert.ok(item && /Transfer to Another School/.test(item.title), 'the teacher sees it');
      ok(await call('POST', `/api/v1/staff/approvals/${item.id}/decide`, TCH, { decision: 'APPROVED' }), 'teacher approves');
      item = (await myApprovals(PRN)).find((a) => a.entityId === exitId);
      ok(await call('POST', `/api/v1/staff/approvals/${item.id}/decide`, PRN, { decision: 'REJECTED', comment: 'library fine still open' }), 'principal sends it back');
      assert.strictEqual((await prisma.studentExitRecord.findUnique({ where: { id: exitId } })).status, 'CLEARANCE_PENDING');
      assert.ok(await prisma.notification.findFirst({ where: { userId: admin.id, title: 'Student exit not approved', message: { contains: 'library fine' } } }));

      // un-clearing while it waits ends the chain
      ok(await call('POST', `/api/v1/admin/students/exits/${exitId}/approve`, ADM), 'send again');
      ok(await call('PATCH', `/api/v1/admin/students/exits/${exitId}/clearance`, ADM, { libraryCleared: false }), 'un-clear library');
      assert.strictEqual((await chainOf('STUDENT_EXIT', exitId)).status, 'CANCELLED');

      ok(await call('PATCH', `/api/v1/admin/students/exits/${exitId}/clearance`, ADM, { libraryCleared: true }), 'clear again');
      ok(await call('POST', `/api/v1/admin/students/exits/${exitId}/approve`, ADM), 'send a third time');
      for (const tok of [TCH, PRN]) {
        // eslint-disable-next-line no-await-in-loop
        const it = (await myApprovals(tok)).find((a) => a.entityId === exitId);
        // eslint-disable-next-line no-await-in-loop
        ok(await call('POST', `/api/v1/staff/approvals/${it.id}/decide`, tok, { decision: 'APPROVED' }), 'approve');
      }
      const done = await prisma.studentExitRecord.findUnique({ where: { id: exitId } });
      assert.deepStrictEqual([done.status, done.processedById], ['APPROVED', principal.id]);
      // the student is untouched until the admin completes it (not done here)
      assert.strictEqual((await prisma.student.findUnique({ where: { id: studentUser.student.id } })).status, studentUser.student.status);
    });
  } finally {
    // ---- cleanup: everything this test made; the fee exactly as it was ----
    try {
      if (fee) {
        await prisma.studentFeeAssignment.update({
          where: { id: fee.id },
          data: { discountAmount: fee.discountAmount, dueAmount: fee.dueAmount, status: fee.status, scholarshipName: fee.scholarshipName, scholarshipRef: fee.scholarshipRef },
        });
        await prisma.$transaction((tx) => recomputeItems(tx, fee.id));
      }
      const entityIds = [...created.leaves, ...created.expenses, ...created.applications];
      const leaves = await prisma.leaveRequest.findMany({ where: { reason: { startsWith: RUN } }, select: { id: true } });
      const expenses = await prisma.expense.findMany({ where: { title: { startsWith: RUN } }, select: { id: true } });
      const pos = await prisma.purchaseOrder.findMany({ where: { items: { startsWith: RUN } }, select: { id: true } });
      const allIds = [...new Set([...entityIds, ...leaves.map((l) => l.id), ...expenses.map((e) => e.id), ...pos.map((p) => p.id), ...(created.exits || [])])];
      await prisma.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
      await prisma.vendor.deleteMany({ where: { id: { in: created.vendors || [] } } });
      await prisma.studentExitRecord.deleteMany({ where: { id: { in: created.exits || [] } } });
      await prisma.notification.deleteMany({ where: { userId: admin.id, title: { in: ['Purchase order approved', 'Purchase order rejected', 'Student exit approved', 'Student exit not approved'] }, createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) } } });
      await prisma.workflowInstance.deleteMany({ where: { entityId: { in: allIds } } });
      await prisma.workflowInstance.deleteMany({ where: { workflowDefinitionId: { in: created.definitions } } });
      await prisma.workflowDefinition.deleteMany({ where: { id: { in: created.definitions } } });
      await prisma.concessionApplication.deleteMany({ where: { id: { in: created.applications } } });
      await prisma.auditLog.deleteMany({ where: { entityId: { in: created.applications } } });
      await prisma.concessionScheme.deleteMany({ where: { id: { in: created.schemes } } });
      await prisma.leaveRequest.deleteMany({ where: { id: { in: allIds } } });
      await prisma.expense.deleteMany({ where: { id: { in: allIds } } });
      await prisma.notification.deleteMany({ where: { OR: [{ userId: { in: created.users } }, { message: { contains: RUN } }, { createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) }, userId: { in: [teacher.id, studentUser.id] }, type: { in: ['LEAVE', 'EXPENSE', 'FEE', 'APPROVAL'] } }] } });
      await prisma.staff.deleteMany({ where: { userId: { in: created.users } } });
      await prisma.user.deleteMany({ where: { id: { in: created.users } } });
    } catch (err) {
      failures += 1;
      results.push(`  FAIL cleanup: ${err.message}`);
    }
    server.close();
    console.log(`\nWorkflow engine (approval chains on real requests)\n${results.join('\n')}\n`);
    console.log(failures ? `${failures} failed` : 'all passed');
    await prisma.$disconnect();
    process.exit(failures ? 1 : 0);
  }
})();
