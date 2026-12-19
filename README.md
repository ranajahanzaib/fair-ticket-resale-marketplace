# FaceValue

Tickets belong to fans. FaceValue is a Cloudflare-compatible ticket exchange sandbox with a London catalogue, face-value pricing, synthetic checkout, transfer workflows and FIFO offers.

## Local setup

Install Node.js 22 and pnpm. Run:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:3000. The development launcher applies local D1 migrations, seeds synthetic data and starts the Worker on port 8787. Sign in using the buyer, seller or admin sandbox account. The seller dashboard includes verified synthetic inventory. No real money moves.

## Preview

![Desktop marketplace](docs/screenshots/desktop.png)

[Tablet](docs/screenshots/tablet.png) · [Mobile](docs/screenshots/mobile.png)

## Architecture

```text
React / Vite → Hono Worker → D1
                   │
              policy engine
                   │
             private R2 binding
```

The API is under `/api/v1`. The Worker validates session ownership and applies price limits using integer pence. D1 batches protect order creation and ledger updates. The unique order/listing relationship prevents duplicate purchases. Waitlist sequence numbers are monotonically increasing IDs. Offers expire after 15 minutes and are advanced by the scheduled handler or subsequent API requests. A declined offer is released to the next waiting entry.

## Workflows

Select an event to inspect original price and mandatory fees. Sign in as a buyer to purchase or join a sold-out waitlist. Sign in as the seller to publish a ticket from verified sandbox inventory and initiate transfers. An admin must simulate provider verification in the operations console before the buyer can confirm receipt. Buyers can dispute a transfer, and admins can resolve disputes with a synthetic refund.

## Payments and policy

The sandbox records synthetic payment, payout and refund entries in an append-only ledger. It does not process cards or hold funds. The active UK-style sandbox policy caps resale at original price plus mandatory fees and charges no platform fee. This is a demonstration policy, with no claim of legislative status. Production policy approval requires legal review against authoritative sources and effective dates.

## API

- `GET /api/v1/events` supports q, category, venue, from, to, min, max, available and page.
- `GET /api/v1/events/:id` returns event and available listings.
- `POST /api/v1/auth/login` accepts an account name in sandbox mode.
- `POST /api/v1/listings` accepts typeId, price in pence and verified reference.
- `POST /api/v1/reservations` reserves a listing for five minutes.
- `POST /api/v1/checkout` accepts listingId, a unique idempotency key and an optional reservationId.
- `GET /api/v1/openapi.json` exposes the current schema-generated API description.
- `POST /api/v1/waitlists` accepts typeId.
- `POST /api/v1/orders/:id/action` accepts transfer, confirm, dispute or resolve.
- `GET /api/v1/dashboard`, `/admin` and `/transparency` expose role-scoped views.

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
```

## Deployment

Create a D1 database and private R2 bucket, replace the placeholder database ID in wrangler.jsonc, apply remote migrations and build before deploying with Wrangler. Keep SANDBOX disabled in production. Configure actual authentication and payment integrations before accepting real traffic. Do not seed real customer environments with demo accounts.

## Security and operations

Sessions use random tokens in HttpOnly, SameSite cookies. Sandbox login is gated by an environment variable. Keep evidence private and restrict access to authorized parties. Back up D1 before migrations and test recovery in a separate database. Monitor Worker errors and audit activity. Retention and deletion policies must be defined before processing personal information.

## Artwork

Event photography is sourced from Unsplash images. Events and venues are fictional and photographs do not depict advertised performances.

## Limitations

This implementation is a synthetic local sandbox. Production account onboarding and identity verification, real ticket-provider integrations, payment-provider settlement and complete operational management remain incomplete. Synthetic webhook verification and private evidence uploads are available locally. Sandbox confirmation is insufficient evidence for a real payout. Full WCAG certification, provider reconciliation, production policy approval and load testing remain launch prerequisites.

## Stack and workspace

The pnpm workspace contains the React/Vite web app and Hono Worker, with shared
UI, domain, contracts, policy, payment, ticket-provider, waitlist, configuration
and database packages. Tailwind powers the interface, with shadcn/ui
components, TanStack Router and Query, React Hook Form, Zod, Lucide and Motion.

Better Auth uses the Drizzle D1 adapter for sessions. R2 stores private
evidence. Cloudflare Queues delivers offer notifications from a durable D1
outbox, with a scheduled retry and expiration handler. FIFO allocation uses
D1 atomic batches and unique indexes. A Durable Object is unnecessary for
this single-database allocation path.

Set `APP_ORIGIN` to the public application origin when deploying behind a
proxy. Keep `SANDBOX` disabled and configure `AUTH_SECRET` as a Worker
secret outside local development. Production authentication and payment
flows remain launch prerequisites.

Run `pnpm format` to format source files and `pnpm format:check` to check them.

Technical notes are available in [ledger](docs/ledger.md), [concurrency](docs/concurrency.md), [policy versioning](docs/policy-versioning.md) and [reconciliation](docs/reconciliation.md).
