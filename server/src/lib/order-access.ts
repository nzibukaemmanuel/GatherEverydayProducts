import crypto from 'crypto';
import { Request } from 'express';
import { db } from '../db';
import { ApiError } from './errors';

export interface OrderAccessRecord {
  id: number;
  user_id: number | null;
  guest_email: string | null;
  guest_access_token_hash: string | null;
  currency: 'USD' | 'RWF';
  status: 'pending' | 'paid' | 'cancelled';
  total: number;
  shipping_name: string;
  customer_email: string | null;
}

export function hashGuestOrderToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function findOrderAccessRecord(orderId: number): OrderAccessRecord | undefined {
  return db
    .prepare(
      `SELECT o.id, o.user_id, o.guest_email, o.guest_access_token_hash, o.currency, o.status, o.total,
        o.shipping_name, COALESCE(o.guest_email, u.email) AS customer_email
       FROM orders o LEFT JOIN users u ON u.id = o.user_id
       WHERE o.id = ?`,
    )
    .get(orderId) as OrderAccessRecord | undefined;
}

export function assertOrderAccess(
  req: Request,
  order: Pick<OrderAccessRecord, 'user_id' | 'guest_access_token_hash'>,
): void {
  if (order.user_id !== null) {
    if (req.user?.id !== order.user_id) {
      throw new ApiError(404, 'Order not found.');
    }
    return;
  }

  const guestAccessToken = req.get('X-Guest-Order-Token');
  if (
    !guestAccessToken ||
    !order.guest_access_token_hash ||
    hashGuestOrderToken(guestAccessToken) !== order.guest_access_token_hash
  ) {
    throw new ApiError(404, 'Order not found.');
  }
}
