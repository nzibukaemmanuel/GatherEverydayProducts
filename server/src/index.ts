import 'dotenv/config';
import { app } from './app';
import { closeDb, migrate } from './db';
import { logConfigWarnings } from './lib/config-check';
import { startStaleOrderSweep } from './lib/stale-orders';
import { seedIfEmpty } from './seed';

async function main(): Promise<void> {
  await migrate();
  await seedIfEmpty();

  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port, () => {
    console.log(`API listening on http://localhost:${port}`);
    logConfigWarnings();
    startStaleOrderSweep();
  });

  // Hosts send SIGTERM on redeploy: stop accepting requests, then close the database pool cleanly.
  function shutdown(signal: string): void {
    console.log(`${signal} received, shutting down.`);
    server.close(() => {
      closeDb().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  console.error('Failed to start the server.', error);
  process.exit(1);
});
