# Deploying Gather

The app ships as one stateless Docker image: the API serves the built Angular client and the `/api` routes on port `3000`. Everything that must survive a redeploy lives outside the container:

- **Postgres** holds accounts, products, orders and payments (`DATABASE_URL`).
- **S3-compatible object storage** holds product photos (`S3_*`): AWS S3, Cloudflare R2, Backblaze B2, MinIO, and so on.

Because the container keeps no state, you can run several instances behind a load balancer and redeploy freely. The schema is created and upgraded automatically on boot (versioned migrations, safe to start many instances at once), and an empty database is seeded with the starter catalogue.

## Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection string. Managed hosts usually need TLS: add `?sslmode=require` or set `DATABASE_SSL=true`. |
| `JWT_SECRET` | yes | Long random string. The server refuses to start in production without it. |
| `APP_URL` | yes | Public URL, e.g. `https://gather.onrender.com`. Used in emailed links and as the only allowed browser origin. |
| `ADMIN_EMAILS` | yes | Comma-separated emails that get admin access (they must also register an account). |
| `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | yes (production) | Without `S3_BUCKET` photos are written to the container's disk and **lost on redeploy**. |
| `S3_ENDPOINT` | non-AWS | Required for R2, B2, MinIO and similar. Leave empty for AWS S3. |
| `S3_PUBLIC_URL` | recommended | Public base URL photos are served from (the bucket's public URL or a CDN). Defaults to the AWS/endpoint URL. |
| `S3_FORCE_PATH_STYLE` | MinIO | Set `true` for MinIO and some self-hosted services. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | recommended | Without them, password-reset and order emails are only printed to the logs. |
| `PAYPACK_CLIENT_ID`, `PAYPACK_CLIENT_SECRET` | for payments | Mobile money payments fail without them. |
| `CONTACT_INBOX` | optional | Where contact-form messages go. Defaults to `MAIL_FROM`. |
| `PG_POOL_MAX` | optional | Database connections per instance (default 10). Keep instances × pool below your plan's connection limit. |

On boot the server logs `[config]` warnings for anything important that is missing.

## Photo storage

Photos are uploaded by the API and read by browsers straight from the bucket, so the bucket (or a CDN in front of it) must allow **public reads of the `products/` prefix**. Files are named with random UUIDs and served with a one-year immutable cache header.

- **AWS S3:** create a bucket, allow public `s3:GetObject` on `products/*` (bucket policy), create an IAM user limited to that bucket, and set `S3_BUCKET`, `S3_REGION` and the keys.
- **Cloudflare R2:** create a bucket, enable its public `r2.dev` URL or attach a custom domain, then set `S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com`, `S3_REGION=auto`, `S3_PUBLIC_URL=<the public URL>` and the R2 API token keys.
- **Backblaze B2 / others:** same idea with that provider's S3 endpoint.

## Render

1. Push this repo to GitHub.
2. In Render choose **New → Blueprint** and select the repo. `render.yaml` creates the web service and a Postgres database and connects them.
3. Fill in the variables marked as needing a value (`APP_URL`, `ADMIN_EMAILS`, the `S3_*` values, SMTP, Paypack) and deploy.

## Fly.io

```bash
fly launch --no-deploy --copy-config          # rename the app in fly.toml if needed
# Create a Postgres database (Fly's managed Postgres, Neon, Supabase, ...) and an S3-compatible bucket.
fly secrets set DATABASE_URL='postgres://...?sslmode=require' JWT_SECRET=$(openssl rand -hex 32) \
  APP_URL=https://<app>.fly.dev ADMIN_EMAILS=you@example.com
fly secrets set S3_BUCKET=... S3_REGION=... S3_ENDPOINT=... S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... S3_PUBLIC_URL=...
fly secrets set SMTP_HOST=... SMTP_USER=... SMTP_PASS=... MAIL_FROM=... PAYPACK_CLIENT_ID=... PAYPACK_CLIENT_SECRET=...
fly deploy
```

## Railway

Create a project from the GitHub repo (it uses `railway.json` and the Dockerfile), add the **PostgreSQL** plugin and reference its URL as `DATABASE_URL`, then set the other variables above.

## Local development

```bash
docker compose up -d                    # Postgres on :5433 and MinIO on :9000
cp server/.env.example server/.env      # DATABASE_URL already points at the compose Postgres
npm install && npm --prefix server install
npm start                               # Angular on :4200 + API on :3000
```

Without `S3_*` settings, photos go to `server/uploads/` on disk. To develop against MinIO instead, set the `S3_*` values shown in `.env.example` (`S3_ENDPOINT=http://localhost:9000`, `S3_BUCKET=gather-photos`, keys `gather` / `gather-secret`, `S3_FORCE_PATH_STYLE=true`) and run `npm --prefix server run setup:bucket` once.

To run the production image locally with the same services:

```bash
ADMIN_EMAILS=you@example.com docker compose --profile app up --build
```

Then open http://localhost:3000.

## Moving data from the old SQLite version

If you have an existing `server/data/gather.sqlite` (and photos in `server/uploads/`), copy it into Postgres once:

```bash
npm --prefix server run migrate:sqlite -- --dry-run     # preview row counts
npm --prefix server run migrate:sqlite                  # copy into the empty database in DATABASE_URL
```

It keeps all ids (accounts, orders, products), converts timestamps, uploads local photos to S3 when `S3_*` is set, and refuses to touch a database that already has data unless you pass `--replace`. The SQLite file is only read, never changed.

## After the first deploy

1. Open `/api/health`. It should return `{"status":"ok"}` (it checks the database too).
2. Register an account with an email listed in `ADMIN_EMAILS` and check the account menu shows the admin links.
3. Add a product with a photo and check the photo loads from your bucket's URL.
4. Trigger a password reset to confirm email delivery.
5. Register the Paypack webhook URL `https://<your-domain>/api/payments/paypack/webhook` in your Paypack dashboard.

## Backups

Use your Postgres provider's automated backups and point-in-time recovery (Render, Neon, Supabase and Fly all offer them), and test a restore once. For a manual copy: `pg_dump "$DATABASE_URL" > backup.sql`. Photos live in the bucket; turn on versioning there if you want protection against accidental deletes.

## CI

`.github/workflows/ci.yml` lints, tests and builds the client and server (server tests run against a Postgres service) and checks that the Docker image builds, on every push and pull request.
