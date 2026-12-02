import { Router } from 'express';
import { db } from '../db';
import { ApiError } from '../lib/errors';
import { requireAdmin } from '../lib/auth';
import { cancelPendingOrder } from '../lib/order-cancel';
import { loadOrderEmailDetails, sendInBackground, sendOrderShippedEmail } from '../lib/order-emails';
import { parseId } from '../lib/validate';
import { loadOrder, loadOrders } from './orders.routes';

export const adminRouter = Router();
adminRouter.use(requireAdmin);

const ORDER_STATUSES = ['pending', 'paid', 'cancelled'];
const FULFILLMENT_STATUSES = ['processing', 'shipped', 'delivered'];

function requireOrderId(value: string): number {
  const id = parseId(value);
  if (id === null) throw new ApiError(400, 'Invalid order id.');
  return id;
}

async function publicOrders(ids: number[]) {
  const orders = await loadOrders(ids);
  const owners = await db.all<{ id: number; email: string }>(
    `SELECT o.id, COALESCE(o.guest_email, u.email) AS email
     FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = ANY($1::int[])`,
    [ids],
  );
  const emailById = new Map(owners.map((owner) => [owner.id, owner.email]));
  return orders.map(({ guest_access_token_hash: _tokenHash, ...order }) => ({
    ...order,
    customer_email: emailById.get(order.id) ?? null,
  }));
}

async function publicOrder(id: number) {
  const [order] = await publicOrders([id]);
  if (!order) throw new ApiError(404, 'Order not found.');
  return order;
}

adminRouter.get('/orders', async (req, res) => {
  const { status } = req.query;
  if (typeof status === 'string' && !ORDER_STATUSES.includes(status)) {
    throw new ApiError(400, 'Unknown order status.');
  }
  const rows =
    typeof status === 'string'
      ? await db.all<{ id: number }>('SELECT id FROM orders WHERE status = $1 ORDER BY id DESC', [status])
      : await db.all<{ id: number }>('SELECT id FROM orders ORDER BY id DESC');
  res.json(await publicOrders(rows.map((row) => row.id)));
});

adminRouter.get('/orders/:id', async (req, res) => {
  res.json(await publicOrder(requireOrderId(req.params.id)));
});

adminRouter.patch('/orders/:id/fulfillment', async (req, res) => {
  const id = requireOrderId(req.params.id);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const status = body.status;
  if (typeof status !== 'string' || !FULFILLMENT_STATUSES.includes(status)) {
    throw new ApiError(400, 'Choose processing, shipped or delivered.');
  }
  const note = typeof body.trackingNote === 'string' ? body.trackingNote.trim().slice(0, 500) : '';

  const order = await loadOrder(id);
  if (!order) throw new ApiError(404, 'Order not found.');
  if (order.status !== 'paid') {
    throw new ApiError(409, 'Only paid orders can be shipped or delivered.');
  }

  const justShipped = status === 'shipped' && order.fulfillment_status !== 'shipped';
  await db.run(
    `UPDATE orders SET fulfillment_status = $2,
       shipped_at = CASE WHEN $2 = 'processing' THEN NULL ELSE COALESCE(shipped_at, now()) END,
       tracking_note = $3
     WHERE id = $1`,
    [id, status, note || null],
  );

  if (justShipped) {
    const details = await loadOrderEmailDetails(id);
    if (details) sendInBackground(sendOrderShippedEmail(details, note || null));
  }
  res.json(await publicOrder(id));
});

adminRouter.post('/orders/:id/cancel', async (req, res) => {
  const id = requireOrderId(req.params.id);
  if (!(await loadOrder(id))) throw new ApiError(404, 'Order not found.');
  if (!(await cancelPendingOrder(id))) {
    throw new ApiError(409, 'Only orders awaiting payment can be cancelled.');
  }
  res.json(await publicOrder(id));
});

adminRouter.get('/stats', async (_req, res) => {
  const count = async (sql: string) => (await db.get<{ n: number }>(sql))!.n;
  const [products, outOfStock, lowStock, pendingOrders, toShip, subscribers] = await Promise.all([
    count('SELECT COUNT(*)::int AS n FROM products'),
    count('SELECT COUNT(*)::int AS n FROM products WHERE stock = 0'),
    count('SELECT COUNT(*)::int AS n FROM products WHERE stock > 0 AND stock <= 5'),
    count("SELECT COUNT(*)::int AS n FROM orders WHERE status = 'pending'"),
    count("SELECT COUNT(*)::int AS n FROM orders WHERE status = 'paid' AND fulfillment_status = 'processing'"),
    count('SELECT COUNT(*)::int AS n FROM subscribers'),
  ]);
  res.json({ products, outOfStock, lowStock, pendingOrders, toShip, subscribers });
});
