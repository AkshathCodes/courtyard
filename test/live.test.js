import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.js';

test('live alerts isolate units, deliver committed changes, and close when membership is removed', async (t) => {
  const call = await fixture(t);
  const app = call.app;
  const origin = await app.listen({ port: 0, host: '127.0.0.1' });
  const path = '/api/alerts/live';
  await call(0, 'GET', path, undefined, 401);
  const streams = [];
  try {
    async function subscribe(id) {
      const login = await app.inject({
        url: '/api/demo',
        method: 'POST',
        headers: { 'x-courtyard': '1' },
        payload: { id },
      });
      const res = await fetch(origin + path, {
        headers: { cookie: 'courtyard=' + login.cookies[0].value },
        signal: AbortSignal.timeout(8000),
      });
      assert.equal(res.status, 200);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      streams.push(reader);
      const first = await reader.read();
      assert.match(first.value, /event: ready/);
      return reader;
    }
    const resident = await subscribe(1),
      neighbor = await subscribe(5),
      desk = await subscribe(3);
    await assert.rejects(
      app.tx(async (db) => {
        await app.notify(db, 1, 1, 'Rolled back', 'gate');
        throw new Error('rollback');
      }),
      /rollback/,
    );
    await call(3, 'POST', '/api/gate/walk-ins', {
      unit_id: 1,
      visitor_name: 'Evelyn',
      purpose: 'Guest',
      pass_type: 'visitor',
    });
    assert.equal((await resident.read()).value, 'data: refresh\n\n');
    assert.match((await desk.read()).value, /event: gate/);
    assert.ok(
      (await call(1, 'GET', '/api/alerts')).some((a) => a.page === 'gate' && a.message.includes('waiting')),
    );
    assert.ok(!(await call(5, 'GET', '/api/alerts')).some((a) => a.page === 'gate'));
    await call(2, 'POST', '/api/members/remove', { id: 5, unit_id: 2 });
    assert.equal((await neighbor.read()).value, 'event: expired\ndata: refresh\n\n');
    assert.equal((await neighbor.read()).done, true);
    await call(2, 'POST', '/api/community/notices', { title: 'Office closed', body: 'Repairs' });
    assert.equal((await resident.read()).value, 'data: refresh\n\n');
    assert.equal((await desk.read()).value, 'data: refresh\n\n');
  } finally {
    for (const reader of streams) await reader.cancel().catch(() => {});
  }
});
