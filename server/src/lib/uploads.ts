import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { ApiError } from './errors';

// UPLOAD_DIR lets a host store product photos on a persistent volume.
export const UPLOAD_DIR =
  process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads', 'products');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

/** Held in memory so the real file type can be checked before anything touches the disk. */
export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
});

/** Identifies JPEG, PNG and WebP from the file's leading bytes, ignoring the client's claims. */
function detectImageExtension(buffer: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (
    buffer.length > 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'png';
  }
  if (
    buffer.length > 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

/** Validates and stores an uploaded image, returning its public URL path. */
export function saveProductImage(file: Express.Multer.File): string {
  const extension = detectImageExtension(file.buffer);
  if (!extension) {
    throw new ApiError(400, 'The photo must be a JPG, PNG or WebP image.');
  }
  const fileName = `${crypto.randomUUID()}.${extension}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, fileName), file.buffer);
  return `/api/uploads/${fileName}`;
}

export function removeProductImage(imagePath: string): void {
  const fileName = path.basename(imagePath);
  fs.rmSync(path.join(UPLOAD_DIR, fileName), { force: true });
}
