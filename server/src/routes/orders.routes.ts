import crypto from 'crypto';
import { Router } from 'express';
import { db } from '../db';
import { ApiError } from '../lib/errors';
import { requireEmail, requireString } from '../lib/validate';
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

ordersRouter.post('/', optionalAuth, (req, res) => {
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

  const resolvedItems = items.map((item) => {
    if (!item.sku || !Number.isInteger(item.qty) || item.qty <= 0) {
      throw new ApiError(400, 'Invalid cart item.');
    }
    const product = db
      .prepare('SELECT sku, name, price, price_rwf AS priceRwf FROM products WHERE sku = ?')
      .get(item.sku) as ProductRow | undefined;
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
    return { sku: product.sku, name: product.name, price, qty: item.qty };
  });

  const { subtotal, shippingFee, total } = orderTotals(resolvedItems, currency);
  const guestAccessToken = req.user ? null : crypto.randomBytes(32).toString('hex');

  const insertOrder = db.prepare(`
    INSERT INTO orders (
      user_id, guest_email, guest_access_token_hash, currency, status, subtotal, shipping_fee, total,
      shipping_name, shipping_address, shipping_city, shipping_postal, shipping_country
    ) VALUES (@userId, @guestEmail, @guestAccessTokenHash, @currency, 'pending', @subtotal, @shippingFee, @total, @shippingName, @shippingAddress, @shippingCity, @shippingPostal, @shippingCountry)
  `);
  const insertItem = db.prepare(`
    INSERT INTO order_items (order_id, sku, name, price, qty) VALUES (@orderId, @sku, @name, @price, @qty)
  `);

  const orderId = db.transaction(() => {
    reserveStock(resolvedItems);
    const { lastInsertRowid } = insertOrder.run({
      userId: req.user?.id ?? null,
      guestEmail: req.user ? null : requireEmail({ email: guestEmail }),
      guestAccessTokenHash: guestAccessToken ? hashGuestOrderToken(guestAccessToken) : null,
      currency,
      subtotal,
      shippingFee,
      total,
      shippingName,
      shippingAddress,
      shippingCity,
      shippingPostal,
      shippingCountry,
    });
    for (const item of resolvedItems) {
      insertItem.run({ orderId: Number(lastInsertRowid), ...item });
    }
    return Number(lastInsertRowid);
  })();

  const createdOrder = loadOrder(orderId);
  if (!createdOrder) throw new ApiError(500, 'The order could not be loaded after creation.');
  const { guest_access_token_hash: _tokenHash, ...safeOrder } = createdOrder;
  res.status(201).json({ ...safeOrder, ...(guestAccessToken ? { guestAccessToken } : {}) });
});

/** Lets anyone with the order number and the email it was placed with look up its status. */
ordersRouter.post('/track', (req, res) => {
  const orderId = Number(req.body?.orderId);
  const email = requireEmail(req.body ?? {});
  if (!Number.isSafeInteger(orderId) || orderId <= 0) {
    throw new ApiError(400, 'Enter a valid order number.');
  }
  const owner = db
    .prepare(
      'SELECT COALESCE(o.guest_email, u.email) AS email FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = ?',
    )
    .get(orderId) as { email: string } | undefined;
  const order = owner?.email.toLowerCase() === email ? loadOrder(orderId) : null;
  if (!order) throw new ApiError(404, 'We could not find an order matching those details.');
  const { guest_access_token_hash: _tokenHash, user_id: _userId, ...safeOrder } = order;
  res.json(safeOrder);
});

ordersRouter.get('/', requireAuth, (req, res) => {
  const ids = db
    .prepare('SELECT id FROM orders WHERE user_id = ? ORDER BY id DESC')
    .all(req.user!.id) as { id: number }[];
  const orders = ids.map(({ id }) => {
    const { guest_access_token_hash: _tokenHash, ...order } = loadOrder(id)!;
    return order;
  });
  res.json(orders);
});

ordersRouter.get('/:id', optionalAuth, (req, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isInteger(orderId)) {
    throw new ApiError(400, 'Invalid order id.');
  }
  const order = loadOrder(orderId);
  if (!order) {
    throw new ApiError(404, 'Order not found.');
  }
  assertOrderAccess(req, order);

  const { guest_access_token_hash: _tokenHash, ...safeOrder } = order;
  res.json(safeOrder);
});

ordersRouter.post('/:id/cancel', optionalAuth, (req, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isSafeInteger(orderId) || orderId <= 0) {
    throw new ApiError(400, 'Invalid order id.');
  }
  const order = loadOrder(orderId);
  if (!order) throw new ApiError(404, 'Order not found.');
  assertOrderAccess(req, order);
  if (!cancelPendingOrder(orderId)) {
    throw new ApiError(409, 'Only orders awaiting payment can be cancelled.');
  }
  const { guest_access_token_hash: _tokenHash, ...safeOrder } = loadOrder(orderId)!;
  res.json(safeOrder);
});

export function loadOrder(orderId: number) {
  const order = db
    .prepare(
      `SELECT id, user_id, guest_email, guest_access_token_hash, currency, status, subtotal, shipping_fee, total,
        shipping_name, shipping_address, shipping_city, shipping_postal, shipping_country, created_at, fulfillment_status, shipped_at, tracking_note,
        (SELECT status FROM payment_attempts WHERE order_id = orders.id ORDER BY id DESC LIMIT 1) AS payment_status
       FROM orders WHERE id = ?`,
    )
    .get(orderId) as
    | {
        id: number;
        user_id: number | null;
        guest_email: string | null;
        guest_access_token_hash: string | null;
        currency: 'USD' | 'RWF';
        status: string;
        subtotal: number;
        shipping_fee: number;
        total: number;
        shipping_name: string;
        shipping_address: string;
        shipping_city: string;
        shipping_postal: string;
        shipping_country: string;
        created_at: string;
        fulfillment_status: 'processing' | 'shipped' | 'delivered';
        shipped_at: string | null;
        tracking_note: string | null;
        payment_status: 'pending' | 'successful' | 'failed' | null;
      }
    | undefined;
  if (!order) return null;
  const items = db
    .prepare('SELECT sku, name, price, qty FROM order_items WHERE order_id = ?')
    .all(orderId);
  return { ...order, items };
}
