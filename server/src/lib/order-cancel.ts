import { transaction } from '../db';
import { releaseStock } from './stock';

/** Cancels a pending order and returns its stock. Returns false if the order was no longer pending. */
export async function cancelPendingOrder(orderId: number): Promise<boolean> {
  return transaction(async (tx) => {
    const changed = await tx.run(
      `UPDATE orders SET status = 'cancelled' WHERE id = $1 AND status = 'pending'`,
      [orderId],
    );
    if (changed !== 1) return false;
    await tx.run(
      `UPDATE payment_attempts SET status = 'failed', updated_at = now()
       WHERE order_id = $1 AND status = 'pending'`,
      [orderId],
    );
    await releaseStock(tx, orderId);
    return true;
  });
}
