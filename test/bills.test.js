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
  const result = await call(1, 'POST', `/api/bills/${bill.id}/pay`, { amount_cents: 700 });
  assert.equal(result.status, 'succeeded');
  const receipt = await call(1, 'GET', `/api/bills/${bill.id}/receipt`);
  assert.equal(receipt.paid_cents, 700);
  assert.equal(receipt.payments[0].amount_cents, 700);
  await call(5, 'GET', `/api/bills/${bill.id}`, undefined, 404);
});
