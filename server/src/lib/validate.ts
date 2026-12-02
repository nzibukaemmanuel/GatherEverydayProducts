import { ApiError } from './errors';

export function requireString(body: Record<string, unknown>, field: string, minLength = 1): string {
  const value = body[field];
  if (typeof value !== 'string' || value.trim().length < minLength) {
    throw new ApiError(400, `${field} is required.`);
  }
  return value.trim();
}

export function requireEmail(body: Record<string, unknown>, field = 'email'): string {
  const value = requireString(body, field);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    throw new ApiError(400, 'Enter a valid email address.');
  }
  return value.toLowerCase();
}

export function requirePositiveNumber(body: Record<string, unknown>, field: string): number {
  const value = body[field];
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new ApiError(400, `${field} must be a positive number.`);
  }
  return value;
}

/** At least 8 characters with a letter and a number. */
export function requireStrongPassword(body: Record<string, unknown>, field = 'password'): string {
  const value = requireString(body, field, 8);
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    throw new ApiError(400, 'Password must include at least one letter and one number.');
  }
  return value;
}

const MAX_ID = 2_147_483_647;

/** Parses a numeric id from a URL or body. Returns null when it isn't a valid Postgres integer id. */
export function parseId(value: unknown): number | null {
  const id = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isSafeInteger(id) && id > 0 && id <= MAX_ID ? id : null;
}
