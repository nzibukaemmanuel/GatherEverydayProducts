import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import fs from 'fs';
import path from 'path';
import './db';
import { adminRouter } from './routes/admin.routes';
import { authRouter } from './routes/auth.routes';
import { contactRouter } from './routes/contact.routes';
import { newsletterRouter } from './routes/newsletter.routes';
import { categoriesRouter } from './routes/categories.routes';
import { ordersRouter } from './routes/orders.routes';
import { paymentsRouter } from './routes/payments.routes';
import { productsRouter } from './routes/products.routes';
import { errorHandler } from './lib/errors';
import { startStaleOrderSweep } from './lib/stale-orders';
import { UPLOAD_DIR } from './lib/uploads';

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', uptime: Math.round(process.uptime()) });
});

app.use('/api/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', immutable: true }));
app.use('/api/categories', categoriesRouter);
app.use('/api/products', productsRouter);
app.use('/api/auth', authRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/admin', adminRouter);
app.use('/api/newsletter', newsletterRouter);
app.use('/api/contact', contactRouter);

const browserDist = path.join(__dirname, '..', '..', 'dist', 'gather-ecommerce', 'browser');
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
app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
  startStaleOrderSweep();
});
