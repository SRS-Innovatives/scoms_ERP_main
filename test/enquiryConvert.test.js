/**
 * Enquiries → "Convert to application" (IntituteAdmin enquiryController + services/admissionPipeline.js):
 * converting creates the admission application and links it; CONVERTED can no longer be picked by hand
 * (it used to mark an enquiry converted with no application behind it); such old rows can still be
 * converted; a look-alike application is reported before converting.
 * Uses the demo school; everything it creates is removed.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { generateAccessToken } = require('../shared');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};
const RUN = `EQ${Date.now().toString(36).toUpperCase()}`;

(async () => {
  const app = require('../server/app');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, token, body) => {
    const r = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const admin = await prisma.user.findFirst({ where: { institutionId: inst.id, role: 'INSTITUTE_ADMIN', status: 'ACTIVE' } });
  const ADM = generateAccessToken({ id: admin.id, email: admin.email, role: admin.role, institutionId: admin.institutionId });
  const enquiryIds = [];
  const newEnquiry = async (studentName, phone, extra = {}) => {
    const r = await call('POST', '/api/v1/admin/enquiries', ADM, { studentName: `${studentName} ${RUN}`, parentName: 'Ravi', phone, email: 'ravi@example.com', classAppliedFor: 'Class 5', notes: `${RUN} walked in`, ...extra });
    assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    enquiryIds.push(r.body.data.id);
    return r.body.data;
  };

  try {
    await test('converting creates the application with the enquiry\'s details, links it, and shows its number in the list', async () => {
      const e = await newEnquiry('Kavya', '+91 98765 11111');
      const r = await call('POST', `/api/v1/admin/admissions/enquiries/${e.id}/convert`, ADM);
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      const a = r.body.data;
      assert.deepStrictEqual([a.studentFirstName, a.parentName, a.parentPhone, a.classAppliedFor, a.status, a.enquiryId], ['Kavya', 'Ravi', '+91 98765 11111', 'Class 5', 'UNDER_REVIEW', e.id]);
      const row = (await call('GET', '/api/v1/admin/enquiries', ADM)).body.data.find((x) => x.id === e.id);
      assert.strictEqual(row.status, 'CONVERTED');
      assert.strictEqual(row.application.applicationNumber, a.applicationNumber);
      // converting again returns the same application, not a second one
      const again = await call('POST', `/api/v1/admin/admissions/enquiries/${e.id}/convert`, ADM);
      assert.strictEqual(again.status, 200);
      assert.strictEqual(again.body.data.id, a.id);
      assert.match(again.body.message, /Already converted/);
    });

    await test('CONVERTED cannot be picked by hand; a converted enquiry\'s status is not changed from the list', async () => {
      const e = await newEnquiry('Rohan', '9876522222');
      let r = await call('PATCH', `/api/v1/admin/enquiries/${e.id}`, ADM, { status: 'CONVERTED' });
      assert.strictEqual(r.status, 400);
      assert.match(r.body.message, /Convert to application/);
      ok(await call('PATCH', `/api/v1/admin/enquiries/${e.id}`, ADM, { status: 'CONTACTED' }), 'other statuses still work');
      await call('POST', `/api/v1/admin/admissions/enquiries/${e.id}/convert`, ADM);
      r = await call('PATCH', `/api/v1/admin/enquiries/${e.id}`, ADM, { status: 'NEW' });
      assert.strictEqual(r.status, 400);
      ok(await call('PATCH', `/api/v1/admin/enquiries/${e.id}`, ADM, { notes: 'still editable' }), 'notes still editable');
    });

    await test('an enquiry marked CONVERTED by hand before (no application) can be converted now', async () => {
      const e = await newEnquiry('Isha', '9876533333');
      await prisma.enquiry.update({ where: { id: e.id }, data: { status: 'CONVERTED' } }); // the old way
      const row = (await call('GET', '/api/v1/admin/enquiries', ADM)).body.data.find((x) => x.id === e.id);
      assert.strictEqual(row.application, null);
      const r = await call('POST', `/api/v1/admin/admissions/enquiries/${e.id}/convert`, ADM);
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      assert.strictEqual((await prisma.enquiry.findUnique({ where: { id: e.id } })).convertedApplicationId, r.body.data.id);
    });

    await test('possible duplicates: same parent phone (any format) and student first name', async () => {
      const first = await newEnquiry('Meena', '98765 44444');
      const made = (await call('POST', `/api/v1/admin/admissions/enquiries/${first.id}/convert`, ADM)).body.data;
      const second = await newEnquiry('Meena', '+919876544444');
      let d = (await call('GET', `/api/v1/admin/admissions/enquiries/${second.id}/duplicates`, ADM)).body.data;
      assert.deepStrictEqual(d.map((x) => x.applicationNumber), [made.applicationNumber]);
      // its own application is never its duplicate
      d = (await call('GET', `/api/v1/admin/admissions/enquiries/${first.id}/duplicates`, ADM)).body.data;
      assert.deepStrictEqual(d, []);
      // a sibling (same phone, other name) is not flagged
      const sibling = await newEnquiry('Arjun', '9876544444');
      d = (await call('GET', `/api/v1/admin/admissions/enquiries/${sibling.id}/duplicates`, ADM)).body.data;
      assert.deepStrictEqual(d, []);
    });

    await test('another school cannot convert or look at this school\'s enquiry', async () => {
      const other = await prisma.user.findFirst({ where: { role: 'INSTITUTE_ADMIN', status: 'ACTIVE', institutionId: { not: inst.id } } });
      if (!other) return; // single-school database
      const OTHER = generateAccessToken({ id: other.id, email: other.email, role: other.role, institutionId: other.institutionId });
      const e = await newEnquiry('Neha', '9876555555');
      assert.strictEqual((await call('POST', `/api/v1/admin/admissions/enquiries/${e.id}/convert`, OTHER)).status >= 400, true);
      assert.strictEqual((await call('GET', `/api/v1/admin/admissions/enquiries/${e.id}/duplicates`, OTHER)).status >= 400, true);
    });
  } finally {
    try {
      const enquiries = await prisma.enquiry.findMany({ where: { id: { in: enquiryIds } }, select: { convertedApplicationId: true } });
      const appIds = enquiries.map((e) => e.convertedApplicationId).filter(Boolean);
      const apps = await prisma.preAdmissionApplication.findMany({ where: { OR: [{ id: { in: appIds } }, { enquiryId: { in: enquiryIds } }] }, select: { id: true } });
      const allApps = apps.map((a) => a.id);
      await prisma.admissionStageLog?.deleteMany?.({ where: { OR: [{ enquiryId: { in: enquiryIds } }, { applicationId: { in: allApps } }] } }).catch(() => {});
      await prisma.preAdmissionApplication.deleteMany({ where: { id: { in: allApps } } });
      await prisma.enquiry.deleteMany({ where: { id: { in: enquiryIds } } });
    } catch (err) {
      failures += 1;
      results.push(`  FAIL cleanup: ${err.message}`);
    }
    server.close();
    console.log(`\nEnquiry → admission application\n${results.join('\n')}\n`);
    console.log(failures ? `${failures} failed` : 'all passed');
    await prisma.$disconnect();
    process.exit(failures ? 1 : 0);
  }

  function ok(r, what) { assert.ok(r.status >= 200 && r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.body.message || r.body)}`); }
})();
