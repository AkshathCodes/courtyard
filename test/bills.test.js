import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.js';

test('admin can create an itemized unit bill and resident can read it', async (t) => {
  const call = await fixture(t);
  const bill = await call(2, 'POST', '/api/bills/charges', {
    unit_id: 1,
    period: '2026-12',
    due_date: '2027-01-01',
    items: [{ description: 'Water', quantity: 2, unit_cents: 350 }],
  });
  assert.equal(bill.total_cents, 700);
  const read = await call(1, 'GET', `/api/bills/${bill.id}`);
  assert.equal(read.items[0].total_cents, 700);
});

test('demo payment is gated and records receipt history', async (t) => {
  const call = await fixture(t);
  const bill = await call(2, 'POST', '/api/bills/charges', {
    unit_id: 1,
    period: '2026-12',
    due_date: '2027-01-01',
    items: [{ description: 'Dues', quantity: 1, unit_cents: 700 }],
  });
  const result = await call(1, 'POST', `/api/bills/${bill.id}/pay`, {
    amount_cents: 700,
  });
  assert.equal(result.status, 'succeeded');
  const receipt = await call(1, 'GET', `/api/bills/${bill.id}/receipt`);
  assert.equal(receipt.paid_cents, 700);
  assert.equal(receipt.payments[0].amount_cents, 700);
  await call(5, 'GET', `/api/bills/${bill.id}`, undefined, 404);
});

test('manual bank transfer is reconciled before a receipt is available', async (t) => {
  const call = await fixture(t);
  const bill = await call(2, 'POST', '/api/bills/charges', {
    unit_id: 1,
    period: 'transfer-test',
    due_date: '2027-01-01',
    items: [{ description: 'Dues', quantity: 1, unit_cents: 700 }],
  });
  await call(1, 'POST', `/api/bills/${bill.id}/transfer`, {
    reference: 'BANK-123',
    amount_cents: 700,
  });
  await call(1, 'GET', `/api/bills/${bill.id}/receipt`, undefined, 409);
  await call(
    5,
    'POST',
    `/api/bills/${bill.id}/transfer`,
    { reference: 'BANK-foreign', amount_cents: 700 },
    404,
  );
  const transfers = await call(2, 'GET', '/api/bills/transfers');
  await call(2, 'POST', `/api/bills/transfers/${transfers[0].id}/decision`, {
    approve: true,
  });
  const receipt = await call(1, 'GET', `/api/bills/${bill.id}/receipt`);
  assert.equal(receipt.status, 'paid');
});

test('meter baseline and subsequent usage are visible to resident', async (t) => {
  const call = await fixture(t);
  await call(2, 'POST', '/api/bills/meters', {
    unit_id: 1,
    kind: 'water',
    reading: 100,
    rate_cents: 3,
  });
  await call(2, 'POST', '/api/bills/meters', {
    unit_id: 1,
    kind: 'water',
    reading: 110,
  });
  const meters = await call(1, 'GET', '/api/bills/meters');
  assert.equal(meters[0].previous_reading, 100);
  assert.equal(meters[0].consumption, 10);
  await call(5, 'POST', '/api/bills/meters', { unit_id: 1, kind: 'water', reading: 111 }, 403);
});

test('concurrent demo payments cannot overpay a bill', async (t) => {
  const call = await fixture(t);
  const bill = await call(2, 'POST', '/api/bills/charges', {
    unit_id: 1,
    period: 'race-test',
    due_date: '2027-01-01',
    items: [{ description: 'Dues', quantity: 1, unit_cents: 700 }],
  });
  const results = await Promise.allSettled([
    call(1, 'POST', `/api/bills/${bill.id}/pay`, { amount_cents: 500 }),
    call(1, 'POST', `/api/bills/${bill.id}/pay`, { amount_cents: 500 }),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal((await call(1, 'GET', `/api/bills/${bill.id}`)).paid_cents, 500);
});

test('meter rates persist per kind and relate only to the invoice issued for that reading', async (t) => {
  const call = await fixture(t);
  const path = '/api/bills/meters';
  const base = { unit_id: 1, kind: 'gas', reading: 10, rate_cents: 17 };
  await call(4, 'POST', path, base, 403);
  await call(2, 'POST', path, base);
  await call(4, 'POST', path, { unit_id: 1, kind: 'gas', reading: 12 });
  await call(4, 'POST', path, { unit_id: 1, kind: 'gas', reading: 15 });
  const readings = await call(1, 'GET', path);
  assert.equal(readings[2].bill_id, null);
  assert.notEqual(readings[0].bill_id, readings[1].bill_id);
  for (const m of readings.slice(0, 2)) {
    const invoice = await call(1, 'GET', '/api/bills/' + m.bill_id);
    assert.equal(m.rate_cents, 17);
    assert.equal(invoice.total_cents, m.consumption * 17);
  }
  await call(3, 'GET', path, undefined, 403);
  assert.deepEqual(await call(5, 'GET', path), []);
});

test('administrators can review the site ledger but cannot pay for a resident or read another site', async (t) => {
  const call = await fixture(t);
  const ledger = await call(2, 'GET', '/api/bills');
  assert.ok(ledger.some((b) => b.unit === 'A-402'));
  const first = ledger[0];
  await call(2, 'GET', '/api/bills/' + first.id);
  await call(4, 'GET', '/api/bills/' + first.id, undefined, 404);
  await call(2, 'POST', '/api/bills/' + first.id + '/pay', { amount_cents: 1 }, 404);
  const {
    rows: [other],
  } = await call.app.db.query(
    "INSERT INTO bills(unit_id,period,due_date,total_cents) VALUES(3,'other',CURRENT_DATE,500) RETURNING id",
  );
  await call(2, 'GET', '/api/bills/' + other.id, undefined, 404);
  assert.ok(!(await call(2, 'GET', '/api/bills')).some((b) => b.id === other.id));
});
