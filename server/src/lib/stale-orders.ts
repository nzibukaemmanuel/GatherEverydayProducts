import { db } from '../db';
import { cancelPendingOrder } from './order-cancel';

const MAX_PENDING_AGE_HOURS = 24;

/** Cancels orders that were never paid so their reserved stock goes back on sale. */
export function cancelStaleOrders(): number {
  const stale = db
    .prepare(
      `SELECT id FROM orders
       WHERE status = 'pending' AND created_at < datetime('now', ?)`,
    )
    .all(`-${MAX_PENDING_AGE_HOURS} hours`) as { id: number }[];
  return stale.filter(({ id }) => cancelPendingOrder(id)).length;
}

export function startStaleOrderSweep(): void {
  const run = () => {
    const count = cancelStaleOrders();
    if (count > 0) console.log(`[orders] cancelled ${count} unpaid order(s) older than ${MAX_PENDING_AGE_HOURS}h.`);
  };
  run();
  setInterval(run, 60 * 60 * 1000).unref();
}
