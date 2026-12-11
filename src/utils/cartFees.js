export function cartFeePolicy(value) {
  if (value == null) return null;
  const { freeDeliveryThreshold, smallCartFee, deliveryFee } = value;
  if (![freeDeliveryThreshold, smallCartFee, deliveryFee].every((fee) =>
    Number.isFinite(fee) && fee > 0)) throw new Error('Invalid delivery charges.');
  return { freeDeliveryThreshold, smallCartFee, deliveryFee };
}

export function cartFeeQuote(policy, subtotal, discount = 0) {
  if (!policy) return null;
  const netPaise = Math.max(0, Math.round((subtotal - discount) * 100));
  const remainingPaise = Math.max(0, Math.round(policy.freeDeliveryThreshold * 100) - netPaise);
  const smallCartFee = remainingPaise ? policy.smallCartFee : 0;
  const deliveryFee = remainingPaise ? policy.deliveryFee : 0;
  return {
    smallCartFee, deliveryFee, remaining: remainingPaise / 100,
    totalPaise: netPaise + Math.round((smallCartFee + deliveryFee) * 100),
  };
}
