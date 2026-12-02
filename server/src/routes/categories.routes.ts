import { Router } from 'express';
import { db, isUniqueViolation } from '../db';
import { ApiError } from '../lib/errors';
import { requireAdmin } from '../lib/auth';

export const categoriesRouter = Router();

const TINTS = ['accent', 'teal', 'sand'];

categoriesRouter.get('/', async (_req, res) => {
  res.json(await db.all('SELECT slug, name, icon, tint FROM categories ORDER BY name'));
});

function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

categoriesRouter.post('/', requireAdmin, async (req, res) => {
  const raw = (req.body as { name?: unknown } | undefined)?.name;
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > 40) {
    throw new ApiError(400, 'A category name must be 2 to 40 characters.');
  }
  const slug = slugify(name);
  if (!slug) throw new ApiError(400, 'Use letters or numbers in the category name.');

  const count = await db.get<{ n: number }>('SELECT COUNT(*)::int AS n FROM categories');
  const tint = TINTS[(count?.n ?? 0) % TINTS.length];
  try {
    const created = await db.get(
      `INSERT INTO categories (slug, name, icon, tint) VALUES ($1, $2, 'bag', $3)
       RETURNING slug, name, icon, tint`,
      [slug, name, tint],
    );
    res.status(201).json(created);
  } catch (error) {
    if (isUniqueViolation(error)) throw new ApiError(409, 'A category with that name already exists.');
    throw error;
  }
});
