import { CorsOptions } from 'cors';
import { rateLimit } from 'express-rate-limit';

function limiter(windowMinutes: number, max: number, message: string) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { message },
  });
}

/** Slows down password guessing on sign-in and sign-up. */
export const authLimiter = limiter(15, 30, 'Too many attempts. Please try again in a few minutes.');

/** Password reset emails are cheap to abuse, so keep this tighter. */
export const resetLimiter = limiter(15, 8, 'Too many reset requests. Please try again later.');

/** Public forms (newsletter, contact, order tracking). */
export const formLimiter = limiter(15, 20, 'Too many requests. Please try again later.');

/** In production only APP_URL may call the API from a browser; in development anything goes. */
export function corsOptions(): CorsOptions {
  const allowed = (process.env.APP_URL ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (allowed.length === 0) return {};
  return { origin: allowed };
}
