import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.js';

test('residents see site amenities and hourly UTC availability', async (t) => {
  const call = await fixture(t);
  const data = await call(1, 'GET', '/api/amenities?date=2099-06-15');
  assert.ok(data.length >= 3);
  assert.ok(
    data.every((a) => a.slots.every((s) => Number.isInteger(s.hour) && typeof s.available === 'boolean')),
  );
  assert.equal((await call(5, 'GET', '/api/amenities?date=2099-06-15')).length, data.length);
});

test('booking rejects invalid dates and hours and allows cancellation to free a slot', async (t) => {
  const call = await fixture(t);
  const amenities = await call(1, 'GET', '/api/amenities?date=2099-06-15');
  const a = amenities.find((x) => x.name === 'Pool');
  await call(1, 'POST', '/api/bookings', { amenity_id: a.id, date: '2099-02-31', hour: 9 }, 400);
  await call(1, 'POST', '/api/bookings', { amenity_id: a.id, date: '2099-06-15', hour: 22 }, 400);
  const first = await call(1, 'POST', '/api/bookings', {
    amenity_id: a.id,
    date: '2099-06-15',
    hour: 9,
  });
  await call(5, 'POST', '/api/bookings', { amenity_id: a.id, date: '2099-06-15', hour: 9 }, 409);
  await call(1, 'POST', `/api/bookings/${first.id}/cancel`, {});
  assert.ok(
    (
      await call(5, 'POST', '/api/bookings', {
        amenity_id: a.id,
        date: '2099-06-15',
        hour: 9,
      })
    ).id,
  );
});

test('approval holds a slot, decline frees it, and approved fee creates one itemized bill', async (t) => {
  const call = await fixture(t);
  const amenity = await call(2, 'POST', '/api/amenities', {
    name: 'Paid Studio',
    description: 'Staff approved',
    open_hour: 8,
    close_hour: 18,
    requires_approval: true,
    fee_cents: 275,
  });
  const pending = await call(1, 'POST', '/api/bookings', {
    amenity_id: amenity.id,
    date: '2099-08-12',
    hour: 10,
  });
  assert.equal(pending.status, 'pending');
  await call(5, 'POST', '/api/bookings', { amenity_id: amenity.id, date: '2099-08-12', hour: 10 }, 409);
  await call(2, 'POST', `/api/bookings/${pending.id}/decision`, {
    approve: false,
  });
  const approved = await call(1, 'POST', '/api/bookings', {
    amenity_id: amenity.id,
    date: '2099-08-12',
    hour: 10,
  });
  assert.equal(approved.status, 'pending');
  const decision = await call(2, 'POST', `/api/bookings/${approved.id}/decision`, { approve: true });
  assert.equal(decision.status, 'booked');
  assert.ok(decision.bill_id);
  await call(1, 'POST', `/api/bookings/${approved.id}/cancel`, {}, 409);
  const bills = await call(1, 'GET', '/api/bills');
  const bill = bills.find((item) => item.id === decision.bill_id);
  assert.equal(bill.total_cents, 275);
  const detail = await call(1, 'GET', `/api/bills/${decision.bill_id}`);
  assert.equal(detail.items[0].total_cents, 275);
  await call(2, 'POST', `/api/bookings/${approved.id}/decision`, { approve: true }, 409);
});

test('concurrent requests cannot reserve the same facility slot twice', async (t) => {
  const call = await fixture(t);
  const requests = await Promise.allSettled(
    [1, 5].map((user) =>
      call(user, 'POST', '/api/bookings', {
        amenity_id: 1,
        date: '2099-07-20',
        hour: 11,
      }),
    ),
  );
  assert.equal(requests.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(requests.filter((result) => result.status === 'rejected').length, 1);
});

test('duration blocks overlapping hours and a weekly series is all-or-nothing', async (t) => {
  const call = await fixture(t);
  const amenity = await call(2, 'POST', '/api/amenities', {
    name: 'Weekly Studio',
    open_hour: 8,
    close_hour: 18,
    fee_cents: 125,
  });
  const blocker = await call(5, 'POST', '/api/bookings', {
    amenity_id: amenity.id,
    date: '2099-09-15',
    hour: 12,
  });
  assert.equal(blocker.status, 'booked');
  await call(
    1,
    'POST',
    '/api/bookings',
    {
      amenity_id: amenity.id,
      date: '2099-09-01',
      hour: 11,
      duration: 2,
      weeks: 3,
    },
    409,
  );
  const rows = await call(1, 'GET', '/api/bookings');
  assert.ok(!rows.some((row) => row.name === 'Weekly Studio' && row.date === '2099-09-01'));
  const series = await call(1, 'POST', '/api/bookings', {
    amenity_id: amenity.id,
    date: '2099-10-01',
    hour: 9,
    duration: 2,
    weeks: 3,
    comment: 'Setup chairs',
  });
  assert.equal(series.count, 3);
  const occurrences = (await call(1, 'GET', '/api/bookings')).filter(
    (row) => row.name === 'Weekly Studio' && row.comment === 'Setup chairs',
  );
  assert.equal(occurrences.length, 3);
  assert.ok(occurrences.every((row) => row.duration === 2 && row.fee_cents === 250));
  const bill = await call(1, 'GET', `/api/bills/${series.bill_id}`);
  assert.equal(bill.total_cents, 250);
  assert.equal(bill.items[0].quantity, 2);
  assert.equal(bill.items[0].total_cents, 250);
});

test('concurrent overlapping reservations serialize on the amenity', async (t) => {
  const call = await fixture(t);
  const requests = await Promise.allSettled(
    [1, 5].map((user) =>
      call(user, 'POST', '/api/bookings', {
        amenity_id: 1,
        date: '2099-10-20',
        hour: user === 1 ? 10 : 11,
        duration: 2,
      }),
    ),
  );
  assert.equal(requests.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(requests.filter((result) => result.status === 'rejected').length, 1);
});

test('amenity creation is admin only and bookings are private to their owner', async (t) => {
  const call = await fixture(t);
  await call(1, 'POST', '/api/amenities', { name: 'Private test', open_hour: 8, close_hour: 9 }, 403);
  const b = await call(1, 'POST', '/api/bookings', {
    amenity_id: 1,
    date: '2099-06-15',
    hour: 10,
  });
  assert.ok((await call(1, 'GET', '/api/bookings')).some((row) => row.id === b.id));
  assert.ok(!(await call(5, 'GET', '/api/bookings')).some((row) => row.id === b.id));
});

test('vehicle ownership, gate movement locking and bus alerts are enforced', async (t) => {
  const call = await fixture(t);
  const vehicle = await call(1, 'POST', '/api/vehicles', {
    plate: 'TEST-123',
    model: 'Demo Sedan',
  });
  await call(2, 'POST', `/api/vehicles/${vehicle.id}/approve`);
  await call(5, 'POST', `/api/vehicles/${vehicle.id}/lock`, { locked: true }, 404);
  await call(3, 'POST', `/api/vehicles/${vehicle.id}/move`, {
    direction: 'in',
  });
  await call(1, 'POST', `/api/vehicles/${vehicle.id}/lock`, { locked: true });
  await call(3, 'POST', `/api/vehicles/${vehicle.id}/move`, { direction: 'out' }, 409);
  assert.equal((await call(1, 'GET', '/api/vehicles')).find((v) => v.id === vehicle.id).history.length, 1);
  await call(1, 'POST', '/api/bus', { unit_id: 1, direction: 'pickup' }, 403);
  await call(4, 'POST', '/api/vehicles', { plate: 'STAFF-1', model: 'Restricted' }, 403);
  await call(4, 'GET', '/api/bookings', {}, 403);
  await call(3, 'POST', '/api/bus', { unit_id: 1, direction: 'pickup' });
});

test('a plate has no effect until an administrator approves it', async (t) => {
  const call = await fixture(t);
  const claim = (id, plate) => call(id, 'POST', '/api/vehicles', { plate, model: 'Sedan' });
  const act = (id, vehicle, action, body, expected) =>
    call(id, 'POST', `/api/vehicles/${vehicle.id}/${action}`, body, expected);
  const squat = await claim(5, 'MIRA 1');
  await act(5, squat, 'lock', { locked: true }, 409);
  await act(3, squat, 'move', { direction: 'in' }, 409);
  for (const id of [1, 3, 5]) await act(id, squat, 'approve', {}, 403);

  const real = await claim(1, 'MIRA 1');
  await call(1, 'POST', '/api/vehicles', { plate: 'mira 1', model: 'Sedan' }, 409);
  assert.equal((await call(1, 'GET', '/api/vehicles')).find((v) => v.id === real.id).approved, false);
  await act(2, real, 'approve');
  await act(2, real, 'approve', {}, 404);
  assert.equal((await call(3, 'GET', '/api/vehicles?plate=MIRA1'))[0].id, real.id);
  await act(1, real, 'lock', { locked: true });
  await act(2, squat, 'approve', {}, 409);
  await act(2, await claim(5, 'MIRA-1'), 'approve', {}, 409);
});

test('an administrator can remove any vehicle on their site only', async (t) => {
  const call = await fixture(t);
  const vehicle = await call(5, 'POST', '/api/vehicles', { plate: 'GONE-1', model: 'Sedan' });
  const url = `/api/vehicles/${vehicle.id}/remove`;
  await call(1, 'POST', url, {}, 404);
  await call(3, 'POST', url, {}, 403);
  const { rows } = await call.app.db.query(
    "INSERT INTO resident_vehicles(site_id,unit_id,owner_id,plate,model) VALUES(2,3,1,'LAKE-1','Van') RETURNING id",
  );
  await call(2, 'POST', `/api/vehicles/${rows[0].id}/remove`, {}, 404);
  await call(2, 'POST', `/api/vehicles/${rows[0].id}/approve`, {}, 404);
  await call(2, 'POST', url);
  assert.ok(!(await call(3, 'GET', '/api/vehicles')).some((v) => v.id === vehicle.id));
});

test('vehicles registered before approval existed stay approved after an upgrade', async (t) => {
  const { install } = await import('../api/amenities.js');
  const call = await fixture(t);
  await call.app.sql(`DROP TABLE resident_vehicles;
    CREATE TABLE resident_vehicles (id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, site_id integer NOT NULL, unit_id integer NOT NULL, owner_id integer NOT NULL, plate text NOT NULL, model text NOT NULL, locked boolean NOT NULL DEFAULT false, UNIQUE(site_id,plate));
    INSERT INTO resident_vehicles(site_id,unit_id,owner_id,plate,model) VALUES(1,1,1,'OLD-1','Sedan');`);
  const routes = { get() {}, post() {} };
  for (let i = 0; i < 2; i++) await install({ ...routes, sql: call.app.sql });
  assert.equal((await call(1, 'GET', '/api/vehicles'))[0].approved, true);
  const claim = await call(5, 'POST', '/api/vehicles', { plate: 'OLD-1', model: 'Sedan' });
  assert.equal((await call(5, 'GET', '/api/vehicles')).find((v) => v.id === claim.id).approved, false);
});

test('instant paid reservations bill once and pending holds appear unavailable', async (t) => {
  const call = await fixture(t);
  for (const requires_approval of [true, false]) {
    const a = await call(2, 'POST', '/api/amenities', {
      name: 'Room ' + requires_approval,
      open_hour: 9,
      close_hour: 10,
      requires_approval,
      fee_cents: 450,
    });
    const b = await call(1, 'POST', '/api/bookings', {
      amenity_id: a.id,
      date: '2099-12-15',
      hour: 9,
    });
    const rooms = await call(5, 'GET', '/api/amenities?date=2099-12-15');
    assert.equal(rooms.find((v) => v.id === a.id).slots[0].available, false);
    if (requires_approval) await call(1, 'POST', '/api/bookings/' + b.id + '/cancel', {});
    else {
      const invoice = await call(1, 'GET', '/api/bills/' + b.bill_id);
      assert.equal(invoice.total_cents, 450);
      await call(1, 'POST', '/api/bookings/' + b.id + '/cancel', {}, 409);
    }
  }
});
