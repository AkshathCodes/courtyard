import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.js';
const window = () => ({
  valid_from: new Date(Date.now() - 1000).toISOString(),
  valid_until: new Date(Date.now() + 3600000).toISOString(),
});

test('resident preapproves visitor and guard audits entry and exit', async (t) => {
  const call = await fixture(t);
  const pass = await call(1, 'POST', '/api/gate/passes', {
    ...window(),
    visitor_name: 'Alex Visitor',
    purpose: 'Visit',
    pass_type: 'visitor',
  });
  assert.equal(pass.status, 'approved');
  const entered = await call(3, 'POST', `/api/gate/passes/${pass.id}/check-in`);
  assert.equal(entered.event.event_type, 'check-in');
  const exited = await call(3, 'POST', `/api/gate/passes/${pass.id}/check-out`);
  assert.equal(exited.event.event_type, 'check-out');
  assert.equal((await call(3, 'GET', '/api/gate/events')).length, 2);
  assert.equal((await call(1, 'GET', '/api/gate/history'))[0].name, 'Alex Visitor');
  assert.deepEqual(await call(5, 'GET', '/api/gate/history'), []);
});

test('resident can cancel an eligible pass but guard and other units cannot', async (t) => {
  const call = await fixture(t);
  const pass = await call(1, 'POST', '/api/gate/passes', {
    ...window(),
    visitor_name: 'Cancel me',
    purpose: 'Visit',
    pass_type: 'visitor',
  });
  await call(3, 'POST', `/api/gate/passes/${pass.id}/cancel`, {}, 403);
  await call(5, 'POST', `/api/gate/passes/${pass.id}/cancel`, {}, 404);
  assert.deepEqual(await call(1, 'POST', `/api/gate/passes/${pass.id}/cancel`, {}), {
    id: pass.id,
    status: 'cancelled',
  });
});

test('guard walk-in awaits resident decision and denial blocks entry', async (t) => {
  const call = await fixture(t);
  const p = await call(3, 'POST', '/api/gate/walk-ins', {
    unit_id: 1,
    visitor_name: 'Walk in',
    purpose: 'Drop by',
    pass_type: 'visitor',
  });
  assert.equal(p.status, 'pending');
  const decided = await call(1, 'POST', `/api/gate/passes/${p.id}/decision`, {
    decision: 'deny',
  });
  assert.equal(decided.status, 'denied');
  await call(3, 'POST', `/api/gate/passes/${p.id}/check-in`, undefined, 400);
});

test('parcel collection and domestic staff pass revoke are unit scoped', async (t) => {
  const call = await fixture(t);
  const parcel = await call(3, 'POST', '/api/gate/parcels', {
    unit_id: 1,
    recipient_name: 'Mira Shah',
    description: 'Box',
  });
  const collected = await call(1, 'POST', `/api/gate/parcels/${parcel.id}/collect`);
  assert.ok(collected.collected_at);
  await call(5, 'POST', `/api/gate/parcels/${parcel.id}/collect`, undefined, 400);
  const staff = await call(1, 'POST', '/api/gate/staff-passes', {
    ...window(),
    staff_name: 'Rina',
    purpose: 'Cleaning',
  });
  assert.equal((await call(1, 'POST', `/api/gate/staff-passes/${staff.id}/revoke`)).status, 'revoked');
});

test('material movement is unit scoped and can be transitioned once', async (t) => {
  const call = await fixture(t);
  const material = await call(1, 'POST', '/api/gate/materials', {
    carrier: 'Moving van',
    description: 'One sofa',
  });
  assert.equal(material.status, 'active');
  assert.equal(
    (await call(1, 'GET', '/api/gate/materials')).some((x) => x.id === material.id),
    true,
  );
  await call(5, 'POST', `/api/gate/materials/${material.id}/revoke`, undefined, 403);
  assert.equal((await call(3, 'POST', `/api/gate/materials/${material.id}/release`)).status, 'released');
  await call(3, 'POST', `/api/gate/materials/${material.id}/release`, undefined, 400);
  const alert = await call.app.db.query(
    "SELECT message FROM alerts WHERE unit_id=1 AND page='gate' ORDER BY id DESC LIMIT 1",
  );
  assert.equal(alert.rows[0].message, 'Material released');
});

test('guard records staff attendance check-in and check-out', async (t) => {
  const call = await fixture(t);
  const passes = await call(1, 'GET', '/api/gate/staff-passes');
  const pass = passes.find((x) => x.staff_name === 'Rina Patel');
  assert.ok(pass);
  assert.equal(
    (await call(3, 'POST', `/api/gate/staff-passes/${pass.id}/check-in`)).event.event_type,
    'check-in',
  );
  assert.equal(
    (await call(3, 'POST', `/api/gate/staff-passes/${pass.id}/check-out`)).event.event_type,
    'check-out',
  );
  assert.equal(
    (await call(1, 'GET', '/api/gate/staff-passes')).find((x) => x.id === pass.id).last_attendance,
    'check-out',
  );
  assert.deepEqual(
    (await call(1, 'GET', `/api/gate/staff-passes/${pass.id}/attendance`)).map((x) => x.event_type),
    ['check-out', 'check-in'],
  );
  await call(5, 'GET', `/api/gate/staff-passes/${pass.id}/attendance`, undefined, 404);
  const alerts = await call.app.db.query(
    "SELECT message FROM alerts WHERE unit_id=1 AND page='gate' AND message LIKE 'Staff %' ORDER BY id",
  );
  assert.deepEqual(
    alerts.rows.map((x) => x.message),
    ['Staff check-in: Rina Patel', 'Staff check-out: Rina Patel'],
  );
});

test('material photos are fetched separately and only by authorized units or gate staff', async (t) => {
  const call = await fixture(t);
  const photo =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR5kAAAAASUVORK5CYII=';
  const item = await call(1, 'POST', '/api/gate/materials', {
    carrier: 'Test mover',
    description: 'Chair',
    photo,
  });
  const entries = await call(1, 'GET', '/api/gate/materials');
  assert.equal(entries[0].has_photo, true);
  assert.equal(entries[0].photo, undefined);
  const url = '/api/gate/materials/' + item.id + '/photo';
  await call(5, 'GET', url, undefined, 404);
  const auth = await call.app.inject({
    method: 'POST',
    url: '/api/demo',
    payload: { id: 3 },
    headers: { 'x-courtyard': '1' },
  });
  const image = await call.app.inject({
    url,
    cookies: { courtyard: auth.cookies[0].value },
  });
  assert.equal(image.headers['content-type'], 'image/png');
  assert.equal(image.rawPayload.toString('base64'), photo.split(',')[1]);
});

test('a visitor code is random, private to the home and the only thing a scan accepts', async (t) => {
  const call = await fixture(t);
  const body = { ...window(), visitor_name: 'Coded guest', purpose: 'Visit', pass_type: 'visitor' };
  const pass = await call(1, 'POST', '/api/gate/passes', body);
  const other = await call(1, 'POST', '/api/gate/passes', body);
  assert.match(pass.code, /^[0-9a-f-]{36}$/);
  assert.notEqual(pass.code, other.code);
  const scan = (id, code) => call(id, 'GET', '/api/gate/passes?code=' + encodeURIComponent(code));
  assert.deepEqual(
    (await scan(3, pass.code)).map((x) => x.id),
    [pass.id],
  );
  for (const guess of [String(pass.id), '', 'x', pass.code.slice(0, -1)])
    assert.deepEqual(await scan(3, guess), [], guess);
  assert.deepEqual(await scan(5, pass.code), []);
  assert.equal((await call(1, 'GET', '/api/gate/passes')).find((x) => x.id === pass.id).code, pass.code);
  for (const id of [2, 3])
    assert.ok(
      (await call(id, 'GET', '/api/gate/passes')).every((x) => !('code' in x)),
      'role ' + id,
    );
  const walkIn = await call(3, 'POST', '/api/gate/walk-ins', { ...body, unit_id: 1 });
  const decided = await call(2, 'POST', `/api/gate/passes/${walkIn.id}/decision`, { decision: 'approve' });
  const entered = await call(3, 'POST', `/api/gate/passes/${pass.id}/check-in`);
  for (const seen of [walkIn, decided, entered.pass]) assert.ok(!('code' in seen));
});

test('open passes stay on the gate lists however many newer records exist', async (t) => {
  const call = await fixture(t);
  const pass = { ...window(), visitor_name: 'Real guest', purpose: 'Visit', pass_type: 'visitor' };
  const helper = { ...window(), staff_name: 'Nurse', purpose: 'Care' };
  const lists = {
    passes: await call(5, 'POST', '/api/gate/passes', pass),
    'staff-passes': await call(5, 'POST', '/api/gate/staff-passes', helper),
    materials: await call(5, 'POST', '/api/gate/materials', { carrier: 'Van', description: 'Sofa' }),
  };
  const onSite = await call(5, 'POST', '/api/gate/staff-passes', helper);
  await call(3, 'POST', `/api/gate/staff-passes/${onSite.id}/check-in`);
  await call(5, 'POST', `/api/gate/staff-passes/${onSite.id}/revoke`);
  await call.app.sql(`
    INSERT INTO gate_passes(site_id,unit_id,created_by,visitor_name,purpose,pass_type,status,valid_from,valid_until,created_at)
      SELECT 1,1,1,'x','x','visitor','cancelled',now(),now()+interval '1 hour',now()+interval '1 minute' FROM generate_series(1,120);
    INSERT INTO gate_staff_passes(site_id,unit_id,created_by,staff_name,purpose,status,valid_from,valid_until)
      SELECT 1,1,1,'x','x','revoked',now(),now()+interval '1 hour' FROM generate_series(1,120);
    INSERT INTO gate_materials(site_id,unit_id,created_by,carrier,description,status,created_at)
      SELECT 1,1,1,'x','x','revoked',now()+interval '1 minute' FROM generate_series(1,120);`);
  for (const [list, item] of Object.entries(lists)) {
    const seen = await call(3, 'GET', '/api/gate/' + list);
    assert.ok(
      seen.some((x) => x.id === item.id),
      list,
    );
    assert.ok(seen.length < 120, list + ' history stays bounded');
    assert.ok(!(await call(1, 'GET', '/api/gate/' + list)).some((x) => x.id === item.id), list);
  }
  assert.ok((await call(3, 'GET', '/api/gate/staff-passes')).some((x) => x.id === onSite.id));
});

test('a home can hold at most 50 open passes of each kind', async (t) => {
  const call = await fixture(t);
  const bodies = {
    passes: { ...window(), visitor_name: 'Guest', purpose: 'Visit', pass_type: 'visitor' },
    'staff-passes': { ...window(), staff_name: 'Helper', purpose: 'Cleaning' },
    materials: { carrier: 'Van', description: 'Sofa' },
  };
  for (const [list, body] of Object.entries(bodies)) {
    const url = '/api/gate/' + list;
    const made = [];
    for (let i = 0; i < 49; i++) made.push(await call(5, 'POST', url, body));
    const race = await Promise.all([1, 2].map(() => call(5, 'POST', url, body, [200, 409])));
    assert.equal(race.filter((r) => r.id).length, 1, list);
    await call(5, 'POST', `${url}/${made[0].id}/${list === 'passes' ? 'cancel' : 'revoke'}`);
    await call(5, 'POST', url, body);
    await call(5, 'POST', url, body, 409);
    await call(1, 'POST', url, body);
  }
});
