import { NextFunction, Request, Response, Router } from 'express';
import multer from 'multer';
import { db } from '../db';
import { ApiError } from '../lib/errors';
import { requireAdmin } from '../lib/auth';
import { imageUpload, MAX_IMAGE_BYTES, removeProductImage, saveProductImage } from '../lib/uploads';

export const productsRouter = Router();

const PRODUCT_COLUMNS = `
  p.sku, p.name, p.description, p.price, p.price_rwf AS priceRwf, p.icon, p.tint, p.badge, p.rating,
  p.featured, p.stock, p.image_path AS imageUrl, c.slug AS category
`;

productsRouter.get('/', (req, res) => {
  const { category, q, badge, featured } = req.query;
  const clauses: string[] = [];
  const params: Record<string, unknown> = {};

  if (typeof category === 'string') {
    clauses.push('c.slug = @category');
    params.category = category;
  }
  if (typeof badge === 'string') {
    clauses.push('p.badge = @badge');
    params.badge = badge;
  }
  if (typeof featured === 'string') {
    clauses.push('p.featured = @featured');
    params.featured = featured === 'true' || featured === '1' ? 1 : 0;
  }
  if (typeof q === 'string' && q.trim()) {
    clauses.push('(p.name LIKE @q OR p.description LIKE @q)');
    params.q = `%${q.trim()}%`;
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const products = db
    .prepare(
      `SELECT ${PRODUCT_COLUMNS} FROM products p JOIN categories c ON c.id = p.category_id ${where} ORDER BY p.id`,
    )
    .all(params);
  res.json(products);
});

productsRouter.get('/:sku', (req, res) => {
  const product = db
    .prepare(`SELECT ${PRODUCT_COLUMNS} FROM products p JOIN categories c ON c.id = p.category_id WHERE p.sku = ?`)
    .get(req.params.sku);
  if (!product) {
    throw new ApiError(404, 'Product not found.');
  }
  res.json(product);
});

function textField(body: Record<string, unknown>, field: string, max: number, required = true): string {
  const raw = body[field];
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (required && !value) throw new ApiError(400, `${field} is required.`);
  if (value.length > max) throw new ApiError(400, `${field} must be at most ${max} characters.`);
  return value;
}

function priceField(body: Record<string, unknown>, field: string, integer: boolean): number {
  const raw = body[field];
  const text = typeof raw === 'string' ? raw.trim() : '';
  const value = Number(text);
  if (!text || !Number.isFinite(value) || value <= 0 || value > 100_000_000) {
    throw new ApiError(400, `${field} must be a positive number.`);
  }
  if (integer && !Number.isInteger(value)) {
    throw new ApiError(400, `${field} must be a whole number.`);
  }
  return integer ? value : Math.round(value * 100) / 100;
}

function stockField(body: Record<string, unknown>): number {
  const raw = body.stock;
  const text = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
  const value = Number(text);
  if (!text || !Number.isInteger(value) || value < 0 || value > 1_000_000) {
    throw new ApiError(400, 'stock must be a whole number of 0 or more.');
  }
  return value;
}

function uploadPhoto(req: Request, res: Response, next: NextFunction): void {
  imageUpload.single('image')(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      const tooBig = error.code === 'LIMIT_FILE_SIZE';
      next(
        new ApiError(
          400,
          tooBig
            ? `The photo is too large. Maximum size is ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`
            : 'The photo could not be uploaded.',
        ),
      );
      return;
    }
    next(error);
  });
}

productsRouter.post('/', requireAdmin, uploadPhoto, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = textField(body, 'name', 120);
  const description = textField(body, 'description', 2000);
  const badge = textField(body, 'badge', 20, false) || null;
  const price = priceField(body, 'price', false);
  const priceRwf = priceField(body, 'priceRwf', true);
  const featured = body.featured === 'true' || body.featured === '1' ? 1 : 0;
  const stock = stockField(body);

  const category = db
    .prepare('SELECT id, icon, tint FROM categories WHERE slug = ?')
    .get(textField(body, 'category', 60)) as { id: number; icon: string; tint: string } | undefined;
  if (!category) throw new ApiError(400, 'Choose a valid category.');
  if (!req.file) throw new ApiError(400, 'A product photo is required.');

  const imagePath = saveProductImage(req.file);
  try {
    const sku = db.transaction(() => {
      const last = db
        .prepare(`SELECT MAX(CAST(SUBSTR(sku, 4) AS INTEGER)) AS n FROM products WHERE sku GLOB 'GT-[0-9]*'`)
        .get() as { n: number | null };
      const next = `GT-${String((last.n ?? 0) + 1).padStart(4, '0')}`;
      db.prepare(
        `INSERT INTO products (sku, name, description, price, price_rwf, icon, tint, badge, rating,
                               category_id, featured, image_path, stock)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
      ).run(next, name, description, price, priceRwf, category.icon, category.tint, badge, category.id, featured, imagePath, stock);
      return next;
    })();

    const product = db
      .prepare(`SELECT ${PRODUCT_COLUMNS} FROM products p JOIN categories c ON c.id = p.category_id WHERE p.sku = ?`)
      .get(sku);
    res.status(201).json(product);
  } catch (error) {
    removeProductImage(imagePath);
    throw error;
  }
});

productsRouter.put('/:sku', requireAdmin, uploadPhoto, (req, res) => {
  const existing = db.prepare('SELECT id, image_path FROM products WHERE sku = ?').get(req.params.sku) as
    | { id: number; image_path: string | null }
    | undefined;
  if (!existing) throw new ApiError(404, 'Product not found.');

  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = textField(body, 'name', 120);
  const description = textField(body, 'description', 2000);
  const badge = textField(body, 'badge', 20, false) || null;
  const price = priceField(body, 'price', false);
  const priceRwf = priceField(body, 'priceRwf', true);
  const featured = body.featured === 'true' || body.featured === '1' ? 1 : 0;
  const stock = stockField(body);
  const category = db
    .prepare('SELECT id, icon, tint FROM categories WHERE slug = ?')
    .get(textField(body, 'category', 60)) as { id: number; icon: string; tint: string } | undefined;
  if (!category) throw new ApiError(400, 'Choose a valid category.');

  const newImage = req.file ? saveProductImage(req.file) : null;
  try {
    db.prepare(
      `UPDATE products SET name = ?, description = ?, badge = ?, price = ?, price_rwf = ?, featured = ?,
         stock = ?, category_id = ?, icon = ?, tint = ?, image_path = COALESCE(?, image_path)
       WHERE id = ?`,
    ).run(name, description, badge, price, priceRwf, featured, stock, category.id, category.icon, category.tint, newImage, existing.id);
  } catch (error) {
    if (newImage) removeProductImage(newImage);
    throw error;
  }
  if (newImage && existing.image_path) removeProductImage(existing.image_path);

  res.json(
    db
      .prepare(`SELECT ${PRODUCT_COLUMNS} FROM products p JOIN categories c ON c.id = p.category_id WHERE p.sku = ?`)
      .get(req.params.sku),
  );
});

productsRouter.delete('/:sku', requireAdmin, (req, res) => {
  const existing = db.prepare('SELECT id, image_path FROM products WHERE sku = ?').get(req.params.sku) as
    | { id: number; image_path: string | null }
    | undefined;
  if (!existing) throw new ApiError(404, 'Product not found.');
  db.prepare('DELETE FROM products WHERE id = ?').run(existing.id);
  if (existing.image_path) removeProductImage(existing.image_path);
  res.status(204).end();
});
