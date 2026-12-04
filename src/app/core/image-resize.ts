/** Longest side, in pixels, that a product photo needs. Bigger photos are shrunk before upload. */
export const MAX_PHOTO_SIDE = 1600;

/** Works out the size an image should be shrunk to, never enlarging it. */
export function fitWithin(width: number, height: number, maxSide = MAX_PHOTO_SIDE): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const scale = maxSide / longest;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * Shrinks a large photo (phone photos are often 5 MB+) to a web-sized WebP/JPEG. Returns the
 * original file if it is already small, or if the browser can't decode it.
 */
export async function shrinkPhoto(file: File, maxSide = MAX_PHOTO_SIDE): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file);
    const target = fitWithin(bitmap.width, bitmap.height, maxSide);
    const alreadySmall = target.width === bitmap.width && file.size <= 1024 * 1024;
    if (alreadySmall) {
      bitmap.close();
      return file;
    }
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;
    const context = canvas.getContext('2d');
    if (!context) {
      bitmap.close();
      return file;
    }
    context.drawImage(bitmap, 0, 0, target.width, target.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp' });
  } catch {
    return file;
  }
}
