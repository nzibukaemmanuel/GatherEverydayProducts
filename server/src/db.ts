import { Pool, PoolClient, QueryResultRow } from 'pg';
import { MIGRATIONS } from './migrations';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error(
    'DATABASE_URL is not set. Point it at a Postgres database, e.g. postgres://gather:gather@localhost:5432/gather (see docker-compose.yml).',
  );
}

export const pool = new Pool({
  connectionString,
  max: Number(process.env.PG_POOL_MAX) || 10,
  // Most managed Postgres hosts need TLS; `sslmode=require` in the URL also works.
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
});

pool.on('error', (error) => console.error('[db] idle client error', error));

/** The small query surface the routes use; the same shape works inside and outside a transaction. */
export interface Executor {
  /** All rows. Use $1, $2… placeholders. */
  all<T extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]): Promise<T[]>;
  /** The first row, or undefined. */
  get<T extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]): Promise<T | undefined>;
  /** Runs a statement and returns how many rows it changed. */
  run(sql: string, params?: unknown[]): Promise<number>;
}

function executor(target: Pool | PoolClient): Executor {
  return {
    async all<T extends QueryResultRow>(sql: string, params: unknown[] = []) {
      return (await target.query<T>(sql, params)).rows;
    },
    async get<T extends QueryResultRow>(sql: string, params: unknown[] = []) {
      return (await target.query<T>(sql, params)).rows[0];
    },
    async run(sql: string, params: unknown[] = []) {
      return (await target.query(sql, params)).rowCount ?? 0;
    },
  };
}

export const db: Executor = executor(pool);

/** Runs fn in a transaction: commits if it resolves, rolls back if it throws. */
export async function transaction<T>(fn: (tx: Executor) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(executor(client));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

const MIGRATION_LOCK_ID = 727274;

/** Applies any migrations that have not run yet. Safe to call from several instances at once. */
export async function migrate(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         id INTEGER PRIMARY KEY,
         name TEXT NOT NULL,
         applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
       )`,
    );
    const applied = new Set(
      (await client.query<{ id: number }>('SELECT id FROM schema_migrations')).rows.map((row) => row.id),
    );
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.id)) continue;
      await client.query('BEGIN');
      try {
        await client.query(migration.sql);
        await client.query('INSERT INTO schema_migrations (id, name) VALUES ($1, $2)', [
          migration.id,
          migration.name,
        ]);
        await client.query('COMMIT');
        console.log(`[db] applied migration ${migration.id}: ${migration.name}`);
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]).catch(() => undefined);
    client.release();
  }
}

export async function closeDb(): Promise<void> {
  await pool.end();
}

/** True when an INSERT/UPDATE failed because of a UNIQUE constraint (Postgres error 23505). */
export function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}
