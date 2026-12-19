import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateOrderTotals } from '../src/utils/pricing.js';

test('calculateOrderTotals computes subtotal without coupon', () => {
  const res = calculateOrderTotals({ unitPrice: 1.49, quantity: 2 });
  assert.equal(res.subtotal, 2.98);
  assert.equal(res.couponDiscount, 0);
  assert.equal(res.totalAmount, 2.98);
});

test('calculateOrderTotals applies percentage coupon with max_discount cap', () => {
  const coupon = {
    is_active: true,
    discount_type: 'PERCENTAGE',
    discount_value: 20,
    min_purchase: 2.0,
    max_discount: 1.0,
  };
  const res = calculateOrderTotals({ unitPrice: 5.0, quantity: 2, coupon });
  assert.equal(res.subtotal, 10.0);
  assert.equal(res.couponDiscount, 1.0);
  assert.equal(res.totalAmount, 9.0);
});

test('calculateOrderTotals rejects coupon below min_purchase', () => {
  const coupon = {
    is_active: true,
    discount_type: 'FIXED',
    discount_value: 1.0,
    min_purchase: 5.0,
  };
  assert.throws(() => calculateOrderTotals({ unitPrice: 2.0, quantity: 1, coupon }), /Minimum purchase/);
});
