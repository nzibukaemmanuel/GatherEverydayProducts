import crypto from 'node:crypto';
import { Router } from 'express';
import { db, transaction } from '../db';
import { ApiError } from '../lib/errors';
import { parseId, requireEmail, requireString } from '../lib/validate';
import { optionalAuth, requireAuth } from '../lib/auth';
import { assertOrderAccess, hashGuestOrderToken } from '../lib/order-access';
import { cancelPendingOrder } from '../lib/order-cancel';
import { orderTotals } from '../lib/pricing';
import { reserveStock } from '../lib/stock';

export const ordersRouter = Router();

interface OrderItemInput {
  sku: string;
  qty: number;
}

interface ProductRow {
  sku: string;
  name: string;
  price: number;
  priceRwf: number | null;
}

ordersRouter.post('/', optionalAuth, async (req, res) => {
  const { items, shipping, guestEmail, currency } = req.body as {
    items?: OrderItemInput[];
    shipping?: Record<string, unknown>;
    guestEmail?: string;
    currency?: string;
  };
  if (currency !== 'USD' && currency !== 'RWF') {
    throw new ApiError(400, 'Choose USD or RWF for your order.');
  }

  if (!Array.isArray(items) || items.length === 0) {
    throw new ApiError(400, 'Your cart is empty.');
  }
  if (!shipping) {
    throw new ApiError(400, 'Shipping details are required.');
  }
  if (!req.user && !guestEmail) {
    throw new ApiError(400, 'An email is required for guest checkout.');
  }

  const shippingName = requireString(shipping, 'name');
  const shippingAddress = requireString(shipping, 'address');
  const shippingCity = requireString(shipping, 'city');
  const shippingPostal = requireString(shipping, 'postal');
  const shippingCountry = requireString(shipping, 'country');
  const email = req.user ? null : requireEmail({ email: guestEmail });

  const resolvedItems: { sku: string; name: string; price: number; qty: number }[] = [];
  for (const item of items) {
    if (!item.sku || !Number.isInteger(item.qty) || item.qty <= 0) {
      throw new ApiError(400, 'Invalid cart item.');
    }
    const product = await db.get<ProductRow>(
      'SELECT sku, name, price, price_rwf AS "priceRwf" FROM products WHERE sku = $1',
      [item.sku],
    );
    if (!product) {
      throw new ApiError(400, `Unknown product: ${item.sku}`);
    }
    const price = currency === 'RWF' ? product.priceRwf : product.price;
    if (
      price === null ||
      !Number.isFinite(price) ||
      price <= 0 ||
      (currency === 'RWF' && !Number.isSafeInteger(price))
    ) {
      throw new ApiError(400, `A ${currency} price is not configured for ${item.sku}.`);
    }
    resolvedItems.push({ sku: product.sku, name: product.name, price, qty: item.qty });
  }

  const { subtotal, shippingFee, total } = orderTotals(resolvedItems, currency);
  const guestAccessToken = req.user ? null : crypto.randomBytes(32).toString('hex');

  const orderId = await transaction(async (tx) => {
    await reserveStock(tx, resolvedItems);
    const created = await tx.get<{ id: number }>(
      `INSERT INTO orders (
         user_id, guest_email, guest_access_token_hash, currency, status, subtotal, shipping_fee, total,
         shipping_name, shipping_address, shipping_city, shipping_postal, shipping_country
       ) VALUES ($1, $2, $3, $4, 'pending', $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING id`,
      [
        req.user?.id ?? null,
        email,
        guestAccessToken ? hashGuestOrderToken(guestAccessToken) : null,
        currency,
        subtotal,
        shippingFee,
        total,
        shippingName,
        shippingAddress,
        shippingCity,
        shippingPostal,
        shippingCountry,
      ],
    );
    const id = created!.id;
    for (const item of resolvedItems) {
      await tx.run('INSERT INTO order_items (order_id, sku, name, price, qty) VALUES ($1, $2, $3, $4, $5)', [
        id,
        item.sku,
        item.name,
        item.price,
        item.qty,
      ]);
    }
    return id;
  });

  const createdOrder = await loadOrder(orderId);
  if (!createdOrder) throw new ApiError(500, 'The order could not be loaded after creation.');
  const { guest_access_token_hash: _tokenHash, ...safeOrder } = createdOrder;
  res.status(201).json({ ...safeOrder, ...(guestAccessToken ? { guestAccessToken } : {}) });
});

/** Lets anyone with the order number and the email it was placed with look up its status. */
ordersRouter.post('/track', async (req, res) => {
  const orderId = parseId(req.body?.orderId);
  const email = requireEmail(req.body ?? {});
  if (orderId === null) {
    throw new ApiError(400, 'Enter a valid order number.');
  }
  const owner = await db.get<{ email: string }>(
    'SELECT COALESCE(o.guest_email, u.email) AS email FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = $1',
    [orderId],
  );
  const order = owner?.email.toLowerCase() === email ? await loadOrder(orderId) : null;
  if (!order) throw new ApiError(404, 'We could not find an order matching those details.');
  const { guest_access_token_hash: _tokenHash, user_id: _userId, ...safeOrder } = order;
  res.json(safeOrder);
});

ordersRouter.get('/', requireAuth, async (req, res) => {
  const rows = await db.all<{ id: number }>('SELECT id FROM orders WHERE user_id = $1 ORDER BY id DESC', [
    req.user!.id,
  ]);
  const orders = await loadOrders(rows.map((row) => row.id));
  res.json(orders.map(({ guest_access_token_hash: _tokenHash, ...order }) => order));
});

ordersRouter.get('/:id', optionalAuth, async (req, res) => {
  const orderId = parseId(req.params.id);
  if (orderId === null) {
    throw new ApiError(400, 'Invalid order id.');
  }
  const order = await loadOrder(orderId);
  if (!order) {
    throw new ApiError(404, 'Order not found.');
  }
  assertOrderAccess(req, order);

  const { guest_access_token_hash: _tokenHash, ...safeOrder } = order;
  res.json(safeOrder);
});

ordersRouter.post('/:id/cancel', optionalAuth, async (req, res) => {
  const orderId = parseId(req.params.id);
  if (orderId === null) {
    throw new ApiError(400, 'Invalid order id.');
  }
  const order = await loadOrder(orderId);
  if (!order) throw new ApiError(404, 'Order not found.');
  assertOrderAccess(req, order);
  if (!(await cancelPendingOrder(orderId))) {
    throw new ApiError(409, 'Only orders awaiting payment can be cancelled.');
  }
  const { guest_access_token_hash: _tokenHash, ...safeOrder } = (await loadOrder(orderId))!;
  res.json(safeOrder);
});

export interface LoadedOrder {
  id: number;
  user_id: number | null;
  guest_email: string | null;
  guest_access_token_hash: string | null;
  currency: 'USD' | 'RWF';
  status: 'pending' | 'paid' | 'cancelled';
  subtotal: number;
  shipping_fee: number;
  total: number;
  shipping_name: string;
  shipping_address: string;
  shipping_city: string;
  shipping_postal: string;
  shipping_country: string;
  created_at: Date;
  fulfillment_status: 'processing' | 'shipped' | 'delivered';
  shipped_at: Date | null;
  tracking_note: string | null;
  payment_status: 'pending' | 'successful' | 'failed' | null;
  items: { sku: string; name: string; price: number; qty: number }[];
}

/** Loads orders (with their items), in the same order as the ids given. */
export async function loadOrders(ids: number[]): Promise<LoadedOrder[]> {
  if (ids.length === 0) return [];
  const orders = await db.all<Omit<LoadedOrder, 'items'>>(
    `SELECT id, user_id, guest_email, guest_access_token_hash, currency, status, subtotal, shipping_fee, total,
       shipping_name, shipping_address, shipping_city, shipping_postal, shipping_country, created_at,
       fulfillment_status, shipped_at, tracking_note,
       (SELECT status FROM payment_attempts WHERE order_id = orders.id ORDER BY id DESC LIMIT 1) AS payment_status
     FROM orders WHERE id = ANY($1::int[])`,
    [ids],
  );
  const items = await db.all<{ order_id: number; sku: string; name: string; price: number; qty: number }>(
    'SELECT order_id, sku, name, price, qty FROM order_items WHERE order_id = ANY($1::int[]) ORDER BY id',
    [ids],
  );
  const byId = new Map(orders.map((order) => [order.id, { ...order, items: [] as LoadedOrder['items'] }]));
  for (const { order_id, ...item } of items) byId.get(order_id)?.items.push(item);
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export async function loadOrder(orderId: number): Promise<LoadedOrder | null> {
  return (await loadOrders([orderId]))[0] ?? null;
}
