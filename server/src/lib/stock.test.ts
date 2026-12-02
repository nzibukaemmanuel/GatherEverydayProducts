import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createTestDatabase, TestDatabase } from '../test-helpers/test-db';

let testDb: TestDatabase;
let dbModule: typeof import('../db');
let reserveStock: typeof import('./stock').reserveStock;
let releaseStock: typeof import('./stock').releaseStock;
let cancelPendingOrder: typeof import('./order-cancel').cancelPendingOrder;
let ApiError: typeof import('./errors').ApiError;

async function stockOf(sku: string): Promise<number> {
  return (await dbModule.db.get<{ stock: number }>('SELECT stock FROM products WHERE sku = $1', [sku]))!.stock;
}

async function createOrder(sku: string, qty: number, status = 'pending'): Promise<number> {
  const order = await dbModule.db.get<{ id: number }>(
    `INSERT INTO orders (guest_email, currency, status, subtotal, shipping_fee, total, shipping_name,
       shipping_address, shipping_city, shipping_postal, shipping_country)
     VALUES ('a@b.co', 'USD', $1, 10, 0, 10, 'A', 'x', 'x', 'x', 'x') RETURNING id`,
    [status],
  );
  await dbModule.db.run('INSERT INTO order_items (order_id, sku, name, price, qty) VALUES ($1, $2, $3, 10, $4)', [
    order!.id,
    sku,
    'Item',
    qty,
  ]);
  return order!.id;
}

describe('stock handling', () => {
  before(async () => {
    // The db module connects on import, so create the throwaway database first.
    testDb = await createTestDatabase();
    process.env.DATABASE_URL = testDb.url;
    dbModule = await import('../db');
    await dbModule.migrate();
    await (await import('../seed')).seedIfEmpty();
    ({ reserveStock, releaseStock } = await import('./stock'));
    ({ cancelPendingOrder } = await import('./order-cancel'));
    ({ ApiError } = await import('./errors'));
    await dbModule.db.run("UPDATE products SET stock = 5 WHERE sku = 'GT-0142'");
  });

  after(async () => {
    await dbModule.closeDb();
    await testDb.drop();
  });

  it('uses the throwaway database', async () => {
    const row = await dbModule.db.get<{ current_database: string }>('SELECT current_database()');
    assert.match(row!.current_database, /^gather_test_/);
  });

  it('reserves and releases stock', async () => {
    const orderId = await createOrder('GT-0142', 2);
    await dbModule.transaction((tx) => reserveStock(tx, [{ sku: 'GT-0142', name: 'Mug', qty: 2 }]));
    assert.equal(await stockOf('GT-0142'), 3);
    await dbModule.transaction((tx) => releaseStock(tx, orderId));
    assert.equal(await stockOf('GT-0142'), 5);
  });

  it('refuses to oversell and rolls the whole reservation back', async () => {
    await assert.rejects(
      dbModule.transaction((tx) =>
        reserveStock(tx, [
          { sku: 'GT-0087', name: 'Planter', qty: 1 },
          { sku: 'GT-0142', name: 'Mug', qty: 6 },
        ]),
      ),
      ApiError,
    );
    assert.equal(await stockOf('GT-0142'), 5);
    assert.equal(await stockOf('GT-0087'), 25);
  });

  it('never oversells under concurrent checkouts', async () => {
    const attempts = await Promise.allSettled(
      Array.from({ length: 12 }, () =>
        dbModule.transaction((tx) => reserveStock(tx, [{ sku: 'GT-0142', name: 'Mug', qty: 1 }])),
      ),
    );
    assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 5);
    assert.equal(await stockOf('GT-0142'), 0);
    await dbModule.db.run("UPDATE products SET stock = 5 WHERE sku = 'GT-0142'");
  });

  it('restores stock when a pending order is cancelled, only once', async () => {
    const orderId = await createOrder('GT-0142', 3);
    await dbModule.transaction((tx) => reserveStock(tx, [{ sku: 'GT-0142', name: 'Mug', qty: 3 }]));
    assert.equal(await stockOf('GT-0142'), 2);
    assert.equal(await cancelPendingOrder(orderId), true);
    assert.equal(await stockOf('GT-0142'), 5);
    assert.equal(await cancelPendingOrder(orderId), false);
    assert.equal(await stockOf('GT-0142'), 5);
  });

  it('does not cancel a paid order', async () => {
    const orderId = await createOrder('GT-0142', 1, 'paid');
    assert.equal(await cancelPendingOrder(orderId), false);
  });
});
