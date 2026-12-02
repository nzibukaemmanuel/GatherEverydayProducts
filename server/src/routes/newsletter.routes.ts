import { Router } from 'express';
import { db } from '../db';
import { requireEmail } from '../lib/validate';

export const newsletterRouter = Router();

newsletterRouter.post('/', (req, res) => {
  const email = requireEmail(req.body ?? {});
  db.prepare('INSERT OR IGNORE INTO subscribers (email) VALUES (?)').run(email);
  // Same answer whether or not the address was already subscribed.
  res.status(201).json({ message: "Thanks for subscribing — you're on the list." });
});
