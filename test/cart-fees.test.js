import test from 'node:test';
import assert from 'node:assert/strict';
import { cartFeePolicy, cartFeeQuote } from '../src/utils/cartFees.js';

test('fee quotes match checkout, including coupons and exact threshold', () => {
  const policy = cartFeePolicy({ freeDeliveryThreshold: 149, smallCartFee: 10, deliveryFee: 20 });
  assert.deepEqual(cartFeeQuote(policy, 80), { remaining: 69, smallCartFee: 10, deliveryFee: 20, totalPaise: 11000 });
  assert.deepEqual(cartFeeQuote(policy, 149), { remaining: 0, smallCartFee: 0, deliveryFee: 0, totalPaise: 14900 });
  assert.equal(cartFeeQuote(policy, 150, 1.01).totalPaise, 17899);
  assert.equal(cartFeeQuote(cartFeePolicy(undefined), 139), null);
});
