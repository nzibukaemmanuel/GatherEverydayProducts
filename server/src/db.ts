import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

// DATA_DIR lets a host point the database at a persistent volume (e.g. /data).
const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

export const db = new Database(process.env.DB_PATH || path.join(dataDir, 'gather.sqlite'));
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    icon TEXT NOT NULL,
    tint TEXT NOT NULL CHECK (tint IN ('accent','teal','sand'))
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    price REAL NOT NULL,
    price_rwf INTEGER,
    icon TEXT NOT NULL,
    tint TEXT NOT NULL CHECK (tint IN ('accent','teal','sand')),
    badge TEXT,
    rating INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 3),
    category_id INTEGER NOT NULL REFERENCES categories(id),
    featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0,1))
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id),
    guest_email TEXT,
    guest_access_token_hash TEXT,
    currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD','RWF')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled')),
    subtotal REAL NOT NULL,
    shipping_fee REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL,
    shipping_name TEXT NOT NULL,
    shipping_address TEXT NOT NULL,
    shipping_city TEXT NOT NULL,
    shipping_postal TEXT NOT NULL,
    shipping_country TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (user_id IS NOT NULL OR guest_email IS NOT NULL)
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    sku TEXT NOT NULL,
    name TEXT NOT NULL,
    price REAL NOT NULL,
    qty INTEGER NOT NULL CHECK (qty > 0)
  );

  CREATE TABLE IF NOT EXISTS payment_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('flutterwave','paypack')),
    reference TEXT NOT NULL UNIQUE,
    checkout_url TEXT,
    currency TEXT NOT NULL CHECK (currency IN ('USD','RWF')),
    amount REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','successful','failed')),
    provider_transaction_id TEXT UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_attempts_one_pending_per_order
    ON payment_attempts(order_id) WHERE status = 'pending';

  CREATE TABLE IF NOT EXISTS subscribers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS contact_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Existing databases were created with CHECK (provider = 'flutterwave'); SQLite cannot alter a
// CHECK constraint, so rebuild the table when it still has the old definition.
const paymentAttemptsSql = (
  db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'payment_attempts'").get() as
    | { sql: string }
    | undefined
)?.sql;
if (paymentAttemptsSql && !paymentAttemptsSql.includes('paypack')) {
  db.exec(`
    DROP INDEX IF EXISTS idx_payment_attempts_one_pending_per_order;
    ALTER TABLE payment_attempts RENAME TO payment_attempts_old;
    CREATE TABLE payment_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      provider TEXT NOT NULL CHECK (provider IN ('flutterwave','paypack')),
      reference TEXT NOT NULL UNIQUE,
      checkout_url TEXT,
      currency TEXT NOT NULL CHECK (currency IN ('USD','RWF')),
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','successful','failed')),
      provider_transaction_id TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO payment_attempts SELECT * FROM payment_attempts_old;
    DROP TABLE payment_attempts_old;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_attempts_one_pending_per_order
      ON payment_attempts(order_id) WHERE status = 'pending';
  `);
}

const productColumns = db.prepare('PRAGMA table_info(products)').all() as { name: string }[];
if (!productColumns.some((column) => column.name === 'price_rwf')) {
  db.exec('ALTER TABLE products ADD COLUMN price_rwf INTEGER');
}
// Starter prices use the 1 Dec 2026 USD/RWF rate, rounded to the nearest RWF 1,000.
const initialRwfPrices = [
  { sku: 'GT-0142', price: 36000 },
  { sku: 'GT-0087', price: 56000 },
  { sku: 'GT-0203', price: 142000 },
  { sku: 'GT-0056', price: 77000 },
  { sku: 'GT-0119', price: 28000 },
  { sku: 'GT-0031', price: 65000 },
];
const updateRwfPrice = db.prepare(
  'UPDATE products SET price_rwf = @price WHERE sku = @sku AND price_rwf IS NULL',
);
for (const price of initialRwfPrices) updateRwfPrice.run(price);

if (!productColumns.some((column) => column.name === 'image_path')) {
  db.exec('ALTER TABLE products ADD COLUMN image_path TEXT');
}

if (!productColumns.some((column) => column.name === 'stock')) {
  db.exec('ALTER TABLE products ADD COLUMN stock INTEGER NOT NULL DEFAULT 25 CHECK (stock >= 0)');
}

const orderColumns = db.prepare('PRAGMA table_info(orders)').all() as { name: string }[];
if (!orderColumns.some((column) => column.name === 'guest_access_token_hash')) {
  db.exec('ALTER TABLE orders ADD COLUMN guest_access_token_hash TEXT');
}
if (!orderColumns.some((column) => column.name === 'currency')) {
  db.exec("ALTER TABLE orders ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD'");
}

if (!orderColumns.some((column) => column.name === 'fulfillment_status')) {
  db.exec(
    `ALTER TABLE orders ADD COLUMN fulfillment_status TEXT NOT NULL DEFAULT 'processing'
       CHECK (fulfillment_status IN ('processing','shipped','delivered'))`,
  );
}
if (!orderColumns.some((column) => column.name === 'shipped_at')) {
  db.exec('ALTER TABLE orders ADD COLUMN shipped_at TEXT');
}
if (!orderColumns.some((column) => column.name === 'tracking_note')) {
  db.exec('ALTER TABLE orders ADD COLUMN tracking_note TEXT');
}

const categoryCount =(db.prepare('SELECT COUNT(*) AS n FROM categories').get() as { n: number }).n;

if (categoryCount === 0) {
  const insertCategory = db.prepare(
    'INSERT INTO categories (slug, name, icon, tint) VALUES (@slug, @name, @icon, @tint)',
  );
  const categories = [
    { slug: 'kitchen', name: 'Kitchen', icon: 'bowl', tint: 'teal' },
    { slug: 'living', name: 'Living', icon: 'chair', tint: 'accent' },
    { slug: 'bath', name: 'Bath', icon: 'candle', tint: 'sand' },
    { slug: 'garden', name: 'Garden', icon: 'leaf', tint: 'teal' },
    { slug: 'desk', name: 'Desk', icon: 'lamp', tint: 'accent' },
  ];
  for (const category of categories) insertCategory.run(category);

  const categoryIdBySlug = new Map(
    (db.prepare('SELECT id, slug FROM categories').all() as { id: number; slug: string }[]).map(
      (c) => [c.slug, c.id],
    ),
  );

  const insertProduct = db.prepare(`
    INSERT INTO products (sku, name, description, price, price_rwf, icon, tint, badge, rating, category_id, featured)
    VALUES (@sku, @name, @description, @price, @priceRwf, @icon, @tint, @badge, @rating, @categoryId, @featured)
  `);
  const products = [
    {
      sku: 'GT-0142',
      name: 'Kessel Stoneware Mug',
      description:
        'A hand-glazed stoneware mug with a wide grip and a satisfying weight — built for everyday coffee, not the display shelf.',
      price: 24,
      priceRwf: 36000,
      icon: 'mug',
      tint: 'teal',
      badge: 'New',
      rating: 2,
      categoryId: categoryIdBySlug.get('kitchen'),
      featured: 1,
    },
    {
      sku: 'GT-0087',
      name: 'Terra Planter, Small',
      description:
        'A compact terracotta planter with a built-in drainage saucer, sized for windowsill herbs and small succulents.',
      price: 38,
      priceRwf: 56000,
      icon: 'plant',
      tint: 'accent',
      badge: null,
      rating: 3,
      categoryId: categoryIdBySlug.get('garden'),
      featured: 1,
    },
    {
      sku: 'GT-0203',
      name: 'Wick Table Lamp',
      description:
        'A soft-glow table lamp with a fabric shade and a solid oak base — reading light that looks good switched off, too.',
      price: 96,
      priceRwf: 142000,
      icon: 'lamp',
      tint: 'sand',
      badge: 'Bestseller',
      rating: 3,
      categoryId: categoryIdBySlug.get('desk'),
      featured: 1,
    },
    {
      sku: 'GT-0056',
      name: 'Field Tote, Canvas',
      description:
        'A heavyweight canvas tote with reinforced straps and an interior pocket — built to carry groceries or a laptop equally well.',
      price: 52,
      priceRwf: 77000,
      icon: 'bag',
      tint: 'teal',
      badge: null,
      rating: 1,
      categoryId: categoryIdBySlug.get('living'),
      featured: 1,
    },
    {
      sku: 'GT-0119',
      name: 'Ash Taper Candle Set',
      description:
        'A set of six unscented taper candles in a soft ash hue, hand-dipped for a slow, even burn.',
      price: 19,
      priceRwf: 28000,
      icon: 'candle',
      tint: 'accent',
      badge: null,
      rating: 2,
      categoryId: categoryIdBySlug.get('bath'),
      featured: 1,
    },
    {
      sku: 'GT-0031',
      name: 'Hearth Serving Bowl',
      description:
        'A wide stoneware serving bowl with a matte glaze, sized for salads, sides, or fruit on the counter.',
      price: 44,
      priceRwf: 65000,
      icon: 'bowl',
      tint: 'sand',
      badge: 'New',
      rating: 3,
      categoryId: categoryIdBySlug.get('kitchen'),
      featured: 1,
    },
  ];
  for (const product of products) insertProduct.run(product);
}

db.prepare(
  `INSERT OR IGNORE INTO categories (slug, name, icon, tint)
   VALUES ('fashion', 'Fashion', 'bag', 'accent')`,
).run();
