import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import fs from 'fs';
import path from 'path';
import { db } from './db';
import { adminRouter } from './routes/admin.routes';
import { authRouter } from './routes/auth.routes';
import { contactRouter } from './routes/contact.routes';
import { newsletterRouter } from './routes/newsletter.routes';
import { categoriesRouter } from './routes/categories.routes';
import { ordersRouter } from './routes/orders.routes';
import { paymentsRouter } from './routes/payments.routes';
import { productsRouter } from './routes/products.routes';
import { logConfigWarnings } from './lib/config-check';
import { errorHandler } from './lib/errors';
import { startStaleOrderSweep } from './lib/stale-orders';
import { authLimiter, corsOptions, formLimiter, resetLimiter } from './lib/security';
import { UPLOAD_DIR } from './lib/uploads';

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors(corsOptions()));
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', uptime: Math.round(process.uptime()) });
});

app.use('/api/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', immutable: true }));
app.use('/api/categories', categoriesRouter);
app.use('/api/products', productsRouter);
app.use('/api/auth/forgot-password', resetLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/signup', authLimiter);
app.use('/api/auth', authRouter);
app.use('/api/orders/track', formLimiter);
app.use('/api/orders', ordersRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/admin', adminRouter);
app.use('/api/newsletter', formLimiter, newsletterRouter);
app.use('/api/contact', formLimiter, contactRouter);

const browserDist =
  process.env.CLIENT_DIST || path.join(__dirname, '..', '..', 'dist', 'gather-ecommerce', 'browser');
if (fs.existsSync(browserDist)) {
  app.use(express.static(browserDist));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) {
      next();
      return;
    }
    res.sendFile(path.join(browserDist, 'index.html'));
  });
}

app.use(errorHandler);

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
  logConfigWarnings();
  startStaleOrderSweep();
});

// Hosts send SIGTERM on redeploy: stop accepting requests, then close the database cleanly.
function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down.`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
