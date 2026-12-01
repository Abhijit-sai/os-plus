import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateOrderTotals } from '../src/features/orders/totals.ts';

const items = [
  { quantity: 2, unitPrice: 499.99, discountAmount: 49.97 },
  { quantity: 1, unitPrice: 50, discountAmount: 0 },
];

test('exclusive GST applies after discounts and a deposit reduces the balance', () => {
  assert.deepEqual(calculateOrderTotals({ items, gstRate: 18, gstTreatment: 'taxable_exclusive', payment: 600 }), {
    subtotal: 1049.98, discountAmount: 49.97, taxableAmount: 1000.01, gstAmount: 180,
    totalAmount: 1180.01, amountPaid: 600, balance: 580.01,
  });
});

test('inclusive GST preserves the total and rounds tax from the rounded taxable amount', () => {
  assert.deepEqual(calculateOrderTotals({ items, gstRate: 18, gstTreatment: 'taxable_inclusive', payment: 0 }), {
    subtotal: 1049.98, discountAmount: 49.97, taxableAmount: 847.47, gstAmount: 152.54,
    totalAmount: 1000.01, amountPaid: 0, balance: 1000.01,
  });
});

test('payment is capped at the untaxed total and discounts cannot produce a negative balance', () => {
  const paid = calculateOrderTotals({ items, gstRate: 18, gstTreatment: 'not_applicable', payment: 2000 });
  assert.equal(paid.amountPaid, 1000.01);
  assert.equal(paid.gstAmount, 0);
  assert.equal(paid.balance, 0);

  const free = calculateOrderTotals({
    items: [{ quantity: 1, unitPrice: 10, discountAmount: 20 }],
    gstRate: 18, gstTreatment: 'taxable_exclusive', payment: 0,
  });
  assert.equal(free.totalAmount, 0);
  assert.equal(free.balance, 0);
});
