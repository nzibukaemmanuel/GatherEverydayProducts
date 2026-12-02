# Gather — E-commerce app

An Angular 21 storefront (standalone components) with an Express + Postgres API in `server/`. Product photos go to S3-compatible storage.

## Run it

```bash
docker compose up -d                 # local Postgres (port 5433) and MinIO
npm install
npm --prefix server install
cp server/.env.example server/.env   # then fill in the values
npm start                            # Angular on :4200 + API on :3000
```

Open http://localhost:4200. The Angular dev server proxies `/api` to the API (`proxy.conf.json`).

## Scripts

| Command                 | What it does                                  |
| ----------------------- | --------------------------------------------- |
| `npm start`             | Runs the client and the API together          |
| `npm test`              | Frontend unit tests (Vitest)                  |
| `npm --prefix server test` | Server tests (Node test runner, throwaway Postgres databases) |
| `npm run build`         | Production build of the client                |
| `npm run lint`          | Lints the Angular code                        |

## Features

**Shopping:** catalogue with categories, search, product pages, cart drawer, USD/RWF pricing, guest or signed-in checkout, mobile money payment (Paypack), stock tracking (sold-out products can't be bought, and unpaid orders return their stock after 24 hours).

**Customers:** sign up / log in, password reset by email, **My orders**, **Track an order** (order number + email), cancel an order that is awaiting payment, account settings (name, password).

**Admins** (emails in `ADMIN_EMAILS`): add, edit and delete products with photo and stock; an **Orders** dashboard to mark paid orders shipped or delivered (customers are emailed); quick stats.

**Site:** newsletter and contact form (stored in the database; contact messages are also emailed), shipping/FAQ/privacy/terms pages.

## Configuration (`server/.env`)

See `server/.env.example`. The important ones:

- `JWT_SECRET` — required in production.
- `ADMIN_EMAILS` — comma-separated emails that get the admin menu (they must also have an account).
- `APP_URL` — public URL; used in emails and as the only allowed browser origin when set.
- `SMTP_*`, `MAIL_FROM` — real email. Without them, emails are printed to the server console.
- `PAYPACK_CLIENT_ID` / `PAYPACK_CLIENT_SECRET` — mobile money payments.
- `CONTACT_INBOX` — where contact form messages are sent.
- `DATABASE_URL` — Postgres connection string (required).
- `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_URL` — photo storage. Without `S3_BUCKET` photos are saved to local disk (development only).

## API overview

| Area       | Endpoints                                                                                     |
| ---------- | --------------------------------------------------------------------------------------------- |
| Catalogue  | `GET /api/categories`, `GET /api/products`, `GET /api/products/:sku`                          |
| Auth       | `POST /api/auth/signup`, `login`, `forgot-password`, `reset-password`, `change-password`; `GET/PUT /api/auth/me` |
| Orders     | `POST /api/orders`, `GET /api/orders` (mine), `GET /api/orders/:id`, `POST /api/orders/track`, `POST /api/orders/:id/cancel` |
| Payments   | `POST /api/payments/orders/:id/checkout`, `POST /api/payments/paypack/verify`                 |
| Admin      | `POST/PUT/DELETE /api/products`, `GET /api/admin/orders`, `PATCH /api/admin/orders/:id/fulfillment`, `GET /api/admin/stats` |
| Site       | `POST /api/newsletter`, `POST /api/contact`, `GET /api/health`                                 |

Auth endpoints, the newsletter, contact form and order tracking are rate limited, and the API sends security headers via `helmet`.

## Project structure

```
src/app/
  core/          Services (auth, cart, orders, admin, products…), guards, validators
  data/          Static menu and info-page copy
  models/        Shared interfaces
  components/    Header, footer, cart drawer, product card, auth modal…
  pages/         Routed pages (home, product, checkout, my-orders, track-order,
                 account-settings, contact, info, admin-orders, admin-products…)
server/src/
  routes/        auth, products, orders, payments, admin, newsletter, contact
  lib/           pricing, stock, order emails, rate limits, uploads…
  db.ts          Postgres pool, transactions and migration runner
  migrations.ts  Versioned schema migrations
```

## Deploying

The repo includes a Dockerfile, CI, and configs for Render, Fly.io and Railway. See [DEPLOYMENT.md](DEPLOYMENT.md).

## Before going live

- The returns, privacy and terms wording in `src/app/data/info-pages.data.ts` is a starting draft; have it reviewed.
- Set up Postgres and a photo bucket as described in DEPLOYMENT.md, and migrate any existing SQLite data with `npm --prefix server run migrate:sqlite`.
