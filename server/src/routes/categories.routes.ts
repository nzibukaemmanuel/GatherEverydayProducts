import { Router } from 'express';
import { db } from '../db';

export const categoriesRouter = Router();

categoriesRouter.get('/', async (_req, res) => {
  res.json(await db.all('SELECT slug, name, icon, tint FROM categories ORDER BY name'));
});
