import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

// The database module opens its file on import, so point it at a throwaway file first.
const dbFile = path.join(os.tmpdir(), `gather-test-${process.pid}-${Date.now()}.sqlite`);
process.env.DB_PATH = dbFile;

type Db = typeof import('../db').db;
let db: Db;
let reserveStock: typeof import('./stock').reserveStock;
let releaseStock: typeof import('./stock').releaseStock;
let cancelPendingOrder: typeof import('./order-cancel').cancelPendingOrder;
let ApiError: typeof import('./errors').ApiError;

function stockOf(sku: string): number {
  return (db.prepare('SELECT stock FROM products WHERE sku = ?').get(sku) as { stock: number }).stock;
}

function createOrder(sku: string, qty: number): number {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO orders (guest_email, currency, status, subtotal, shipping_fee, total, shipping_name,
         shipping_address, shipping_city, shipping_postal, shipping_country)
       VALUES ('a@b.co', 'USD', 'pending', 10, 0, 10, 'A', 'x', 'x', 'x', 'x')`,
    )
    .run();
  db.prepare('INSERT INTO order_items (order_id, sku, name, price, qty) VALUES (?, ?, ?, 10, ?)').run(
    Number(lastInsertRowid),
    sku,
    'Item',
    qty,
  );
  return Number(lastInsertRowid);
}

describe('stock handling', () => {
  before(async () => {
    ({ db } = await import('../db'));
    ({ reserveStock, releaseStock } = await import('./stock'));
    ({ cancelPendingOrder } = await import('./order-cancel'));
    ({ ApiError } = await import('./errors'));
    db.prepare('UPDATE products SET stock = 5 WHERE sku = ?').run('GT-0142');
  });

  after(() => {
    db.close();
    fs.rmSync(dbFile, { force: true });
  });

  it('uses the throwaway database, not the real one', () => {
    assert.equal(db.name, dbFile);
  });

  it('reserves and releases stock', () => {
    const orderId = createOrder('GT-0142', 2);
    db.transaction(() => reserveStock([{ sku: 'GT-0142', name: 'Mug', qty: 2 }]))();
    assert.equal(stockOf('GT-0142'), 3);
    db.transaction(() => releaseStock(orderId))();
    assert.equal(stockOf('GT-0142'), 5);
  });

  it('refuses to oversell and leaves stock untouched', () => {
    assert.throws(
      () => db.transaction(() => reserveStock([{ sku: 'GT-0142', name: 'Mug', qty: 6 }]))(),
      ApiError,
    );
    assert.equal(stockOf('GT-0142'), 5);
  });

  it('restores stock when a pending order is cancelled, only once', () => {
    const orderId = createOrder('GT-0142', 3);
    db.transaction(() => reserveStock([{ sku: 'GT-0142', name: 'Mug', qty: 3 }]))();
    assert.equal(stockOf('GT-0142'), 2);
    assert.equal(cancelPendingOrder(orderId), true);
    assert.equal(stockOf('GT-0142'), 5);
    assert.equal(cancelPendingOrder(orderId), false);
    assert.equal(stockOf('GT-0142'), 5);
  });

  it('does not cancel a paid order', () => {
    const orderId = createOrder('GT-0142', 1);
    db.prepare("UPDATE orders SET status = 'paid' WHERE id = ?").run(orderId);
    assert.equal(cancelPendingOrder(orderId), false);
  });
});
