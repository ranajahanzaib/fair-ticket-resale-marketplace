# FaceValue

FaceValue is a fan-to-fan ticket exchange sandbox. It demonstrates fair-price
listings, transparent checkout, FIFO offers and verified transfer workflows
using synthetic inventory and payments.

## Preview

![FaceValue marketplace overview](docs/screenshots/overview.png)

[Event details](docs/screenshots/event-details.png) · [Desktop preview](docs/screenshots/desktop.png)

[Tablet preview](docs/screenshots/tablet.png) · [Mobile preview](docs/screenshots/mobile.png)

## Local development

Use Node.js 22 and pnpm 10.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:3000. The launcher generates local signing credentials,
applies D1 migrations, seeds the sandbox and starts the Worker on port 8787.
Credentials are stored in the ignored `.dev.vars` file. The sign-in dialog
provides buyer, seller and administrator sandbox accounts.

## Marketplace workflows

- Browse events and inspect original prices and fees.
- Sign in as a seller to publish verified sandbox inventory.
- Sign in as a buyer to reserve a listing, review the total and complete a synthetic purchase.
- The seller initiates the transfer. An administrator simulates provider
  verification before the buyer confirms receipt.
- Buyers can join waitlists or report transfer problems. Administrators can
  resolve disputes with a synthetic refund.

No cards are collected and no real funds move. Sandbox accounts and controls
are intended for local use only.

## Architecture

```text
React / Vite → Hono Worker → D1
                   ├── policy engine
                   ├── private R2 evidence
                   └── Queues → offer notifications
```

The pnpm workspace contains the web app, Worker and shared packages for UI,
contracts, domain logic, policy, payments, ticket providers, waitlists,
configuration and database access. The interface uses Tailwind and
shadcn/ui components. Better Auth uses the Drizzle D1 adapter for sessions.

## API

The API is served under `/api/v1`. The Worker exposes a schema-generated
description of the documented routes at `/api/v1/openapi.json`.

- `GET /events` supports search, category, venue, dates, price and pagination.
- `GET /events/:id` returns event details and available listings.
- `POST /listings` publishes an owned, verified sandbox ticket.
- `POST /reservations` reserves a listing for five minutes.
- `POST /checkout` accepts a listing ID, idempotency key and optional reservation ID.
- `POST /waitlists` joins a ticket category queue.
- `POST /orders/:id/action` handles transfer, confirmation, dispute or resolution.
- `GET /dashboard`, `/admin` and `/transparency` provide marketplace views.

## Verification

```sh
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

## Cloudflare deployment

The Worker configuration includes D1, R2, Queues and a scheduled handler.
Provision the corresponding resources and set their identifiers in a local
Wrangler configuration. Apply migrations to the intended D1 database and
build the web assets before deployment.

Set `APP_ORIGIN` to the application's public origin and store `AUTH_SECRET`
as a Worker secret. Keep `SANDBOX` disabled for public deployments. Never
upload local credentials or seed demo accounts into a customer database.

This repository provides a synthetic sandbox. Public transaction processing
requires production account onboarding, identity verification, approved
jurisdiction policies, authorized ticket-provider integrations and a licensed
payment provider with verified settlement and reconciliation. Complete
security, privacy and accessibility reviews before launch.

## Technical references

[Ledger](docs/ledger.md) · [Concurrency](docs/concurrency.md) ·
[Policy versioning](docs/policy-versioning.md) · [Reconciliation](docs/reconciliation.md)

## Attribution

[Artwork credits](docs/artwork.md) describe the Unsplash images.
The [shadcn/ui license](licenses/shadcn-ui.txt) covers the included UI components.

## License & Custom Work

[![Hire me](https://img.shields.io/badge/Open%20to%20work-work%40withrana.com-brightgreen)](mailto:work@withrana.com) [![LinkedIn](https://img.shields.io/badge/LinkedIn-workwithrana-0A66C2?style=flat&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/workwithrana)
[![Upwork](https://img.shields.io/badge/Upwork-Hire%20Me-14A800?style=flat&logo=upwork&logoColor=white)](https://www.upwork.com/freelancers/~01bbcf6edb91a8df5f)
[![Contra](https://img.shields.io/badge/Contra-Hire%20Me-000000?style=flat)](https://contra.com/ranajahanzaib/)

**License:** MIT, see [LICENSE](LICENSE). Free for personal, academic, and commercial use.

**Author:** Rana Jahanzaib

**Need this built for your stack?** Email me what you’re working on: work@withrana.com
