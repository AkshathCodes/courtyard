import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.js';

test('residents see their own tickets and can create one with a validated photo', async (t) => {
  const call = await fixture(t);
  const before = await call(1, 'GET', '/api/help');
  assert.ok(Array.isArray(before));
  const made = await call(1, 'POST', '/api/help', {
    title: 'Door closer',
    category: 'Building',
    description: 'The lobby door closes too quickly.',
    location: 'Lobby',
  });
  assert.ok(Number.isInteger(made.id));
  const ticket = await call(1, 'GET', `/api/help/${made.id}`);
  assert.equal(ticket.title, 'Door closer');
  assert.deepEqual(ticket.comments, []);
  await call(
    1,
    'POST',
    '/api/help',
    {
      title: 'Bad attachment',
      category: 'Building',
      description: 'x',
      photo: 'data:text/plain;base64,eA==',
    },
    400,
  );
  await call(
    1,
    'POST',
    '/api/help',
    { title: 'Fake image', category: 'Building', description: 'x', photo: 'data:image/png;base64,eA==' },
    400,
  );
  await call(3, 'GET', `/api/help/${made.id}`, undefined, 404);
});

test('ticket status, rating, and site service order workflows enforce roles', async (t) => {
  const call = await fixture(t);
  const ticket = (
    await call(1, 'POST', '/api/help', {
      title: 'Window latch',
      category: 'Repair',
      description: 'Latch is loose.',
    })
  ).id;
  await call(1, 'POST', `/api/help/${ticket}/status`, { status: 'resolved' }, 400);
  await call(4, 'POST', `/api/help/${ticket}/status`, { status: 'in_progress' });
  await call(4, 'POST', `/api/help/${ticket}/status`, { status: 'resolved' });
  await call(1, 'POST', `/api/help/${ticket}/rating`, { rating: 5 });
  const services = await call(1, 'GET', '/api/services');
  assert.ok(Array.isArray(services.providers));
  assert.ok(services.providers.length > 0);
  const order = await call(1, 'POST', '/api/services', {
    provider_id: services.providers[0].id,
    details: 'Please inspect the bathroom sink.',
    scheduled_at: new Date(Date.now() + 86400000).toISOString(),
  });
  await call(4, 'POST', `/api/services/${order.id}/status`, { status: 'confirmed' });
  await call(4, 'POST', `/api/services/${order.id}/status`, { status: 'completed' });
  await call(4, 'POST', `/api/services/${order.id}/status`, { status: 'confirmed' }, 400);
  await call(1, 'POST', `/api/services/${order.id}/status`, { status: 'cancelled' }, 400);
  await call(5, 'GET', `/api/help/${ticket}`, undefined, 404);
});

test('unresolved issues escalate and reminders survive repeated sweeps without duplication', async (t) => {
  const call = await fixture(t);
  const { reminders } = await import('../api/reminders.js');
  const db = call.app.db;
  await db.query("UPDATE help_tickets SET created_at=now()-interval '50 hours' WHERE id=1");
  await db.query('UPDATE bills SET due_date=CURRENT_DATE WHERE unit_id=1');
  await db.query("UPDATE community_events SET starts_at=now()+interval '3 hours'");
  await reminders(db);
  const before = await call(1, 'GET', '/api/alerts');
  await reminders(db);
  assert.deepEqual(await call(1, 'GET', '/api/alerts'), before);
  assert.ok(before.some((a) => a.message.startsWith('Payment reminder')));
  assert.ok(before.some((a) => a.message.startsWith('Upcoming meeting')));
  assert.equal((await call(4, 'GET', '/api/help'))[0].escalated, true);
});
