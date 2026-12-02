import { db } from '../db';
import { sendMail } from './mailer';

export interface OrderEmailDetails {
  orderId: number;
  name: string;
  email: string;
  currency: 'USD' | 'RWF';
  total: number;
  items: { name: string; qty: number }[];
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function money(amount: number, currency: 'USD' | 'RWF'): string {
  return currency === 'RWF' ? `RWF ${amount.toLocaleString('en-US')}` : `$${amount.toFixed(2)}`;
}

function itemLines(order: OrderEmailDetails): { text: string; html: string } {
  return {
    text: order.items.map((item) => `  ${item.qty} x ${item.name}`).join('\n'),
    html: `<ul>${order.items.map((item) => `<li>${item.qty} × ${escapeHtml(item.name)}</li>`).join('')}</ul>`,
  };
}

/** Looks up what an order email needs. Returns null if the order has nobody to email. */
export async function loadOrderEmailDetails(orderId: number): Promise<OrderEmailDetails | null> {
  const order = await db.get<{
    id: number;
    currency: 'USD' | 'RWF';
    total: number;
    name: string;
    email: string | null;
  }>(
    `SELECT o.id, o.currency, o.total, o.shipping_name AS name, COALESCE(o.guest_email, u.email) AS email
     FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = $1`,
    [orderId],
  );
  if (!order?.email) return null;
  const items = await db.all<{ name: string; qty: number }>(
    'SELECT name, qty FROM order_items WHERE order_id = $1',
    [orderId],
  );
  return { orderId: order.id, name: order.name, email: order.email, currency: order.currency, total: order.total, items };
}

export async function sendOrderPaidEmail(order: OrderEmailDetails): Promise<void> {
  const lines = itemLines(order);
  const total = money(order.total, order.currency);
  await sendMail(
    order.email,
    `Your Gather order #${order.orderId} is confirmed`,
    `Hi ${order.name},\n\nThanks for your order! We received your payment of ${total}.\n\n${lines.text}\n\nWe'll email you again when it ships.`,
    `<p>Hi ${escapeHtml(order.name)},</p><p>Thanks for your order! We received your payment of <strong>${total}</strong>.</p><p>Order #${order.orderId}</p>${lines.html}<p>We'll email you again when it ships.</p>`,
  );
}

export async function sendOrderShippedEmail(order: OrderEmailDetails, trackingNote: string | null): Promise<void> {
  const lines = itemLines(order);
  const note = trackingNote ? `\n\nShipping note: ${trackingNote}` : '';
  await sendMail(
    order.email,
    `Your Gather order #${order.orderId} has shipped`,
    `Hi ${order.name},\n\nGood news - order #${order.orderId} is on its way.\n\n${lines.text}${note}`,
    `<p>Hi ${escapeHtml(order.name)},</p><p>Good news — order #${order.orderId} is on its way.</p>${lines.html}${trackingNote ? `<p>Shipping note: ${escapeHtml(trackingNote)}</p>` : ''}`,
  );
}

/** Email failures must never break checkout or fulfilment, so log and move on. */
export function sendInBackground(task: Promise<void>): void {
  task.catch((error: unknown) => console.error('[email] failed to send', error));
}
