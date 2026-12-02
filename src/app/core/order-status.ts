import { Order } from './orders.service';

export interface OrderStatusLabel {
  label: string;
  tone: 'ok' | 'bad' | 'neutral';
}

/** One customer-friendly status that combines payment and fulfillment. */
export function describeOrderStatus(order: Pick<Order, 'status' | 'fulfillment_status'>): OrderStatusLabel {
  if (order.status === 'cancelled') return { label: 'Cancelled', tone: 'bad' };
  if (order.status === 'pending') return { label: 'Awaiting payment', tone: 'neutral' };
  if (order.fulfillment_status === 'delivered') return { label: 'Delivered', tone: 'ok' };
  if (order.fulfillment_status === 'shipped') return { label: 'Shipped', tone: 'ok' };
  return { label: 'Paid · preparing', tone: 'ok' };
}

export function pillClass(tone: OrderStatusLabel['tone']): string {
  return tone === 'ok' ? 'pill pill--ok' : tone === 'bad' ? 'pill pill--bad' : 'pill';
}
