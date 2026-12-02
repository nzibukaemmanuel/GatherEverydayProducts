import { Executor } from '../db';
import { ApiError } from './errors';

/**
 * Takes stock for every line, or throws without changing anything (the caller's transaction rolls
 * back). Lines are locked in SKU order so two checkouts can't deadlock each other.
 */
export async function reserveStock(
  tx: Executor,
  items: { sku: string; name: string; qty: number }[],
): Promise<void> {
  const ordered = [...items].sort((a, b) => a.sku.localeCompare(b.sku));
  for (const item of ordered) {
    const changed = await tx.run('UPDATE products SET stock = stock - $1 WHERE sku = $2 AND stock >= $1', [
      item.qty,
      item.sku,
    ]);
    if (changed !== 1) {
      throw new ApiError(409, `Not enough stock for ${item.name}.`);
    }
  }
}

/** Returns an order's items to stock. Call inside a transaction. */
export async function releaseStock(tx: Executor, orderId: number): Promise<void> {
  await tx.run(
    `UPDATE products p SET stock = p.stock + lines.total
     FROM (
       SELECT sku, SUM(qty)::int AS total FROM order_items WHERE order_id = $1 GROUP BY sku
     ) lines
     WHERE p.sku = lines.sku`,
    [orderId],
  );
}
