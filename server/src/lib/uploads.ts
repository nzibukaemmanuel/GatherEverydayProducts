import crypto from 'node:crypto';
import multer from 'multer';
import { ApiError } from './errors';
import { getStorage } from './storage';

export { UPLOAD_DIR } from './storage';

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
export const MAX_PRODUCT_IMAGES = 6;

/** Held in memory so the real file type can be checked before anything is stored. */
export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES, files: MAX_PRODUCT_IMAGES },
});

type ImageType = { extension: 'jpg' | 'png' | 'webp'; contentType: string };

/** Identifies JPEG, PNG and WebP from the file's leading bytes, ignoring the client's claims. */
export function detectImageType(buffer: Buffer): ImageType | null {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { extension: 'jpg', contentType: 'image/jpeg' };
  }
  if (
    buffer.length > 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { extension: 'png', contentType: 'image/png' };
  }
  if (
    buffer.length > 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { extension: 'webp', contentType: 'image/webp' };
  }
  return null;
}

/** Validates and stores an uploaded image, returning its public URL. */
export async function saveProductImage(file: Express.Multer.File): Promise<string> {
  const type = detectImageType(file.buffer);
  if (!type) {
    throw new ApiError(400, 'The photo must be a JPG, PNG or WebP image.');
  }
  return getStorage().put(`${crypto.randomUUID()}.${type.extension}`, file.buffer, type.contentType);
}

/** Deletes a stored photo. Failing to delete must never fail the request, so errors are only logged. */
export async function removeProductImage(imageUrl: string): Promise<void> {
  try {
    await getStorage().remove(imageUrl);
  } catch (error) {
    console.error('[storage] could not remove photo', imageUrl, error);
  }
}
