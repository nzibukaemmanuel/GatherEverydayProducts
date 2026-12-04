import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createTestDatabase, TestDatabase } from './test-helpers/test-db';
import { MIGRATIONS } from './migrations';

// 1x1 transparent PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

let testDb: TestDatabase;
let dbModule: typeof import('./db');
let closeServer: () => Promise<void>;
let base = '';
let uploadDir = '';

interface Reply<T = any> {
  status: number;
  body: T;
}

async function call<T = any>(
  method: string,
  url: string,
  options: { body?: unknown; form?: FormData; token?: string; headers?: Record<string, string> } = {},
): Promise<Reply<T>> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  let body: BodyInit | undefined;
  if (options.form) {
    body = options.form;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const response = await fetch(`${base}${url}`, { method, headers, body });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as T };
}

const SHIPPING = { name: 'Ann', address: '1 St', city: 'Kigali', postal: '00', country: 'RW' };

async function signup(name: string, email: string): Promise<string> {
  const reply = await call('POST', '/api/auth/signup', { body: { name, email, password: 'abcdef12' } });
  assert.equal(reply.status, 201);
  return reply.body.token;
}

async function stockOf(sku: string): Promise<number> {
  return (await dbModule.db.get<{ stock: number }>('SELECT stock FROM products WHERE sku = $1', [sku]))!.stock;
}

function productForm(overrides: Record<string, string> = {}, withImage = true): FormData {
  const form = new FormData();
  const fields = {
    name: 'Test product',
    description: 'A test product',
    category: 'kitchen',
    price: '10',
    priceRwf: '15000',
    stock: '7',
    ...overrides,
  };
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  if (withImage) form.append('image', new Blob([PNG], { type: 'image/png' }), 'photo.png');
  return form;
}

describe('API', () => {
  let ann: string;
  let boss: string;

  before(async () => {
    testDb = await createTestDatabase();
    uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gather-uploads-'));
    process.env.DATABASE_URL = testDb.url;
    process.env.JWT_SECRET = 'test-secret';
    process.env.ADMIN_EMAILS = 'boss@example.com';
    process.env.UPLOAD_DIR = uploadDir;
    delete process.env.S3_BUCKET;

    dbModule = await import('./db');
    await dbModule.migrate();
    await (await import('./seed')).seedIfEmpty();
    const { app } = await import('./app');
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    closeServer = () => new Promise((resolve) => server.close(() => resolve()));

    ann = await signup('Ann', 'ann@example.com');
    boss = await signup('Boss', 'boss@example.com');
  });

  after(async () => {
    await closeServer();
    await dbModule.closeDb();
    await testDb.drop();
    fs.rmSync(uploadDir, { recursive: true, force: true });
  });

  it('reports healthy when the database is reachable', async () => {
    const reply = await call('GET', '/api/health');
    assert.equal(reply.status, 200);
    assert.equal(reply.body.status, 'ok');
  });

  describe('accounts', () => {
    it('rejects weak passwords, duplicate emails and bad logins', async () => {
      const weak = await call('POST', '/api/auth/signup', {
        body: { name: 'X', email: 'x@example.com', password: 'abcdefgh' },
      });
      assert.equal(weak.status, 400);
      const dup = await call('POST', '/api/auth/signup', {
        body: { name: 'Ann', email: 'ann@example.com', password: 'abcdef12' },
      });
      assert.equal(dup.status, 409);
      const bad = await call('POST', '/api/auth/login', {
        body: { email: 'ann@example.com', password: 'wrong-pass1' },
      });
      assert.equal(bad.status, 401);
    });

    it('lets a signed-in user change their password', async () => {
      const wrong = await call('POST', '/api/auth/change-password', {
        token: ann,
        body: { currentPassword: 'nope', newPassword: 'abcdef123' },
      });
      assert.equal(wrong.status, 400);
      const ok = await call('POST', '/api/auth/change-password', {
        token: ann,
        body: { currentPassword: 'abcdef12', newPassword: 'abcdef123' },
      });
      assert.equal(ok.status, 200);
      const login = await call('POST', '/api/auth/login', {
        body: { email: 'ann@example.com', password: 'abcdef123' },
      });
      assert.equal(login.status, 200);
    });
  });

  describe('orders', () => {
    it('reserves stock, lists, tracks and cancels an order', async () => {
      const before = await stockOf('GT-0142');
      const created = await call('POST', '/api/orders', {
        token: ann,
        body: { currency: 'USD', items: [{ sku: 'GT-0142', qty: 2 }], shipping: SHIPPING },
      });
      assert.equal(created.status, 201);
      assert.equal(created.body.total, 54); // 2 x $24 + $6 shipping
      assert.equal(await stockOf('GT-0142'), before - 2);

      const mine = await call<any[]>('GET', '/api/orders', { token: ann });
      assert.equal(mine.body.length, 1);
      assert.equal(mine.body[0].items[0].qty, 2);

      const tracked = await call('POST', '/api/orders/track', {
        body: { orderId: created.body.id, email: 'ann@example.com' },
      });
      assert.equal(tracked.status, 200);
      const wrongEmail = await call('POST', '/api/orders/track', {
        body: { orderId: created.body.id, email: 'other@example.com' },
      });
      assert.equal(wrongEmail.status, 404);

      const cancelled = await call('POST', `/api/orders/${created.body.id}/cancel`, { token: ann });
      assert.equal(cancelled.body.status, 'cancelled');
      assert.equal(await stockOf('GT-0142'), before);
    });

    it('refuses to oversell', async () => {
      const reply = await call('POST', '/api/orders', {
        token: ann,
        body: { currency: 'USD', items: [{ sku: 'GT-0142', qty: 999 }], shipping: SHIPPING },
      });
      assert.equal(reply.status, 409);
    });

    it('keeps a guest order private to whoever holds its token', async () => {
      const created = await call('POST', '/api/orders', {
        body: {
          currency: 'RWF',
          guestEmail: 'guest@example.com',
          items: [{ sku: 'GT-0119', qty: 1 }],
          shipping: SHIPPING,
        },
      });
      assert.equal(created.status, 201);
      assert.ok(created.body.guestAccessToken);
      assert.equal((await call('GET', `/api/orders/${created.body.id}`)).status, 404);
      const withToken = await call('GET', `/api/orders/${created.body.id}`, {
        headers: { 'X-Guest-Order-Token': created.body.guestAccessToken },
      });
      assert.equal(withToken.status, 200);
      assert.equal(withToken.body.guest_access_token_hash, undefined);
    });

    it("hides other customers' orders", async () => {
      const created = await call('POST', '/api/orders', {
        token: ann,
        body: { currency: 'USD', items: [{ sku: 'GT-0087', qty: 1 }], shipping: SHIPPING },
      });
      assert.equal((await call('GET', `/api/orders/${created.body.id}`, { token: boss })).status, 404);
    });

    it('rejects out-of-range order ids instead of failing', async () => {
      assert.equal((await call('GET', '/api/orders/99999999999', { token: ann })).status, 400);
    });

    it('only offers RWF mobile money checkout and unknown payment references 404', async () => {
      const created = await call('POST', '/api/orders', {
        token: ann,
        body: { currency: 'USD', items: [{ sku: 'GT-0087', qty: 1 }], shipping: SHIPPING },
      });
      const checkout = await call('POST', `/api/payments/orders/${created.body.id}/checkout`, {
        token: ann,
        body: { phone: '0788123456' },
      });
      assert.equal(checkout.status, 400);
      const verify = await call('POST', '/api/payments/paypack/verify', { body: { reference: 'nope' } });
      assert.equal(verify.status, 404);
    });
  });

  describe('admin', () => {
    it('is closed to non-admins', async () => {
      assert.equal((await call('GET', '/api/admin/orders', { token: ann })).status, 403);
      assert.equal((await call('GET', '/api/admin/orders')).status, 401);
    });

    it('ships only paid orders', async () => {
      const created = await call('POST', '/api/orders', {
        token: ann,
        body: { currency: 'USD', items: [{ sku: 'GT-0056', qty: 1 }], shipping: SHIPPING },
      });
      const id = created.body.id;
      const early = await call('PATCH', `/api/admin/orders/${id}/fulfillment`, {
        token: boss,
        body: { status: 'shipped' },
      });
      assert.equal(early.status, 409);

      await dbModule.db.run("UPDATE orders SET status = 'paid' WHERE id = $1", [id]);
      const shipped = await call('PATCH', `/api/admin/orders/${id}/fulfillment`, {
        token: boss,
        body: { status: 'shipped', trackingNote: 'DHL 123' },
      });
      assert.equal(shipped.status, 200);
      assert.equal(shipped.body.fulfillment_status, 'shipped');
      assert.equal(shipped.body.tracking_note, 'DHL 123');
      assert.equal(shipped.body.customer_email, 'ann@example.com');
      assert.ok(shipped.body.shipped_at);

      const stats = await call('GET', '/api/admin/stats', { token: boss });
      assert.equal(typeof stats.body.toShip, 'number');
    });
  });

  describe('products', () => {
    it('lets an admin add, edit and delete a product with a photo', async () => {
      assert.equal((await call('POST', '/api/products', { token: ann, form: productForm() })).status, 403);

      const created = await call('POST', '/api/products', { token: boss, form: productForm() });
      assert.equal(created.status, 201);
      assert.match(created.body.sku, /^GT-\d{4}$/);
      assert.equal(created.body.stock, 7);
      assert.match(created.body.imageUrl, /^\/api\/uploads\//);
      const file = path.join(uploadDir, path.basename(created.body.imageUrl));
      assert.ok(fs.existsSync(file));

      const edited = await call('PUT', `/api/products/${created.body.sku}`, {
        token: boss,
        form: productForm({ name: 'Renamed', stock: '3', category: 'living' }, false),
      });
      assert.equal(edited.status, 200);
      assert.equal(edited.body.name, 'Renamed');
      assert.equal(edited.body.category, 'living');
      assert.equal(edited.body.imageUrl, created.body.imageUrl);

      const removed = await call('DELETE', `/api/products/${created.body.sku}`, { token: boss });
      assert.equal(removed.status, 204);
      assert.equal(fs.existsSync(file), false);
      assert.equal((await call('GET', `/api/products/${created.body.sku}`)).status, 404);
    });

    it('rejects files that are not really images', async () => {
      const form = productForm({}, false);
      form.append('image', new Blob(['definitely not an image'], { type: 'image/png' }), 'fake.png');
      const reply = await call('POST', '/api/products', { token: boss, form });
      assert.equal(reply.status, 400);
    });

    it('numbers SKUs uniquely when products are added at the same time', async () => {
      const replies = await Promise.all(
        Array.from({ length: 5 }, () => call('POST', '/api/products', { token: boss, form: productForm() })),
      );
      assert.ok(replies.every((reply) => reply.status === 201));
      assert.equal(new Set(replies.map((reply) => reply.body.sku)).size, 5);
    });

    it('searches by name, case-insensitively', async () => {
      const reply = await call<any[]>('GET', '/api/products?q=KESSEL');
      assert.equal(reply.body.length, 1);
      assert.equal(reply.body[0].priceRwf, 36000);
    });
  });

  describe('site forms', () => {
    it('stores newsletter signups once and contact messages', async () => {
      await call('POST', '/api/newsletter', { body: { email: 'fan@example.com' } });
      const again = await call('POST', '/api/newsletter', { body: { email: 'fan@example.com' } });
      assert.equal(again.status, 201);
      const count = await dbModule.db.get<{ n: number }>('SELECT COUNT(*)::int AS n FROM subscribers');
      assert.equal(count!.n, 1);

      const contact = await call('POST', '/api/contact', {
        body: { name: 'Z', email: 'z@example.com', message: 'hello there friend' },
      });
      assert.equal(contact.status, 201);
      const stored = await dbModule.db.get<{ n: number }>('SELECT COUNT(*)::int AS n FROM contact_messages');
      assert.equal(stored!.n, 1);
    });
  });

  it('keeps several photos per product, with the first as the cover', async () => {
    const form = productForm({ name: 'Gallery' }, false);
    for (const name of ['a.png', 'b.png']) form.append('images', new Blob([PNG], { type: 'image/png' }), name);
    const created = await call('POST', '/api/products', { token: boss, form });
    assert.equal(created.status, 201);
    const [cover, second] = created.body.images as string[];
    assert.equal(created.body.images.length, 2);
    assert.equal(created.body.imageUrl, cover);
    const sku = created.body.sku as string;

    // Add a third photo and remove the cover: the second photo becomes the cover.
    const edit = productForm({ name: 'Gallery' }, false);
    edit.append('images', new Blob([PNG], { type: 'image/png' }), 'c.png');
    edit.append('removeImages', JSON.stringify([cover]));
    const edited = await call('PUT', `/api/products/${sku}`, { token: boss, form: edit });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.images.length, 2);
    assert.equal(edited.body.images[0], second);
    assert.equal(edited.body.imageUrl, second);

    // Removing every photo is refused.
    const none = productForm({ name: 'Gallery' }, false);
    none.append('removeImages', JSON.stringify(edited.body.images));
    assert.equal((await call('PUT', `/api/products/${sku}`, { token: boss, form: none })).status, 400);

    // More than six photos is refused.
    const many = productForm({ name: 'Too many' }, false);
    for (let i = 0; i < 7; i++) many.append('images', new Blob([PNG], { type: 'image/png' }), `p${i}.png`);
    assert.equal((await call('POST', '/api/products', { token: boss, form: many })).status, 400);
  });

  it('lets only admins create categories and rejects duplicates', async () => {
    const anon = await call('POST', '/api/categories', { body: { name: 'Toys' } });
    assert.equal(anon.status, 401);
    const created = await call('POST', '/api/categories', { token: boss, body: { name: 'Toys & Games' } });
    assert.equal(created.status, 201);
    assert.equal(created.body.slug, 'toys-games');
    const duplicate = await call('POST', '/api/categories', { token: boss, body: { name: 'toys & games' } });
    assert.equal(duplicate.status, 409);
    const tooShort = await call('POST', '/api/categories', { token: boss, body: { name: 'x' } });
    assert.equal(tooShort.status, 400);
  });

  it('applies migrations only once', async () => {
    await dbModule.migrate();
    const rows = await dbModule.db.all('SELECT id FROM schema_migrations');
    assert.equal(rows.length, MIGRATIONS.length);
  });
});
