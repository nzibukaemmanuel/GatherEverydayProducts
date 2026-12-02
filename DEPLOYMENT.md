# Deploying Gather

The app ships as one Docker image: the API serves the built Angular client and the `/api` routes on a single port (`3000`).

## How data is stored

The API uses **SQLite and local files**, so everything that must survive a redeploy lives in one directory, `/data`:

- `/data/gather.sqlite` — the database
- `/data/uploads/` — product photos

**Mount a persistent volume at `/data`.** Without one, orders, accounts and photos disappear on every deploy. The `render.yaml`, `fly.toml` and `railway.json` in this repo already do this (Railway: add a volume at `/data` in the dashboard).

Because SQLite is a single file, **run exactly one instance**. If you outgrow that, the next step is moving `server/src/db.ts` and the routes to Postgres and uploads to object storage; the app is not set up for that yet.

## Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `JWT_SECRET` | yes | Long random string. The server refuses to start in production without it. |
| `APP_URL` | yes | Public URL, e.g. `https://gather.onrender.com`. Used in emailed links and as the only allowed browser origin. |
| `ADMIN_EMAILS` | yes | Comma-separated emails that get admin access (they must also register an account). |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | recommended | Without them, password-reset and order emails are only printed to the logs. |
| `PAYPACK_CLIENT_ID`, `PAYPACK_CLIENT_SECRET` | for payments | Mobile money payments fail without them. |
| `CONTACT_INBOX` | optional | Where contact-form messages go. Defaults to `MAIL_FROM`. |
| `DATA_DIR`, `UPLOAD_DIR` | set in the image | Default to `/data` and `/data/uploads`. |
| `PORT` | set by host | Defaults to `3000`. |

On boot the server logs `[config]` warnings for anything important that is missing.

## Render

1. Push this repo to GitHub.
2. In Render choose **New → Blueprint** and select the repo. It reads `render.yaml` (a Docker web service on the paid *Starter* plan, which is required for a persistent disk).
3. Fill in the variables marked as needing a value, then deploy.

## Fly.io

```bash
fly launch --no-deploy --copy-config      # rename the app in fly.toml if needed
fly volumes create gather_data --size 1
fly secrets set JWT_SECRET=$(openssl rand -hex 32) APP_URL=https://<app>.fly.dev ADMIN_EMAILS=you@example.com
fly secrets set SMTP_HOST=... SMTP_USER=... SMTP_PASS=... MAIL_FROM=... PAYPACK_CLIENT_ID=... PAYPACK_CLIENT_SECRET=...
fly deploy
fly scale count 1
```

## Railway

Create a project from the GitHub repo (it uses `railway.json` and the Dockerfile), add a **Volume mounted at `/data`**, and set the variables above.

## Run the image locally

```bash
docker build -t gather .
docker run --rm -p 3000:3000 -v gather-data:/data \
  -e JWT_SECRET=dev-secret -e APP_URL=http://localhost:3000 -e ADMIN_EMAILS=you@example.com gather
```

Then open http://localhost:3000.

## After the first deploy

1. Open `/api/health` — it should return `{"status":"ok"}`.
2. Register an account with an email listed in `ADMIN_EMAILS` and check the account menu shows the admin links.
3. Add a product with a photo, redeploy, and confirm the photo is still there (this proves the volume works).
4. Trigger a password reset to confirm email delivery.
5. Register the Paypack webhook URL `https://<your-domain>/api/payments/paypack/webhook` in your Paypack dashboard.

## Backups

Copy `/data` regularly. For a consistent database copy while the app runs, use SQLite's online backup:

```bash
sqlite3 /data/gather.sqlite ".backup '/data/backup-$(date +%F).sqlite'"
```

Also snapshot the volume if your host supports it (Render disk snapshots, `fly volumes snapshots`).

## CI

`.github/workflows/ci.yml` lints, tests and builds the client and server and checks that the Docker image builds, on every push and pull request.
