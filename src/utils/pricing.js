/**
 * Server-side order pricing & coupon calculation.
 * Never trust frontend-submitted prices or totals.
 */
export function calculateOrderTotals({ unitPrice, quantity = 1, coupon = null }) {
  const qty = Math.max(1, parseInt(quantity, 10) || 1);
  const price = Number(unitPrice);
  if (!Number.isFinite(price) || price < 0) {
    throw new Error('Invalid product unit price');
  }

  const subtotal = Number((price * qty).toFixed(2));
  let couponDiscount = 0;

  if (coupon && coupon.is_active) {
    const now = new Date();
    if (coupon.start_date && new Date(coupon.start_date) > now) {
      throw new Error('Coupon is not active yet');
    }
    if (coupon.end_date && new Date(coupon.end_date) < now) {
      throw new Error('Coupon has expired');
    }
    if (coupon.usage_limit && coupon.used_count >= coupon.usage_limit) {
      throw new Error('Coupon usage limit reached');
    }
    if (subtotal < Number(coupon.min_purchase || 0)) {
      throw new Error(`Minimum purchase of $${coupon.min_purchase} required for this coupon`);
    }

    if (coupon.discount_type === 'PERCENTAGE') {
      couponDiscount = (subtotal * Number(coupon.discount_value)) / 100;
      if (coupon.max_discount) {
        couponDiscount = Math.min(couponDiscount, Number(coupon.max_discount));
      }
    } else if (coupon.discount_type === 'FIXED') {
      couponDiscount = Number(coupon.discount_value);
    }

    couponDiscount = Number(Math.min(subtotal, Math.max(0, couponDiscount)).toFixed(2));
  }

  const totalAmount = Number(Math.max(0, subtotal - couponDiscount).toFixed(2));

  return {
    quantity: qty,
    unitPrice: price,
    subtotal,
    couponDiscount,
    totalAmount,
  };
}
