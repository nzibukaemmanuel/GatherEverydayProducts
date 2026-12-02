import { db } from '../db';
import { cancelPendingOrder } from './order-cancel';

const MAX_PENDING_AGE_HOURS = 24;

/** Cancels orders that were never paid so their reserved stock goes back on sale. */
export async function cancelStaleOrders(): Promise<number> {
  const stale = await db.all<{ id: number }>(
    `SELECT id FROM orders
     WHERE status = 'pending' AND created_at < now() - make_interval(hours => $1)`,
    [MAX_PENDING_AGE_HOURS],
  );
  let cancelled = 0;
  for (const { id } of stale) {
    if (await cancelPendingOrder(id)) cancelled++;
  }
  return cancelled;
}

export function startStaleOrderSweep(): NodeJS.Timeout {
  const run = () => {
    cancelStaleOrders()
      .then((count) => {
        if (count > 0) {
          console.log(`[orders] cancelled ${count} unpaid order(s) older than ${MAX_PENDING_AGE_HOURS}h.`);
        }
      })
      .catch((error: unknown) => console.error('[orders] stale order sweep failed', error));
  };
  run();
  const timer = setInterval(run, 60 * 60 * 1000);
  timer.unref();
  return timer;
}
