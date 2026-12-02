import fs from 'node:fs/promises';
import path from 'node:path';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/** Where uploaded product photos live. Returns and accepts the public URL stored in the database. */
export interface Storage {
  readonly kind: 'local' | 's3';
  put(fileName: string, data: Buffer, contentType: string): Promise<string>;
  remove(publicUrl: string): Promise<void>;
}

const LOCAL_URL_PREFIX = '/api/uploads/';

// UPLOAD_DIR is only used by the local driver (development, or tests).
export const UPLOAD_DIR =
  process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads', 'products');

function createLocalStorage(): Storage {
  return {
    kind: 'local',
    async put(fileName, data) {
      await fs.mkdir(UPLOAD_DIR, { recursive: true });
      await fs.writeFile(path.join(UPLOAD_DIR, fileName), data);
      return `${LOCAL_URL_PREFIX}${fileName}`;
    },
    async remove(publicUrl) {
      if (!publicUrl.startsWith(LOCAL_URL_PREFIX)) return;
      await fs.rm(path.join(UPLOAD_DIR, path.basename(publicUrl)), { force: true });
    },
  };
}

function trimSlashes(value: string): string {
  return value.replace(/\/+$/, '');
}

function createS3Storage(): Storage {
  const bucket = process.env.S3_BUCKET!;
  const region = process.env.S3_REGION || 'auto';
  const endpoint = process.env.S3_ENDPOINT || undefined;
  const client = new S3Client({
    region,
    endpoint,
    // MinIO and most self-hosted S3 services need path-style URLs; AWS and R2 do not.
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
    credentials:
      process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY
        ? {
            accessKeyId: process.env.S3_ACCESS_KEY_ID,
            secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
          }
        : undefined,
  });

  const publicBase = trimSlashes(
    process.env.S3_PUBLIC_URL ||
      (endpoint
        ? `${trimSlashes(endpoint)}/${bucket}`
        : `https://${bucket}.s3.${region}.amazonaws.com`),
  );
  const keyFor = (fileName: string) => `products/${fileName}`;

  return {
    kind: 's3',
    async put(fileName, data, contentType) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: keyFor(fileName),
          Body: data,
          ContentType: contentType,
          // File names are random UUIDs, so a stored photo never changes.
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
      return `${publicBase}/${keyFor(fileName)}`;
    },
    async remove(publicUrl) {
      if (publicUrl.startsWith(LOCAL_URL_PREFIX)) {
        // A photo uploaded before storage moved to S3.
        await createLocalStorage().remove(publicUrl);
        return;
      }
      if (!publicUrl.startsWith(`${publicBase}/`)) return;
      await client.send(
        new DeleteObjectCommand({ Bucket: bucket, Key: keyFor(path.basename(publicUrl)) }),
      );
    },
  };
}

let cached: Storage | null = null;

/** S3-compatible storage when S3_BUCKET is set, otherwise local disk. */
export function getStorage(): Storage {
  cached ??= process.env.S3_BUCKET ? createS3Storage() : createLocalStorage();
  return cached;
}
