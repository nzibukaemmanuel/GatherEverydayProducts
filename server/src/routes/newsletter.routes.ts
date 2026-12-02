import { Router } from 'express';
import { db } from '../db';
import { requireEmail } from '../lib/validate';

export const newsletterRouter = Router();

newsletterRouter.post('/', async (req, res) => {
  const email = requireEmail(req.body ?? {});
  await db.run('INSERT INTO subscribers (email) VALUES ($1) ON CONFLICT (email) DO NOTHING', [email]);
  // Same answer whether or not the address was already subscribed.
  res.status(201).json({ message: "Thanks for subscribing — you're on the list." });
});
