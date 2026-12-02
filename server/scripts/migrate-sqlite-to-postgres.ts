/**
 * One-off: copies an existing SQLite database (the old server/data/gather.sqlite) into Postgres,
 * keeping ids, and uploads local product photos to S3 when S3_* is configured.
 *
 *   npm run migrate:sqlite -- [path/to/gather.sqlite] [--replace] [--dry-run]
 *
 * Reads DATABASE_URL (and S3_*) from server/.env. The SQLite file is opened read-only.
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { closeDb, db, Executor, migrate, transaction } from '../src/db';
import { getStorage, UPLOAD_DIR } from '../src/lib/storage';

const args = process.argv.slice(2);
const replace = args.includes('--replace');
const dryRun = args.includes('--dry-run');
const sqlitePath = path.resolve(
  args.find((arg) => !arg.startsWith('--')) ?? path.join(__dirname, '..', 'data', 'gather.sqlite'),
);

type Row = Record<string, unknown>;

/** SQLite stored UTC timestamps as 'YYYY-MM-DD HH:MM:SS'; Postgres wants an unambiguous instant. */
function toTimestamp(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  return /[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(' ', 'T')}Z`;
}

interface TableSpec {
  table: string;
  /** Columns to copy; ones missing from an older SQLite file fall back to `defaults`. */
  columns: string[];
  defaults?: Row;
  timestamps?: string[];
}

// Parents first, so foreign keys are satisfied.
const TABLES: TableSpec[] = [
  { table: 'categories', columns: ['id', 'slug', 'name', 'icon', 'tint'] },
  {
    table: 'products',
    columns: [
      'id', 'sku', 'name', 'description', 'price', 'price_rwf', 'icon', 'tint', 'badge', 'rating',
      'category_id', 'featured', 'image_path', 'stock',
    ],
    defaults: { stock: 0, image_path: null, price_rwf: null },
  },
  { table: 'users', columns: ['id', 'name', 'email', 'password_hash', 'created_at'], timestamps: ['created_at'] },
  {
    table: 'password_resets',
    columns: ['id', 'user_id', 'token_hash', 'expires_at', 'created_at'],
    timestamps: ['expires_at', 'created_at'],
  },
  {
    table: 'orders',
    columns: [
      'id', 'user_id', 'guest_email', 'guest_access_token_hash', 'currency', 'status', 'subtotal',
      'shipping_fee', 'total', 'shipping_name', 'shipping_address', 'shipping_city', 'shipping_postal',
      'shipping_country', 'created_at', 'fulfillment_status', 'shipped_at', 'tracking_note',
    ],
    defaults: { fulfillment_status: 'processing', shipped_at: null, tracking_note: null, currency: 'USD' },
    timestamps: ['created_at', 'shipped_at'],
  },
  { table: 'order_items', columns: ['id', 'order_id', 'sku', 'name', 'price', 'qty'] },
  {
    table: 'payment_attempts',
    columns: [
      'id', 'order_id', 'provider', 'reference', 'checkout_url', 'currency', 'amount', 'status',
      'provider_transaction_id', 'created_at', 'updated_at',
    ],
    timestamps: ['created_at', 'updated_at'],
  },
  { table: 'subscribers', columns: ['id', 'email', 'created_at'], timestamps: ['created_at'] },
  { table: 'contact_messages', columns: ['id', 'name', 'email', 'message', 'created_at'], timestamps: ['created_at'] },
];

function sqliteColumns(source: Database.Database, table: string): Set<string> {
  return new Set(
    (source.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name),
  );
}

function readRows(source: Database.Database, spec: TableSpec): Row[] {
  const exists = source.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(spec.table);
  if (!exists) return [];
  const present = sqliteColumns(source, spec.table);
  const selected = spec.columns.filter((column) => present.has(column));
  const rows = source.prepare(`SELECT ${selected.join(', ')} FROM ${spec.table} ORDER BY id`).all() as Row[];
  return rows.map((row) => {
    const full: Row = {};
    for (const column of spec.columns) {
      let value = column in row ? row[column] : (spec.defaults ?? {})[column] ?? null;
      if (spec.timestamps?.includes(column)) value = toTimestamp(value);
      full[column] = value;
    }
    return full;
  });
}

/** Uploads a locally stored photo to S3 and returns its new URL; keeps the old path if it can't. */
async function moveProductPhoto(imagePath: string): Promise<string> {
  if (!imagePath.startsWith('/api/uploads/')) return imagePath;
  const file = path.join(UPLOAD_DIR, path.basename(imagePath));
  if (!fs.existsSync(file)) {
    console.warn(`  ! photo file missing, keeping path as is: ${file}`);
    return imagePath;
  }
  const extension = path.extname(file).slice(1).toLowerCase();
  const contentType = extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg';
  return getStorage().put(`${crypto.randomUUID()}.${extension || 'jpg'}`, fs.readFileSync(file), contentType);
}

async function insertAll(tx: Executor, spec: TableSpec, rows: Row[]): Promise<void> {
  const columns = spec.columns.join(', ');
  const placeholders = spec.columns.map((_, i) => `$${i + 1}`).join(', ');
  for (const row of rows) {
    await tx.run(`INSERT INTO ${spec.table} (${columns}) VALUES (${placeholders})`, spec.columns.map((c) => row[c]));
  }
}

async function main(): Promise<void> {
  if (!fs.existsSync(sqlitePath)) {
    throw new Error(`SQLite file not found: ${sqlitePath}`);
  }
  console.log(`Source:      ${sqlitePath}`);
  console.log(`Photos:      ${getStorage().kind === 's3' ? 'uploading to S3' : 'left on local disk (S3_BUCKET not set)'}`);

  const source = new Database(sqlitePath, { readonly: true, fileMustExist: true });
  const data = new Map<string, Row[]>(TABLES.map((spec) => [spec.table, readRows(source, spec)]));
  source.close();

  for (const spec of TABLES) console.log(`  ${spec.table.padEnd(17)} ${data.get(spec.table)!.length} rows`);
  if (dryRun) {
    console.log('Dry run: nothing was written.');
    return;
  }

  await migrate();

  const existing = await db.get<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM users) + (SELECT COUNT(*) FROM orders) + (SELECT COUNT(*) FROM products) AS n`,
  );
  if (Number(existing?.n) > 0 && !replace) {
    throw new Error('The target database already has data. Re-run with --replace to wipe it first.');
  }

  for (const product of data.get('products')!) {
    if (typeof product.image_path === 'string') product.image_path = await moveProductPhoto(product.image_path);
  }

  await transaction(async (tx) => {
    if (replace) {
      await tx.run(
        `TRUNCATE categories, products, users, password_resets, orders, order_items, payment_attempts,
                  subscribers, contact_messages RESTART IDENTITY CASCADE`,
      );
    }
    for (const spec of TABLES) await insertAll(tx, spec, data.get(spec.table)!);
    for (const spec of TABLES) {
      await tx.run(
        `SELECT setval(pg_get_serial_sequence('${spec.table}', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM ${spec.table}`,
      );
    }
  });

  console.log('Done. Row counts now in Postgres:');
  for (const spec of TABLES) {
    const count = await db.get<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${spec.table}`);
    console.log(`  ${spec.table.padEnd(17)} ${count!.n}`);
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
