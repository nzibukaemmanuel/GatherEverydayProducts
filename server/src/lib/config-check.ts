/** Logs anything important that is missing from the environment so deploy problems are obvious. */
export function logConfigWarnings(): void {
  const production = process.env.NODE_ENV === 'production';
  const warn = (message: string) => console.warn(`[config] ${message}`);

  if (!process.env.ADMIN_EMAILS) warn('ADMIN_EMAILS is empty, so nobody can manage products or orders.');
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    warn('SMTP is not configured: password reset and order emails are only logged to the console.');
  }
  if (!process.env.PAYPACK_CLIENT_ID || !process.env.PAYPACK_CLIENT_SECRET) {
    warn('Paypack credentials are missing, so mobile money payments will fail.');
  }
  if (production && !process.env.APP_URL) {
    warn('APP_URL is not set: emailed links fall back to the request origin and CORS is open to any site.');
  }
  if (production && !process.env.S3_BUCKET) {
    warn('S3_BUCKET is not set: product photos are stored on local disk and are lost on redeploy.');
  }
  if (process.env.S3_BUCKET && !process.env.S3_PUBLIC_URL && !process.env.S3_ENDPOINT && !process.env.S3_REGION) {
    warn('S3_REGION (or S3_PUBLIC_URL) is not set: photo URLs may be wrong.');
  }
}
