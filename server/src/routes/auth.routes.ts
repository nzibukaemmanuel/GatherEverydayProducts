import crypto from 'node:crypto';
import { Router } from 'express';
import { db, isUniqueViolation, transaction } from '../db';
import { ApiError } from '../lib/errors';
import { requireEmail, requireStrongPassword, requireString } from '../lib/validate';
import { hashPassword, isAdminEmail, requireAuth, signToken, verifyPassword } from '../lib/auth';
import { sendPasswordResetEmail } from '../lib/mailer';

export const authRouter = Router();

const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

interface UserRow {
  id: number;
  name: string;
  email: string;
  password_hash: string;
}

interface PasswordResetRow {
  id: number;
  user_id: number;
  expires_at: Date;
}

function hashResetToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

authRouter.post('/signup', async (req, res) => {
  const name = requireString(req.body, 'name');
  const email = requireEmail(req.body);
  const password = requireStrongPassword(req.body);

  const existing = await db.get('SELECT id FROM users WHERE email = $1', [email]);
  if (existing) {
    throw new ApiError(409, 'An account with that email already exists.');
  }

  let id: number;
  try {
    const created = await db.get<{ id: number }>(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
      [name, email, hashPassword(password)],
    );
    id = created!.id;
  } catch (error) {
    // Two sign-ups with the same email raced past the check above.
    if (isUniqueViolation(error)) throw new ApiError(409, 'An account with that email already exists.');
    throw error;
  }

  const user = { id, name, email, isAdmin: isAdminEmail(email) };
  res.status(201).json({ token: signToken(user), user });
});

authRouter.post('/login', async (req, res) => {
  const email = requireEmail(req.body);
  const password = requireString(req.body, 'password');

  const row = await db.get<UserRow>('SELECT id, name, email, password_hash FROM users WHERE email = $1', [
    email,
  ]);

  if (!row || !verifyPassword(password, row.password_hash)) {
    throw new ApiError(401, 'Incorrect email or password.');
  }

  const user = { id: row.id, name: row.name, email: row.email, isAdmin: isAdminEmail(row.email) };
  res.json({ token: signToken(user), user });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: { ...req.user, isAdmin: isAdminEmail(req.user!.email) } });
});

authRouter.put('/me', requireAuth, async (req, res) => {
  const name = requireString(req.body ?? {}, 'name');
  if (name.length > 100) throw new ApiError(400, 'Name must be at most 100 characters.');
  await db.run('UPDATE users SET name = $1 WHERE id = $2', [name, req.user!.id]);
  const user = { id: req.user!.id, name, email: req.user!.email, isAdmin: isAdminEmail(req.user!.email) };
  res.json({ token: signToken(user), user });
});

authRouter.post('/change-password', requireAuth, async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const currentPassword = requireString(body, 'currentPassword');
  const newPassword = requireStrongPassword(body, 'newPassword');

  const row = await db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [
    req.user!.id,
  ]);
  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    throw new ApiError(400, 'Your current password is incorrect.');
  }
  await db.run('UPDATE users SET password_hash = $1 WHERE id = $2', [
    hashPassword(newPassword),
    req.user!.id,
  ]);
  res.json({ message: 'Password updated.' });
});

authRouter.post('/forgot-password', async (req, res) => {
  const email = requireEmail(req.body);

  const user = await db.get<{ id: number }>('SELECT id FROM users WHERE email = $1', [email]);

  if (user) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

    await transaction(async (tx) => {
      await tx.run('DELETE FROM password_resets WHERE user_id = $1', [user.id]);
      await tx.run('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, $3)', [
        user.id,
        hashResetToken(token),
        expiresAt,
      ]);
    });

    const origin = process.env.APP_URL || req.headers.origin || `http://localhost:${process.env.PORT || 3000}`;
    await sendPasswordResetEmail(email, `${origin}/reset-password?token=${token}`);
  }

  res.json({ message: "If an account exists for that email, we've sent a reset link." });
});

authRouter.get('/reset-password/validate', async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  const row = token
    ? await db.get<PasswordResetRow>(
        'SELECT id, user_id, expires_at FROM password_resets WHERE token_hash = $1',
        [hashResetToken(token)],
      )
    : undefined;

  res.json({ valid: !!row && row.expires_at.getTime() > Date.now() });
});

authRouter.post('/reset-password', async (req, res) => {
  const token = requireString(req.body, 'token');
  const password = requireStrongPassword(req.body);

  const row = await db.get<PasswordResetRow>(
    'SELECT id, user_id, expires_at FROM password_resets WHERE token_hash = $1',
    [hashResetToken(token)],
  );

  if (!row || row.expires_at.getTime() < Date.now()) {
    throw new ApiError(400, 'This reset link is invalid or has expired.');
  }

  await transaction(async (tx) => {
    await tx.run('UPDATE users SET password_hash = $1 WHERE id = $2', [hashPassword(password), row.user_id]);
    await tx.run('DELETE FROM password_resets WHERE id = $1', [row.id]);
  });

  res.json({ message: 'Password updated.' });
});
