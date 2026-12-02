import { Router } from 'express';
import { db } from '../db';
import { ApiError } from '../lib/errors';
import { requireAdmin } from '../lib/auth';
import { cancelPendingOrder } from '../lib/order-cancel';
import { loadOrderEmailDetails, sendInBackground, sendOrderShippedEmail } from '../lib/order-emails';
import { loadOrder } from './orders.routes';

export const adminRouter = Router();
adminRouter.use(requireAdmin);

const ORDER_STATUSES = ['pending', 'paid', 'cancelled'];
const FULFILLMENT_STATUSES = ['processing', 'shipped', 'delivered'];

function parseOrderId(value: string): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new ApiError(400, 'Invalid order id.');
  return id;
}

function publicOrder(id: number) {
  const order = loadOrder(id);
  if (!order) throw new ApiError(404, 'Order not found.');
  const { guest_access_token_hash: _tokenHash, ...rest } = order;
  const owner = db
    .prepare('SELECT COALESCE(o.guest_email, u.email) AS email FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = ?')
    .get(id) as { email: string };
  return { ...rest, customer_email: owner.email };
}

adminRouter.get('/orders', (req, res) => {
  const { status } = req.query;
  if (typeof status === 'string' && !ORDER_STATUSES.includes(status)) {
    throw new ApiError(400, 'Unknown order status.');
  }
  const rows = (
    typeof status === 'string'
      ? db.prepare('SELECT id FROM orders WHERE status = ? ORDER BY id DESC').all(status)
      : db.prepare('SELECT id FROM orders ORDER BY id DESC').all()
  ) as { id: number }[];
  res.json(rows.map(({ id }) => publicOrder(id)));
});

adminRouter.get('/orders/:id', (req, res) => {
  res.json(publicOrder(parseOrderId(req.params.id)));
});

adminRouter.patch('/orders/:id/fulfillment', (req, res) => {
  const id = parseOrderId(req.params.id);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const status = body.status;
  if (typeof status !== 'string' || !FULFILLMENT_STATUSES.includes(status)) {
    throw new ApiError(400, 'Choose processing, shipped or delivered.');
  }
  const note = typeof body.trackingNote === 'string' ? body.trackingNote.trim().slice(0, 500) : '';

  const order = loadOrder(id);
  if (!order) throw new ApiError(404, 'Order not found.');
  if (order.status !== 'paid') {
    throw new ApiError(409, 'Only paid orders can be shipped or delivered.');
  }

  const justShipped = status === 'shipped' && order.fulfillment_status !== 'shipped';
  db.prepare(
    `UPDATE orders SET fulfillment_status = @status,
       shipped_at = CASE WHEN @status = 'processing' THEN NULL ELSE COALESCE(shipped_at, datetime('now')) END,
       tracking_note = @note
     WHERE id = @id`,
  ).run({ id, status, note: note || null });

  if (justShipped) {
    const details = loadOrderEmailDetails(id);
    if (details) sendInBackground(sendOrderShippedEmail(details, note || null));
  }
  res.json(publicOrder(id));
});

adminRouter.post('/orders/:id/cancel', (req, res) => {
  const id = parseOrderId(req.params.id);
  if (!loadOrder(id)) throw new ApiError(404, 'Order not found.');
  if (!cancelPendingOrder(id)) {
    throw new ApiError(409, 'Only orders awaiting payment can be cancelled.');
  }
  res.json(publicOrder(id));
});

adminRouter.get('/stats', (_req, res) => {
  const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  res.json({
    products: count('SELECT COUNT(*) AS n FROM products'),
    outOfStock: count('SELECT COUNT(*) AS n FROM products WHERE stock = 0'),
    lowStock: count('SELECT COUNT(*) AS n FROM products WHERE stock > 0 AND stock <= 5'),
    pendingOrders: count("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending'"),
    toShip: count("SELECT COUNT(*) AS n FROM orders WHERE status = 'paid' AND fulfillment_status = 'processing'"),
    subscribers: count('SELECT COUNT(*) AS n FROM subscribers'),
  });
});
