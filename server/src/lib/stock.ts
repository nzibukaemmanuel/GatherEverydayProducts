import { db } from '../db';
import { ApiError } from './errors';

/** Takes stock for every line, or throws without changing anything. Call inside a transaction. */
export function reserveStock(items: { sku: string; name: string; qty: number }[]): void {
  const take = db.prepare('UPDATE products SET stock = stock - ? WHERE sku = ? AND stock >= ?');
  for (const item of items) {
    if (take.run(item.qty, item.sku, item.qty).changes !== 1) {
      throw new ApiError(409, `Not enough stock for ${item.name}.`);
    }
  }
}

/** Returns an order's items to stock. Call inside a transaction. */
export function releaseStock(orderId: number): void {
  db.prepare(
    `UPDATE products SET stock = stock + (
       SELECT COALESCE(SUM(qty), 0) FROM order_items WHERE order_id = ? AND order_items.sku = products.sku
     ) WHERE sku IN (SELECT sku FROM order_items WHERE order_id = ?)`,
  ).run(orderId, orderId);
}
