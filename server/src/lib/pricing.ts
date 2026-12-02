export type Currency = 'USD' | 'RWF';

const SHIPPING_FEE: Record<Currency, number> = { USD: 6, RWF: 9000 };
const FREE_SHIPPING_THRESHOLD: Record<Currency, number> = { USD: 75, RWF: 111000 };

/** Shipping is free once the subtotal reaches the currency's threshold. */
export function shippingFeeFor(subtotal: number, currency: Currency): number {
  return subtotal >= FREE_SHIPPING_THRESHOLD[currency] ? 0 : SHIPPING_FEE[currency];
}

export function orderTotals(
  items: { price: number; qty: number }[],
  currency: Currency,
): { subtotal: number; shippingFee: number; total: number } {
  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const shippingFee = shippingFeeFor(subtotal, currency);
  return { subtotal, shippingFee, total: subtotal + shippingFee };
}
