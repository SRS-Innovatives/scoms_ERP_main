/**
 * One phone, several logins of the same person (scoms-app-backend pushNotifications/service.js registerDevice):
 *   - normally a phone belongs to one login: registering moves it off any other login (as before);
 *   - `shared` (the app keeps a parent's logins for two schools — Switch profile): the phone stays registered for
 *     both, and a notification to both logins reaches the phone once;
 *   - unregistering removes only the caller's own registration.
 * Uses two made-up users in the demo school; everything is removed.
 */
const assert = require('assert');
const prisma = require('../shared/database/client');
const { registerDevice, unregisterDevice } = require('../scoms-app-backend/src/modules/pushNotifications/service');

let failures = 0;
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(`  ok   ${name}`); } catch (err) { failures += 1; results.push(`  FAIL ${name}\n       ${err.stack.split('\n').slice(0, 3).join('\n       ')}`); }
};
const RUN = Date.now().toString(36);
const TOKEN = `test-fcm-${RUN}`;

(async () => {
  const inst = await prisma.institution.findFirst({ where: { code: 'SCH-DELHI-001' }, select: { id: true } });
  const mk = (k) => prisma.user.create({ data: { institutionId: inst.id, email: `push.${k}.${RUN}@example.com`, password: 'x', role: 'PARENT', status: 'ACTIVE' } });
  const [a, b] = [await mk('a'), await mk('b')];
  const owners = async () => (await prisma.deviceToken.findMany({ where: { token: TOKEN }, select: { userId: true } })).map((d) => d.userId).sort();

  try {
    await test('a phone registered for one login moves to the next login that registers it (not shared)', async () => {
      await registerDevice({ userId: a.id, institutionId: inst.id, token: TOKEN, platform: 'ANDROID' });
      await registerDevice({ userId: b.id, institutionId: inst.id, token: TOKEN, platform: 'ANDROID' });
      assert.deepStrictEqual(await owners(), [b.id]);
    });

    await test('shared: the phone stays registered for both logins; registering again changes nothing', async () => {
      await registerDevice({ userId: a.id, institutionId: inst.id, token: TOKEN, platform: 'ANDROID', shared: true });
      await registerDevice({ userId: a.id, institutionId: inst.id, token: TOKEN, platform: 'ANDROID', shared: true });
      assert.deepStrictEqual(await owners(), [a.id, b.id].sort());
    });

    await test('signing one login out removes only its own registration', async () => {
      await unregisterDevice({ userId: a.id, token: TOKEN });
      assert.deepStrictEqual(await owners(), [b.id]);
    });
  } finally {
    await prisma.deviceToken.deleteMany({ where: { token: TOKEN } });
    await prisma.user.deleteMany({ where: { id: { in: [a.id, b.id] } } });
    await prisma.$disconnect();
    console.log(`pushSharedDevice\n${results.join('\n')}`);
    process.exit(failures ? 1 : 0);
  }
})();
