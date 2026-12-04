/**
 * Schema migrations, applied in order and recorded in schema_migrations.
 * Never edit a migration that has shipped: add a new one at the end instead.
 */
export interface Migration {
  id: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: 'initial schema',
    sql: `
      CREATE TABLE categories (
        id SERIAL PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        icon TEXT NOT NULL,
        tint TEXT NOT NULL CHECK (tint IN ('accent','teal','sand'))
      );

      CREATE TABLE products (
        id SERIAL PRIMARY KEY,
        sku TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        price DOUBLE PRECISION NOT NULL,
        price_rwf INTEGER,
        icon TEXT NOT NULL,
        tint TEXT NOT NULL CHECK (tint IN ('accent','teal','sand')),
        badge TEXT,
        rating INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 3),
        category_id INTEGER NOT NULL REFERENCES categories(id),
        featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0,1)),
        image_path TEXT,
        stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0)
      );
      CREATE INDEX idx_products_category ON products(category_id);

      CREATE TABLE users (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE password_resets (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE orders (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        guest_email TEXT,
        guest_access_token_hash TEXT,
        currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD','RWF')),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled')),
        subtotal DOUBLE PRECISION NOT NULL,
        shipping_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
        total DOUBLE PRECISION NOT NULL,
        shipping_name TEXT NOT NULL,
        shipping_address TEXT NOT NULL,
        shipping_city TEXT NOT NULL,
        shipping_postal TEXT NOT NULL,
        shipping_country TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        fulfillment_status TEXT NOT NULL DEFAULT 'processing'
          CHECK (fulfillment_status IN ('processing','shipped','delivered')),
        shipped_at TIMESTAMPTZ,
        tracking_note TEXT,
        CHECK (user_id IS NOT NULL OR guest_email IS NOT NULL)
      );
      CREATE INDEX idx_orders_user ON orders(user_id);
      CREATE INDEX idx_orders_status_created ON orders(status, created_at);

      CREATE TABLE order_items (
        id SERIAL PRIMARY KEY,
        order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        sku TEXT NOT NULL,
        name TEXT NOT NULL,
        price DOUBLE PRECISION NOT NULL,
        qty INTEGER NOT NULL CHECK (qty > 0)
      );
      CREATE INDEX idx_order_items_order ON order_items(order_id);

      CREATE TABLE payment_attempts (
        id SERIAL PRIMARY KEY,
        order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        provider TEXT NOT NULL CHECK (provider IN ('flutterwave','paypack')),
        reference TEXT NOT NULL UNIQUE,
        checkout_url TEXT,
        currency TEXT NOT NULL CHECK (currency IN ('USD','RWF')),
        amount DOUBLE PRECISION NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','successful','failed')),
        provider_transaction_id TEXT UNIQUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX idx_payment_attempts_one_pending_per_order
        ON payment_attempts(order_id) WHERE status = 'pending';

      CREATE TABLE subscribers (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE contact_messages (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `,
  },
  {
    id: 2,
    name: 'product subcategory',
    sql: `
      ALTER TABLE products ADD COLUMN subcategory TEXT;
      CREATE INDEX idx_products_subcategory ON products(subcategory);
    `,
  },
  {
    id: 3,
    name: 'product images',
    sql: `
      CREATE TABLE product_images (
        id SERIAL PRIMARY KEY,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_product_images_product ON product_images(product_id, position);
      INSERT INTO product_images (product_id, url, position)
        SELECT id, image_path, 0 FROM products WHERE image_path IS NOT NULL;
    `,
  },
];
