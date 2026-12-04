import { NextFunction, Request, Response, Router } from 'express';
import multer from 'multer';
import { db, transaction } from '../db';
import { ApiError } from '../lib/errors';
import { requireAdmin } from '../lib/auth';
import {
  imageUpload,
  MAX_IMAGE_BYTES,
  MAX_PRODUCT_IMAGES,
  removeProductImage,
  saveProductImage,
} from '../lib/uploads';

export const productsRouter = Router();

// Aliases are quoted because Postgres lowercases unquoted names.
const PRODUCT_COLUMNS = `
  p.sku, p.name, p.description, p.price, p.price_rwf AS "priceRwf", p.icon, p.tint, p.badge, p.rating,
  p.featured, p.stock, p.subcategory,
  COALESCE((SELECT json_agg(i.url ORDER BY i.position, i.id) FROM product_images i WHERE i.product_id = p.id), '[]'::json) AS images, p.image_path AS "imageUrl", c.slug AS category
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
  // 'images' takes several photos; 'image' (a single photo) is still accepted.
  imageUpload.fields([
    { name: 'images', maxCount: MAX_PRODUCT_IMAGES },
    { name: 'image', maxCount: 1 },
  ])(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      const tooBig = error.code === 'LIMIT_FILE_SIZE';
      next(
        new ApiError(
          400,
          tooBig
            ? `The photo is too large. Maximum size is ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`
            : `Upload at most ${MAX_PRODUCT_IMAGES} photos, each up to ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`,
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

/** Every photo sent with the request, in the order it was sent. */
function uploadedFiles(req: Request): Express.Multer.File[] {
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  return [...(files?.images ?? []), ...(files?.image ?? [])];
}

/** The list of photo URLs an admin asked to remove, sent as a JSON array. */
function removedUrls(body: Record<string, unknown>): string[] {
  const raw = body.removeImages;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((url): url is string => typeof url === 'string') : [];
  } catch {
    throw new ApiError(400, 'removeImages must be a JSON list of photo URLs.');
  }
}

async function storeAll(files: Express.Multer.File[]): Promise<string[]> {
  const saved: string[] = [];
  try {
    for (const file of files) saved.push(await saveProductImage(file));
    return saved;
  } catch (error) {
    await Promise.all(saved.map(removeProductImage));
    throw error;
  }
}

productsRouter.post('/', requireAdmin, uploadPhoto, async (req, res) => {
  const fields = await readProductFields((req.body ?? {}) as Record<string, unknown>);
  const files = uploadedFiles(req);
  if (files.length === 0) throw new ApiError(400, 'A product photo is required.');

  const urls = await storeAll(files);
  try {
    const sku = await transaction(async (tx) => {
      // Serialises SKU numbering so two admins adding products at once can't pick the same number.
      await tx.run('SELECT pg_advisory_xact_lock($1)', [SKU_LOCK_ID]);
      const last = await tx.get<{ n: number | null }>(
        `SELECT MAX(SUBSTR(sku, 4)::int) AS n FROM products WHERE sku ~ '^GT-[0-9]+$'`,
      );
      const next = `GT-${String((last?.n ?? 0) + 1).padStart(4, '0')}`;
      const inserted = await tx.get<{ id: number }>(
        `INSERT INTO products (sku, name, description, price, price_rwf, icon, tint, badge, rating,
                               category_id, featured, image_path, stock, subcategory)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, $10, $11, $12, $13) RETURNING id`,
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
          urls[0],
          fields.stock,
          fields.subcategory,
        ],
      );
      for (const [position, url] of urls.entries()) {
        await tx.run('INSERT INTO product_images (product_id, url, position) VALUES ($1, $2, $3)', [
          inserted!.id,
          url,
          position,
        ]);
      }
      return next;
    });

    res.status(201).json(await findProduct(sku));
  } catch (error) {
    await Promise.all(urls.map(removeProductImage));
    throw error;
  }
});

productsRouter.put('/:sku', requireAdmin, uploadPhoto, async (req, res) => {
  const existing = await db.get<{ id: number }>('SELECT id FROM products WHERE sku = $1', [req.params.sku]);
  if (!existing) throw new ApiError(404, 'Product not found.');

  const body = (req.body ?? {}) as Record<string, unknown>;
  const fields = await readProductFields(body);
  const files = uploadedFiles(req);

  const current = await db.all<{ url: string }>(
    'SELECT url FROM product_images WHERE product_id = $1 ORDER BY position, id',
    [existing.id],
  );
  const toRemove = removedUrls(body).filter((url) => current.some((image) => image.url === url));
  const remaining = current.length - toRemove.length + files.length;
  if (remaining < 1) throw new ApiError(400, 'A product needs at least one photo.');
  if (remaining > MAX_PRODUCT_IMAGES) {
    throw new ApiError(400, `A product can have at most ${MAX_PRODUCT_IMAGES} photos.`);
  }

  const added = await storeAll(files);
  try {
    await transaction(async (tx) => {
      await tx.run(
        `UPDATE products SET name = $1, description = $2, badge = $3, price = $4, price_rwf = $5,
           featured = $6, stock = $7, category_id = $8, icon = $9, tint = $10, subcategory = $11
         WHERE id = $12`,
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
          fields.subcategory,
          existing.id,
        ],
      );
      for (const url of toRemove) {
        await tx.run('DELETE FROM product_images WHERE product_id = $1 AND url = $2', [existing.id, url]);
      }
      const last = await tx.get<{ n: number | null }>(
        'SELECT MAX(position) AS n FROM product_images WHERE product_id = $1',
        [existing.id],
      );
      let position = (last?.n ?? -1) + 1;
      for (const url of added) {
        await tx.run('INSERT INTO product_images (product_id, url, position) VALUES ($1, $2, $3)', [
          existing.id,
          url,
          position++,
        ]);
      }
      // The first photo is the cover shown on cards and in order lists.
      await tx.run(
        `UPDATE products SET image_path =
           (SELECT url FROM product_images WHERE product_id = $1 ORDER BY position, id LIMIT 1)
         WHERE id = $1`,
        [existing.id],
      );
    });
  } catch (error) {
    await Promise.all(added.map(removeProductImage));
    throw error;
  }
  await Promise.all(toRemove.map(removeProductImage));

  res.json(await findProduct(String(req.params.sku)));
});

productsRouter.delete('/:sku', requireAdmin, async (req, res) => {
  const existing = await db.get<{ id: number; image_path: string | null }>(
    'SELECT id, image_path FROM products WHERE sku = $1',
    [req.params.sku],
  );
  if (!existing) throw new ApiError(404, 'Product not found.');
  const images = await db.all<{ url: string }>('SELECT url FROM product_images WHERE product_id = $1', [
    existing.id,
  ]);
  await db.run('DELETE FROM products WHERE id = $1', [existing.id]);
  const urls = new Set(images.map((image) => image.url));
  if (existing.image_path) urls.add(existing.image_path);
  await Promise.all([...urls].map(removeProductImage));
  res.status(204).end();
});
