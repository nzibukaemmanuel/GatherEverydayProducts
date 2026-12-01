import crypto from 'crypto';
import { Router } from 'express';
import { db } from '../db';
import { ApiError } from '../lib/errors';
import { assertOrderAccess, findOrderAccessRecord } from '../lib/order-access';
import { optionalAuth } from '../lib/auth';

export const paymentsRouter = Router();

interface PaymentAttempt {
  id: number;
  order_id: number;
  reference: string;
  checkout_url: string | null;
  currency: 'USD' | 'RWF';
  amount: number;
  status: 'pending' | 'successful' | 'failed';
  provider_transaction_id: string | null;
}

interface FlutterwaveTransaction {
  id: number | string;
  tx_ref: string;
  status: string;
  currency: string;
  amount: number | string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function requireSecretKey(): string {
  const key = process.env.FLW_SECRET_KEY;
  if (!key) throw new ApiError(503, 'Flutterwave payments are not configured on the server.');
  return key;
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return (
    leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer)
  );
}

function appUrl(): string {
  const configuredUrl =
    process.env.APP_URL || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:4200');
  if (!configuredUrl) throw new ApiError(500, 'APP_URL must be configured for payment redirects.');

  let url: URL;
  try {
    url = new URL(configuredUrl);
  } catch {
    throw new ApiError(500, 'APP_URL is not a valid URL.');
  }
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
    throw new ApiError(500, 'APP_URL must use HTTPS in production.');
  }
  return url.origin;
}

async function callFlutterwave(
  path: string,
  method: 'GET' | 'POST',
  body?: unknown,
): Promise<unknown> {
  const response = await fetch(`https://api.flutterwave.com/v3${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${requireSecretKey()}`,
      'Content-Type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch((error: unknown) => {
    console.error('Flutterwave request failed to reach the provider.', error);
    throw new ApiError(502, 'Flutterwave is temporarily unavailable. Please try again.');
  });

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    console.error(`Flutterwave returned an unreadable response (${response.status}).`);
    throw new ApiError(502, 'Flutterwave returned an invalid response.');
  }

  if (!response.ok || !isRecord(payload) || payload.status !== 'success') {
    console.error(`Flutterwave rejected an API request (${response.status}).`);
    throw new ApiError(502, 'Flutterwave could not process the payment request.');
  }
  return payload;
}

function getAttempt(reference: string): PaymentAttempt | undefined {
  return db
    .prepare(
      `SELECT id, order_id, reference, checkout_url, currency, amount, status, provider_transaction_id
       FROM payment_attempts WHERE reference = ? AND provider = 'flutterwave'`,
    )
    .get(reference) as PaymentAttempt | undefined;
}

async function verifyProviderTransaction(transactionId: string): Promise<FlutterwaveTransaction> {
  const payload = await callFlutterwave(
    `/transactions/${encodeURIComponent(transactionId)}/verify`,
    'GET',
  );
  if (!isRecord(payload) || !isRecord(payload.data)) {
    throw new ApiError(502, 'Flutterwave returned invalid transaction details.');
  }
  const data = payload.data;
  if (
    (typeof data.id !== 'number' && typeof data.id !== 'string') ||
    typeof data.tx_ref !== 'string' ||
    typeof data.status !== 'string' ||
    typeof data.currency !== 'string' ||
    (typeof data.amount !== 'number' && typeof data.amount !== 'string')
  ) {
    throw new ApiError(502, 'Flutterwave returned incomplete transaction details.');
  }
  return {
    id: data.id,
    tx_ref: data.tx_ref,
    status: data.status,
    currency: data.currency,
    amount: data.amount,
  };
}

function applyVerifiedTransaction(
  attempt: PaymentAttempt,
  transaction: FlutterwaveTransaction,
): 'pending' | 'successful' | 'failed' {
  const providerTransactionId = String(transaction.id);
  if (transaction.tx_ref !== attempt.reference) {
    throw new ApiError(400, 'The payment reference does not match this order.');
  }

  return db.transaction(() => {
    const currentAttempt = getAttempt(attempt.reference);
    if (!currentAttempt) throw new ApiError(404, 'Payment attempt not found.');

    if (currentAttempt.status !== 'pending') {
      if (
        currentAttempt.status === 'successful' &&
        currentAttempt.provider_transaction_id === providerTransactionId
      ) {
        return 'successful';
      }
      return currentAttempt.status;
    }

    const order = findOrderAccessRecord(currentAttempt.order_id);
    if (!order) throw new ApiError(404, 'Order not found.');
    if (order.currency !== currentAttempt.currency || order.total !== currentAttempt.amount) {
      throw new ApiError(409, 'The order amount or currency no longer matches the payment.');
    }
    if (transaction.currency !== order.currency || Number(transaction.amount) !== order.total) {
      throw new ApiError(400, 'The verified payment amount or currency does not match this order.');
    }

    if (transaction.status === 'successful') {
      if (order.status !== 'pending') return currentAttempt.status;

      const attemptUpdate = db
        .prepare(
          `UPDATE payment_attempts
           SET status = 'successful', provider_transaction_id = ?, updated_at = datetime('now')
           WHERE id = ? AND status = 'pending'`,
        )
        .run(providerTransactionId, currentAttempt.id);
      if (attemptUpdate.changes !== 1) {
        const latestAttempt = getAttempt(attempt.reference);
        return latestAttempt?.status ?? 'pending';
      }

      const orderUpdate = db
        .prepare(
          `UPDATE orders SET status = 'paid'
           WHERE id = ? AND status = 'pending' AND currency = ? AND total = ?`,
        )
        .run(order.id, order.currency, order.total);
      if (orderUpdate.changes !== 1) {
        throw new ApiError(409, 'The order changed before the payment could be confirmed.');
      }
      return 'successful';
    }

    if (transaction.status === 'failed') {
      db.prepare(
        `UPDATE payment_attempts
         SET status = 'failed', provider_transaction_id = ?, updated_at = datetime('now')
         WHERE id = ? AND status = 'pending'`,
      ).run(providerTransactionId, currentAttempt.id);
      return 'failed';
    }

    return 'pending';
  })();
}

paymentsRouter.post('/orders/:id/checkout', optionalAuth, async (req, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isSafeInteger(orderId) || orderId <= 0) {
    throw new ApiError(400, 'Invalid order id.');
  }

  const order = findOrderAccessRecord(orderId);
  if (!order) throw new ApiError(404, 'Order not found.');
  assertOrderAccess(req, order);
  if (order.status !== 'pending') {
    throw new ApiError(409, 'Only pending orders can be paid.');
  }

  const existingAttempt = db
    .prepare(
      `SELECT id, order_id, reference, checkout_url, currency, amount, status, provider_transaction_id
       FROM payment_attempts
       WHERE order_id = ? AND provider = 'flutterwave' AND status = 'pending'
       ORDER BY id DESC LIMIT 1`,
    )
    .get(orderId) as PaymentAttempt | undefined;
  if (existingAttempt?.checkout_url) {
    res.json({ checkoutUrl: existingAttempt.checkout_url });
    return;
  }
  if (existingAttempt) {
    throw new ApiError(409, 'Payment checkout is already being initialized. Please retry shortly.');
  }

  requireSecretKey();
  const reference = `gather-${orderId}-${crypto.randomUUID()}`;
  const attempt = db
    .prepare(
      `INSERT INTO payment_attempts (order_id, provider, reference, currency, amount)
       VALUES (?, 'flutterwave', ?, ?, ?)`,
    )
    .run(orderId, reference, order.currency, order.total);

  try {
    const payload = await callFlutterwave('/payments', 'POST', {
      tx_ref: reference,
      amount: String(order.total),
      currency: order.currency,
      redirect_url: `${appUrl()}/order-confirmation/${order.id}`,
      customer: {
        email: order.customer_email,
        name: order.shipping_name,
      },
      customizations: {
        title: 'Gather Goods',
        description: `Order #${order.id}`,
      },
      configurations: {
        session_duration: 30,
        max_retry_attempt: 3,
      },
    });

    if (!isRecord(payload) || !isRecord(payload.data) || typeof payload.data.link !== 'string') {
      throw new ApiError(502, 'Flutterwave did not return a checkout link.');
    }

    db.prepare(
      'UPDATE payment_attempts SET checkout_url = ?, updated_at = datetime(?) WHERE id = ?',
    ).run(payload.data.link, new Date().toISOString(), Number(attempt.lastInsertRowid));
    res.status(201).json({ checkoutUrl: payload.data.link });
  } catch (error) {
    db.prepare(
      `UPDATE payment_attempts SET status = 'failed', updated_at = datetime('now') WHERE id = ?`,
    ).run(Number(attempt.lastInsertRowid));
    throw error;
  }
});

paymentsRouter.post('/flutterwave/verify', optionalAuth, async (req, res) => {
  const { reference, transactionId } = req.body as {
    reference?: unknown;
    transactionId?: unknown;
  };
  if (typeof reference !== 'string' || !reference.trim()) {
    throw new ApiError(400, 'A payment reference is required.');
  }
  if (
    transactionId !== null &&
    transactionId !== undefined &&
    ((typeof transactionId !== 'string' && typeof transactionId !== 'number') ||
      String(transactionId).trim() === '')
  ) {
    throw new ApiError(400, 'Invalid transaction id.');
  }

  const attempt = getAttempt(reference);
  if (!attempt) throw new ApiError(404, 'Payment attempt not found.');
  const order = findOrderAccessRecord(attempt.order_id);
  if (!order) throw new ApiError(404, 'Order not found.');
  assertOrderAccess(req, order);

  let paymentStatus: 'pending' | 'successful' | 'failed' = attempt.status;
  if (attempt.status === 'pending' && transactionId !== null && transactionId !== undefined) {
    const transaction = await verifyProviderTransaction(String(transactionId));
    if (transaction.tx_ref !== attempt.reference) {
      throw new ApiError(400, 'The payment reference does not match this order.');
    }
    if (
      transaction.currency !== attempt.currency ||
      Number(transaction.amount) !== attempt.amount
    ) {
      throw new ApiError(400, 'The verified payment amount or currency does not match this order.');
    }
    if (transaction.status === 'successful' || transaction.status === 'failed') {
      paymentStatus = transaction.status;
    }
  }

  const updatedOrder = findOrderAccessRecord(attempt.order_id);
  if (!updatedOrder) throw new ApiError(404, 'Order not found.');
  res.json({
    orderId: updatedOrder.id,
    orderStatus: updatedOrder.status,
    paymentStatus,
  });
});

paymentsRouter.post('/flutterwave/webhook', async (req, res) => {
  const secretHash = process.env.FLW_SECRET_HASH;
  if (!secretHash) {
    console.error('Flutterwave webhook rejected because FLW_SECRET_HASH is not configured.');
    res.sendStatus(503);
    return;
  }

  const signature = req.get('verif-hash') || '';
  if (!safeEqual(signature, secretHash)) {
    res.sendStatus(401);
    return;
  }

  const body: unknown = req.body;
  const data = isRecord(body) && isRecord(body.data) ? body.data : null;
  if (
    !isRecord(body) ||
    body.event !== 'charge.completed' ||
    !data ||
    (typeof data.id !== 'string' && typeof data.id !== 'number') ||
    typeof data.tx_ref !== 'string'
  ) {
    res.sendStatus(200);
    return;
  }

  const attempt = getAttempt(data.tx_ref);
  if (attempt?.status === 'pending') {
    const transaction = await verifyProviderTransaction(String(data.id));
    if (String(transaction.id) !== String(data.id)) {
      throw new ApiError(400, 'The verified transaction id does not match the webhook event.');
    }
    applyVerifiedTransaction(attempt, transaction);
  }
  res.sendStatus(200);
});
