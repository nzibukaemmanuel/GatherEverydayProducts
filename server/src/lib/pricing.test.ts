import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { orderTotals, shippingFeeFor } from './pricing';

describe('shippingFeeFor', () => {
  it('charges shipping below the free threshold', () => {
    assert.equal(shippingFeeFor(74.99, 'USD'), 6);
    assert.equal(shippingFeeFor(110999, 'RWF'), 9000);
  });

  it('is free at or above the threshold', () => {
    assert.equal(shippingFeeFor(75, 'USD'), 0);
    assert.equal(shippingFeeFor(111000, 'RWF'), 0);
  });
});

describe('orderTotals', () => {
  it('adds up lines and shipping', () => {
    const totals = orderTotals([{ price: 24, qty: 2 }, { price: 19, qty: 1 }], 'USD');
    assert.deepEqual(totals, { subtotal: 67, shippingFee: 6, total: 73 });
  });

  it('waives shipping on large RWF orders', () => {
    const totals = orderTotals([{ price: 142000, qty: 1 }], 'RWF');
    assert.deepEqual(totals, { subtotal: 142000, shippingFee: 0, total: 142000 });
  });
});
