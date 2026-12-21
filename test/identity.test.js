import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.js';
import { build } from '../app.js';
import { provision } from '../api/identity.js';
import Stripe from 'stripe';

test('private site, household and session boundaries', async (t) => {
  const call = await fixture(t);
  await call(0, 'GET', '/api/household', undefined, 401);
  await call(1, 'POST', '/api/switch', { unit_id: 2 }, 403);
  await call(1, 'POST', '/api/invite', { unit_id: 1, role: 'admin', email: 'new@example.test' }, 403);
  await call(1, 'POST', '/api/listing', { listed: false });
  assert.ok(!(await call(5, 'GET', '/api/household')).directory.some((x) => x.name === 'Mira Shah'));
  await call(1, 'POST', '/api/switch', { unit_id: 3 });
  assert.equal((await call(1, 'GET', '/api/session')).user.site, 'Lakeview');
  for (const path of ['alerts', 'community/notices', 'gate/parcels', 'bills', 'vehicles', 'help'])
    assert.deepEqual(await call(1, 'GET', '/api/' + path), []);
  await call(1, 'GET', '/api/bills/1', undefined, 404);
  await call(1, 'GET', '/api/help/1', undefined, 404);
  await call(2, 'POST', '/api/invite', { unit_id: 3, role: 'guard', email: 'new@example.test' }, 404);
  const denied = await call.app.inject({ method: 'POST', url: '/api/demo', payload: { id: 1 } });
  assert.equal(denied.statusCode, 403);
});

test('new installation, invitation, replay rejection, login, logout and revocation', async (t) => {
  const app = await build({ testing: true });
  t.after(() => app.close());
  const post = async (route, payload, cookie) =>
    app.inject({
      method: 'POST',
      url: '/api/' + route,
      headers: { 'x-courtyard': '1' },
      cookies: cookie ? { courtyard: cookie } : {},
      payload,
    });
  const email = 'manager@example.test',
    password = 'a local test passphrase';
  const code = await provision(app, 'Juniper', '101', email);
  const admin = await post('register', { email, name: 'Manager', password, code });
  assert.equal(admin.statusCode, 200, admin.body);
  const key = admin.cookies[0].value;
  assert.equal(admin.cookies[0].httpOnly, true);
  const resident = { name: 'Resident', email: 'resident@example.test', password };
  const inv = await post('invite', { email: resident.email, role: 'resident', unit_id: 1 }, key);
  resident.code = inv.json().code;
  const first = await post('register', resident);
  assert.equal(first.statusCode, 200, first.body);
  assert.equal((await post('register', resident)).statusCode, 400);
  await post('logout', {}, first.cookies[0].value);
  const who = async (value) =>
    (await app.inject({ url: '/api/session', cookies: { courtyard: value } })).json().user;
  assert.equal(await who(first.cookies[0].value), null);
  const login = await post('login', resident);
  const user = await who(login.cookies[0].value);
  assert.equal(user.role, 'resident');
  assert.equal((await post('members/remove', { id: user.id, unit_id: 1 }, key)).statusCode, 200);
  assert.equal(await who(login.cookies[0].value), null);
  assert.equal((await post('demo', { id: 1 })).statusCode, 404);
});

test('concurrent demo retries settle once and produce one receipt', async (t) => {
  const call = await fixture(t);
  const b = (await call(1, 'GET', '/api/bills')).find((b) => b.status === 'due');
  const res = await Promise.all(
    [1, 2].map(() =>
      call(1, 'POST', '/api/bills/' + b.id + '/pay', { amount_cents: b.total_cents }, [200, 400]),
    ),
  );
  assert.equal(res.filter((r) => r.status === 'succeeded').length, 1);
  const receipt = await call(1, 'GET', '/api/bills/' + b.id + '/receipt');
  assert.equal(receipt.payments.length, 1);
  assert.equal(receipt.total_cents, receipt.paid_cents);
  await call(1, 'POST', '/api/bills/' + b.id + '/checkout', {}, 403);
});

test('signed Stripe test events require matching paid USD amount and are idempotent', async (t) => {
  const app = await build({ testing: true });
  t.after(() => app.close());
  const secret = 'local-test-only';
  process.env.STRIPE_SECRET_KEY = 'test-only';
  process.env.STRIPE_WEBHOOK_SECRET = secret;
  await provision(app, 'Juniper', '101', 'ops@example.test');
  await app.db.query(
    "INSERT INTO bills(unit_id,period,due_date,total_cents) VALUES(1,'May',CURRENT_DATE,4500)",
  );
  await app.db.query(
    "INSERT INTO bill_payments(bill_id,amount_cents,status,method,reference) VALUES(1,4500,'pending','stripe','session_1')",
  );
  const send = async (change = {}, valid = true, type = 'checkout.session.completed') => {
    const payload = JSON.stringify({
      type,
      data: {
        object: {
          id: 'session_1',
          amount_total: 4500,
          currency: 'usd',
          payment_status: 'paid',
          metadata: { bill_id: '1' },
          ...change,
        },
      },
    });
    const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
    return app.inject({
      method: 'POST',
      url: '/api/bills/webhook',
      headers: { 'content-type': 'application/json', 'stripe-signature': valid ? signature : 'bad' },
      payload,
    });
  };
  assert.equal((await send({}, false)).statusCode, 400);
  for (const wrong of [{ amount_total: 1 }, { currency: 'eur' }, { payment_status: 'unpaid' }])
    assert.equal((await send(wrong)).statusCode, 200);
  const balance = async () => (await app.db.query('SELECT paid_cents FROM bills')).rows[0].paid_cents;
  assert.equal(await balance(), 0);
  assert.equal((await send()).statusCode, 200);
  assert.equal((await send()).statusCode, 200);
  assert.equal(await balance(), 4500);
  await app.db.query(
    "INSERT INTO bills(unit_id,period,due_date,total_cents) VALUES(1,'June',CURRENT_DATE,4500)",
  );
  await app.db.query(
    "INSERT INTO bill_payments(bill_id,amount_cents,status,method,reference) VALUES(2,4500,'pending','stripe','session_2')",
  );
  const expired = {
    id: 'session_2',
    metadata: { bill_id: '2' },
    payment_status: 'unpaid',
    status: 'expired',
  };
  const expire = (fields) => send(fields, true, 'checkout.session.expired');
  await expire({ ...expired, metadata: { bill_id: '1' } });
  await expire({ ...expired, id: 'session_1', metadata: { bill_id: '1' } });
  const states = async () =>
    (await app.db.query('SELECT status FROM bill_payments ORDER BY id')).rows.map((p) => p.status);
  assert.deepEqual(await states(), ['succeeded', 'pending']);
  await expire(expired);
  await expire(expired);
  assert.deepEqual(await states(), ['succeeded', 'expired']);
});

test('desk search and cross-unit management keep site boundaries', async (t) => {
  const call = await fixture(t);
  const admin = await call(2, 'GET', '/api/household');
  assert.ok(admin.members.some((m) => m.id === 5 && m.unit_id === 2));
  assert.ok(!admin.members.some((m) => m.unit_id === 3));
  assert.equal((await call(3, 'GET', '/api/vehicles?plate=DEMO')).length, 1);
  assert.equal((await call(3, 'GET', '/api/vehicles?plate=INVALID')).length, 0);
  assert.equal((await call(5, 'GET', '/api/vehicles?plate=DEMO')).length, 0);
  const visit = await call(3, 'POST', '/api/gate/walk-ins', {
    unit_id: 2,
    visitor_name: 'Nico',
    purpose: 'Drop off',
    pass_type: 'visitor',
  });
  const path = '/api/gate/passes?id=' + visit.id;
  assert.equal((await call(3, 'GET', path)).length, 1);
  assert.equal((await call(1, 'GET', path)).length, 0);
  await call(2, 'POST', '/api/members/remove', { id: 5, unit_id: 2 });
  await call(5, 'GET', '/api/household', undefined, 401);
});
