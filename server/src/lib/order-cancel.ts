import { db } from '../db';
import { releaseStock } from './stock';

/** Cancels a pending order and returns its stock. Returns false if the order was no longer pending. */
export function cancelPendingOrder(orderId: number): boolean {
  return db.transaction(() => {
    const result = db
      .prepare(`UPDATE orders SET status = 'cancelled' WHERE id = ? AND status = 'pending'`)
      .run(orderId);
    if (result.changes !== 1) return false;
    db.prepare(
      `UPDATE payment_attempts SET status = 'failed', updated_at = datetime('now')
       WHERE order_id = ? AND status = 'pending'`,
    ).run(orderId);
    releaseStock(orderId);
    return true;
  })();
}
