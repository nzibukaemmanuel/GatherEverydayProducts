import crypto from 'node:crypto';
import { Router } from 'express';
import { db, isUniqueViolation, transaction as runTransaction } from '../db';
import { ApiError } from '../lib/errors';
import { assertOrderAccess, findOrderAccessRecord } from '../lib/order-access';
import { optionalAuth } from '../lib/auth';
import { loadOrderEmailDetails, sendInBackground, sendOrderPaidEmail } from '../lib/order-emails';
import { parseId } from '../lib/validate';

export const paymentsRouter = Router();

const PAYPACK_BASE_URL = 'https://payments.paypack.rw/api';

type PaymentStatus = 'pending' | 'successful' | 'failed';

interface PaymentAttempt {
  id: number;
  order_id: number;
  reference: string;
  checkout_url: string | null;
  currency: 'USD' | 'RWF';
  amount: number;
  status: PaymentStatus;
  provider_transaction_id: string | null;
}

interface PaypackTransaction {
  ref: string;
  status: string;
  amount: number | string;
}

const ATTEMPT_COLUMNS =
  'id, order_id, reference, checkout_url, currency, amount, status, provider_transaction_id';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function requireCredentials(): { clientId: string; clientSecret: string } {
  const clientId = process.env.PAYPACK_CLIENT_ID;
  const clientSecret = process.env.PAYPACK_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new ApiError(503, 'Paypack payments are not configured on the server.');
  }
  return { clientId, clientSecret };
}

/** Accepts 07XXXXXXXX, 2507XXXXXXXX or +2507XXXXXXXX and returns the 07XXXXXXXX form. */
function normalizeRwandaPhone(value: unknown): string {
  const digits = typeof value === 'string' ? value.replace(/[\s-]/g, '') : '';
  const local = digits.replace(/^(\+?250)/, '0');
  if (!/^07[2389]\d{7}$/.test(local)) {
    throw new ApiError(400, 'Enter a valid MTN or Airtel mobile money number, e.g. 0788123456.');
  }
  return local;
}

let cachedToken: { value: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.value;

  const { clientId, clientSecret } = requireCredentials();
  const response = await fetch(`${PAYPACK_BASE_URL}/auth/agents/authorize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret }),
  }).catch((error: unknown) => {
    console.error('Paypack authorization failed to reach the provider.', error);
    throw new ApiError(502, 'Paypack is temporarily unavailable. Please try again.');
  });

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !isRecord(payload) || typeof payload.access !== 'string') {
    console.error(`Paypack rejected authorization (${response.status}).`);
    throw new ApiError(502, 'Paypack could not authorize the payment request.');
  }

  // Access tokens are short-lived; refresh well before they could expire.
  cachedToken = { value: payload.access, expiresAt: Date.now() + 4 * 60 * 1000 };
  return payload.access;
}

async function callPaypack(
  path: string,
  method: 'GET' | 'POST',
  body?: unknown,
): Promise<Record<string, unknown>> {
  const token = await getAccessToken();
  const response = await fetch(`${PAYPACK_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch((error: unknown) => {
    console.error('Paypack request failed to reach the provider.', error);
    throw new ApiError(502, 'Paypack is temporarily unavailable. Please try again.');
  });

  const payload: unknown = await response.json().catch(() => null);
  if (response.status === 401) cachedToken = null;
  if (!response.ok || !isRecord(payload)) {
    console.error(`Paypack rejected an API request (${response.status}).`);
    throw new ApiError(502, 'Paypack could not process the payment request.');
  }
  return payload;
}

async function getAttempt(reference: string): Promise<PaymentAttempt | undefined> {
  return db.get<PaymentAttempt>(
    `SELECT ${ATTEMPT_COLUMNS} FROM payment_attempts WHERE reference = $1 AND provider = 'paypack'`,
    [reference],
  );
}

async function verifyProviderTransaction(reference: string): Promise<PaypackTransaction> {
  const data = await callPaypack(`/transactions/find/${encodeURIComponent(reference)}`, 'GET');
  if (
    typeof data.ref !== 'string' ||
    typeof data.status !== 'string' ||
    (typeof data.amount !== 'number' && typeof data.amount !== 'string')
  ) {
    throw new ApiError(502, 'Paypack returned incomplete transaction details.');
  }
  return { ref: data.ref, status: data.status, amount: data.amount };
}

async function applyVerifiedTransaction(
  attempt: PaymentAttempt,
  providerTransaction: PaypackTransaction,
): Promise<PaymentStatus> {
  if (providerTransaction.ref !== attempt.reference) {
    throw new ApiError(400, 'The payment reference does not match this order.');
  }

  const { status, paidOrderId } = await runTransaction(
    async (tx): Promise<{ status: PaymentStatus; paidOrderId: number | null }> => {
      // The row lock makes a webhook and a customer poll for the same payment take turns.
      const currentAttempt = await tx.get<PaymentAttempt>(
        `SELECT ${ATTEMPT_COLUMNS} FROM payment_attempts
         WHERE reference = $1 AND provider = 'paypack' FOR UPDATE`,
        [attempt.reference],
      );
      if (!currentAttempt) throw new ApiError(404, 'Payment attempt not found.');
      if (currentAttempt.status !== 'pending') {
        return { status: currentAttempt.status, paidOrderId: null };
      }

      const order = await findOrderAccessRecord(currentAttempt.order_id);
      if (!order) throw new ApiError(404, 'Order not found.');
      if (order.currency !== currentAttempt.currency || order.total !== currentAttempt.amount) {
        throw new ApiError(409, 'The order amount or currency no longer matches the payment.');
      }
      if (Number(providerTransaction.amount) !== order.total) {
        throw new ApiError(400, 'The verified payment amount does not match this order.');
      }

      if (providerTransaction.status === 'successful') {
        if (order.status !== 'pending') return { status: currentAttempt.status, paidOrderId: null };

        const attemptUpdate = await tx.run(
          `UPDATE payment_attempts
           SET status = 'successful', provider_transaction_id = $1, updated_at = now()
           WHERE id = $2 AND status = 'pending'`,
          [providerTransaction.ref, currentAttempt.id],
        );
        if (attemptUpdate !== 1) {
          return { status: (await getAttempt(attempt.reference))?.status ?? 'pending', paidOrderId: null };
        }

        const orderUpdate = await tx.run(
          `UPDATE orders SET status = 'paid'
           WHERE id = $1 AND status = 'pending' AND currency = $2 AND total = $3`,
          [order.id, order.currency, order.total],
        );
        if (orderUpdate !== 1) {
          throw new ApiError(409, 'The order changed before the payment could be confirmed.');
        }
        return { status: 'successful', paidOrderId: order.id };
      }

      if (providerTransaction.status === 'failed') {
        await tx.run(
          `UPDATE payment_attempts
           SET status = 'failed', provider_transaction_id = $1, updated_at = now()
           WHERE id = $2 AND status = 'pending'`,
          [providerTransaction.ref, currentAttempt.id],
        );
        return { status: 'failed', paidOrderId: null };
      }

      return { status: 'pending', paidOrderId: null };
    },
  );

  // Only after the payment is safely committed: email the customer, without blocking the response.
  if (paidOrderId !== null) {
    void loadOrderEmailDetails(paidOrderId)
      .then((details) => {
        if (details) sendInBackground(sendOrderPaidEmail(details));
      })
      .catch((error: unknown) => console.error('[email] could not prepare order confirmation', error));
  }
  return status;
}

paymentsRouter.post('/orders/:id/checkout', optionalAuth, async (req, res) => {
  const orderId = parseId(req.params.id);
  if (orderId === null) {
    throw new ApiError(400, 'Invalid order id.');
  }

  const order = await findOrderAccessRecord(orderId);
  if (!order) throw new ApiError(404, 'Order not found.');
  assertOrderAccess(req, order);
  if (order.status !== 'pending') {
    throw new ApiError(409, 'Only pending orders can be paid.');
  }
  if (order.currency !== 'RWF') {
    throw new ApiError(400, 'Mobile money payments with Paypack are only available in RWF.');
  }

  const phone = normalizeRwandaPhone((req.body as { phone?: unknown } | undefined)?.phone);

  // A prompt is already waiting on the customer's phone: reuse it instead of charging twice.
  const existingAttempt = await db.get<PaymentAttempt>(
    `SELECT ${ATTEMPT_COLUMNS}
     FROM payment_attempts
     WHERE order_id = $1 AND provider = 'paypack' AND status = 'pending'
     ORDER BY id DESC LIMIT 1`,
    [orderId],
  );
  if (existingAttempt) {
    if (existingAttempt.reference.startsWith('init-')) {
      throw new ApiError(409, 'Payment is already being initialized. Please retry shortly.');
    }
    res.json({ reference: existingAttempt.reference });
    return;
  }

  requireCredentials();
  // Paypack assigns the real reference; use a placeholder until the request succeeds.
  const placeholder = `init-${orderId}-${crypto.randomUUID()}`;
  let attemptId: number;
  try {
    const inserted = await db.get<{ id: number }>(
      `INSERT INTO payment_attempts (order_id, provider, reference, currency, amount)
       VALUES ($1, 'paypack', $2, $3, $4) RETURNING id`,
      [orderId, placeholder, order.currency, order.total],
    );
    attemptId = inserted!.id;
  } catch (error) {
    // The one-pending-attempt-per-order index caught a concurrent request.
    if (isUniqueViolation(error)) {
      throw new ApiError(409, 'Payment is already being initialized. Please retry shortly.');
    }
    throw error;
  }

  try {
    const data = await callPaypack('/transactions/cashin', 'POST', {
      amount: order.total,
      number: phone,
    });
    if (typeof data.ref !== 'string' || !data.ref) {
      throw new ApiError(502, 'Paypack did not return a payment reference.');
    }

    await db.run(`UPDATE payment_attempts SET reference = $1, updated_at = now() WHERE id = $2`, [
      data.ref,
      attemptId,
    ]);
    res.status(201).json({ reference: data.ref });
  } catch (error) {
    await db.run(`UPDATE payment_attempts SET status = 'failed', updated_at = now() WHERE id = $1`, [
      attemptId,
    ]);
    throw error;
  }
});

paymentsRouter.post('/paypack/verify', optionalAuth, async (req, res) => {
  const { reference } = req.body as { reference?: unknown };
  if (typeof reference !== 'string' || !reference.trim()) {
    throw new ApiError(400, 'A payment reference is required.');
  }

  const attempt = await getAttempt(reference);
  if (!attempt) throw new ApiError(404, 'Payment attempt not found.');
  const order = await findOrderAccessRecord(attempt.order_id);
  if (!order) throw new ApiError(404, 'Order not found.');
  assertOrderAccess(req, order);

  let paymentStatus: PaymentStatus = attempt.status;
  if (attempt.status === 'pending') {
    const providerTransaction = await verifyProviderTransaction(attempt.reference);
    paymentStatus = await applyVerifiedTransaction(attempt, providerTransaction);
  }

  const updatedOrder = await findOrderAccessRecord(attempt.order_id);
  if (!updatedOrder) throw new ApiError(404, 'Order not found.');
  res.json({
    orderId: updatedOrder.id,
    orderStatus: updatedOrder.status,
    paymentStatus,
  });
});

// The webhook body is never trusted: it only tells us which reference to re-check with Paypack.
paymentsRouter.post('/paypack/webhook', async (req, res) => {
  const body: unknown = req.body;
  const data = isRecord(body) && isRecord(body.data) ? body.data : null;
  if (!data || typeof data.ref !== 'string') {
    res.sendStatus(200);
    return;
  }

  const attempt = await getAttempt(data.ref);
  if (attempt?.status === 'pending') {
    const providerTransaction = await verifyProviderTransaction(attempt.reference);
    await applyVerifiedTransaction(attempt, providerTransaction);
  }
  res.sendStatus(200);
});
