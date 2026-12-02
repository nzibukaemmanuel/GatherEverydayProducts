import { Client } from 'pg';

/**
 * Tests run against a real Postgres. Each test file gets its own freshly created database so files
 * can run in parallel and never touch real data. Defaults match docker-compose.yml; in CI set
 * TEST_DATABASE_ADMIN_URL to a Postgres server's `postgres` database.
 */
const ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://gather:gather@localhost:5433/postgres';

export interface TestDatabase {
  url: string;
  drop(): Promise<void>;
}

async function withAdmin<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: ADMIN_URL });
  try {
    await client.connect();
  } catch (error) {
    throw new Error(
      `Cannot reach the test Postgres at ${new URL(ADMIN_URL).host}. Run "docker compose up -d" or set TEST_DATABASE_ADMIN_URL. (${String(error)})`,
    );
  }
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `gather_test_${process.pid}_${Date.now()}`;
  await withAdmin((client) => client.query(`CREATE DATABASE ${name}`));
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    drop: () => withAdmin((client) => client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)).then(() => undefined),
  };
}
