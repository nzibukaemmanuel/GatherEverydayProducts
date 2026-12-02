import { NextFunction, Request, Response, Router } from 'express';
import multer from 'multer';
import { db, transaction } from '../db';
import { ApiError } from '../lib/errors';
import { requireAdmin } from '../lib/auth';
import { imageUpload, MAX_IMAGE_BYTES, removeProductImage, saveProductImage } from '../lib/uploads';

export const productsRouter = Router();

// Aliases are quoted because Postgres lowercases unquoted names.
const PRODUCT_COLUMNS = `
  p.sku, p.name, p.description, p.price, p.price_rwf AS "priceRwf", p.icon, p.tint, p.badge, p.rating,
  p.featured, p.stock, p.subcategory, p.image_path AS "imageUrl", c.slug AS category
`;
const PRODUCT_FROM = 'FROM products p JOIN categories c ON c.id = p.category_id';

const SKU_LOCK_ID = 727275;

async function findProduct(sku: string) {
  return db.get(`SELECT ${PRODUCT_COLUMNS} ${PRODUCT_FROM} WHERE p.sku = $1`, [sku]);
}

productsRouter.get('/', async (req, res) => {
  const { category, sub, q, badge, featured } = req.query;
  const clauses: string[] = [];
  const params: unknown[] = [];
  const bind = (value: unknown) => `$${params.push(value)}`;

  if (typeof category === 'string') clauses.push(`c.slug = ${bind(category)}`);
  if (typeof sub === 'string' && sub) clauses.push(`p.subcategory = ${bind(sub)}`);
  if (typeof badge === 'string') clauses.push(`p.badge = ${bind(badge)}`);
  if (typeof featured === 'string') {
    clauses.push(`p.featured = ${bind(featured === 'true' || featured === '1' ? 1 : 0)}`);
  }
  if (typeof q === 'string' && q.trim()) {
    const pattern = bind(`%${q.trim()}%`);
    clauses.push(`(p.name ILIKE ${pattern} OR p.description ILIKE ${pattern})`);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  res.json(await db.all(`SELECT ${PRODUCT_COLUMNS} ${PRODUCT_FROM} ${where} ORDER BY p.id`, params));
});

productsRouter.get('/:sku', async (req, res) => {
  const product = await findProduct(req.params.sku);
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

interface ProductFields {
  name: string;
  description: string;
  badge: string | null;
  subcategory: string | null;
  price: number;
  priceRwf: number;
  featured: number;
  stock: number;
  category: { id: number; icon: string; tint: string };
}

async function readProductFields(body: Record<string, unknown>): Promise<ProductFields> {
  const name = textField(body, 'name', 120);
  const description = textField(body, 'description', 2000);
  const badge = textField(body, 'badge', 20, false) || null;
  const subcategory = textField(body, 'subcategory', 60, false) || null;
  const price = priceField(body, 'price', false);
  const priceRwf = priceField(body, 'priceRwf', true);
  const featured = body.featured === 'true' || body.featured === '1' ? 1 : 0;
  const stock = stockField(body);
  const category = await db.get<{ id: number; icon: string; tint: string }>(
    'SELECT id, icon, tint FROM categories WHERE slug = $1',
    [textField(body, 'category', 60)],
  );
  if (!category) throw new ApiError(400, 'Choose a valid category.');
  return { name, description, badge, subcategory, price, priceRwf, featured, stock, category };
}

productsRouter.post('/', requireAdmin, uploadPhoto, async (req, res) => {
  const fields = await readProductFields((req.body ?? {}) as Record<string, unknown>);
  if (!req.file) throw new ApiError(400, 'A product photo is required.');

  const imageUrl = await saveProductImage(req.file);
  try {
    const sku = await transaction(async (tx) => {
      // Serialises SKU numbering so two admins adding products at once can't pick the same number.
      await tx.run('SELECT pg_advisory_xact_lock($1)', [SKU_LOCK_ID]);
      const last = await tx.get<{ n: number | null }>(
        `SELECT MAX(SUBSTR(sku, 4)::int) AS n FROM products WHERE sku ~ '^GT-[0-9]+$'`,
      );
      const next = `GT-${String((last?.n ?? 0) + 1).padStart(4, '0')}`;
      await tx.run(
        `INSERT INTO products (sku, name, description, price, price_rwf, icon, tint, badge, rating,
                               category_id, featured, image_path, stock, subcategory)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, $10, $11, $12, $13)`,
        [
          next,
          fields.name,
          fields.description,
          fields.price,
          fields.priceRwf,
          fields.category.icon,
          fields.category.tint,
          fields.badge,
          fields.category.id,
          fields.featured,
          imageUrl,
          fields.stock,
          fields.subcategory,
        ],
      );
      return next;
    });

    res.status(201).json(await findProduct(sku));
  } catch (error) {
    await removeProductImage(imageUrl);
    throw error;
  }
});

productsRouter.put('/:sku', requireAdmin, uploadPhoto, async (req, res) => {
  const existing = await db.get<{ id: number; image_path: string | null }>(
    'SELECT id, image_path FROM products WHERE sku = $1',
    [req.params.sku],
  );
  if (!existing) throw new ApiError(404, 'Product not found.');

  const fields = await readProductFields((req.body ?? {}) as Record<string, unknown>);

  const newImage = req.file ? await saveProductImage(req.file) : null;
  try {
    await db.run(
      `UPDATE products SET name = $1, description = $2, badge = $3, price = $4, price_rwf = $5,
         featured = $6, stock = $7, category_id = $8, icon = $9, tint = $10,
         image_path = COALESCE($11, image_path), subcategory = $12
       WHERE id = $13`,
      [
        fields.name,
        fields.description,
        fields.badge,
        fields.price,
        fields.priceRwf,
        fields.featured,
        fields.stock,
        fields.category.id,
        fields.category.icon,
        fields.category.tint,
        newImage,
        fields.subcategory,
        existing.id,
      ],
    );
  } catch (error) {
    if (newImage) await removeProductImage(newImage);
    throw error;
  }
  if (newImage && existing.image_path) await removeProductImage(existing.image_path);

  res.json(await findProduct(String(req.params.sku)));
});

productsRouter.delete('/:sku', requireAdmin, async (req, res) => {
  const existing = await db.get<{ id: number; image_path: string | null }>(
    'SELECT id, image_path FROM products WHERE sku = $1',
    [req.params.sku],
  );
  if (!existing) throw new ApiError(404, 'Product not found.');
  await db.run('DELETE FROM products WHERE id = $1', [existing.id]);
  if (existing.image_path) await removeProductImage(existing.image_path);
  res.status(204).end();
});
