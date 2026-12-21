import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.js';
import { reminders } from '../api/reminders.js';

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
    {
      title: 'Fake image',
      category: 'Building',
      description: 'x',
      photo: 'data:image/png;base64,eA==',
    },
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
  await call(4, 'POST', `/api/help/${ticket}/status`, {
    status: 'in_progress',
  });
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
  await call(4, 'POST', `/api/services/${order.id}/status`, {
    status: 'confirmed',
  });
  await call(4, 'POST', `/api/services/${order.id}/status`, {
    status: 'completed',
  });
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

test('urgent tickets expose half-SLA clocks, policies are role scoped, and escalation resets on reopen', async (t) => {
  const call = await fixture(t);
  await call(1, 'GET', '/api/help/policies', undefined, 403);
  const policy = await call(2, 'POST', '/api/help/policies', {
    category: 'Plumbing',
    hours: [1, 4, 24],
  });
  assert.deepEqual(policy.hours, [1, 4, 24]);
  await call(2, 'POST', '/api/help/policies', { category: 'Invalid', hours: [4, 2] }, 400);
  const made = await call(1, 'POST', '/api/help', {
    title: 'Urgent leak',
    category: 'Plumbing',
    description: 'Water is leaking.',
    urgent: true,
  });
  let ticket = await call(1, 'GET', `/api/help/${made.id}`);
  assert.equal(ticket.urgent, true);
  assert.equal(ticket.escalation_level, 0);
  assert.ok(ticket.next_escalation_at);
  await call.app.db.query("UPDATE help_tickets SET created_at=now()-interval '2 hours' WHERE id=$1", [
    made.id,
  ]);
  await reminders(call.app.db);
  ticket = await call(1, 'GET', `/api/help/${made.id}`);
  assert.equal(ticket.escalation_level, 1);
  assert.equal(ticket.escalated, true);
  await call(4, 'POST', `/api/help/${made.id}/status`, { status: 'resolved' });
  await call(1, 'POST', `/api/help/${made.id}/status`, { status: 'open' });
  ticket = await call(1, 'GET', `/api/help/${made.id}`);
  assert.equal(ticket.escalation_level, 0);
  assert.equal(ticket.escalated, false);
  assert.ok(new Date(ticket.next_escalation_at).getTime() > Date.now());
});

test('single-level policy stops at the last configured level and starts a new cycle on reopen', async (t) => {
  const call = await fixture(t);
  const db = call.app.db;
  await call(2, 'POST', '/api/help/policies', { category: 'Electrical', hours: [1] });
  const item = await call(1, 'POST', '/api/help', {
    category: 'Electrical',
    title: 'Lamp',
    description: 'A flicker',
  });
  const path = '/api/help/' + item.id;
  await db.query("UPDATE help_tickets SET created_at=now()-interval '6 hours' WHERE id=$1", [item.id]);
  await reminders(db);
  await reminders(db);
  let ticket = await call(1, 'GET', path);
  assert.equal(ticket.escalation_level, 1);
  assert.equal(ticket.next_escalation_at, null);
  await call(4, 'POST', path + '/status', { status: 'resolved' });
  await call(1, 'POST', path + '/status', { status: 'open' });
  await db.query("UPDATE help_tickets SET reopened_at=now()-interval '6 hours' WHERE id=$1", [item.id]);
  await reminders(db);
  assert.equal(
    (await call(1, 'GET', '/api/alerts')).filter((a) => a.message.includes('level 1')).length,
    2,
  );
});
