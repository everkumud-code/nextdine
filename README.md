# NextDine — The Open Restaurant Operating System

NextDine is an independent, open-source, multi-tenant restaurant operating system delivered as cloud SaaS.

## Frozen product decisions
- Brand: **NextDine**, independent technology brand.
- Hosting: cloud-first; revenue: monthly and annual subscriptions.
- Applications: native mobile apps for customers and riders; web apps for SaaS administration, restaurant administration, POS, KDS and storefront.
- Backend: NestJS / TypeScript; web: Next.js / TypeScript; mobile: Flutter.
- Data: PostgreSQL; cache/jobs: Redis; API: versioned REST, WebSockets and verified webhooks.
- Source strategy: open source; AGPL-3.0 is proposed pending legal review and complete licence publication.

## Scope
Restaurant onboarding, organization/outlet management, role permissions, product master, POS billing, orders, kitchen display, direct online ordering, delivery, approved aggregator integrations, inventory, procurement, CRM, reporting and SaaS subscriptions.

## Status
Active engineering foundation; not production-ready billing software. Every milestone requires automated tests, security review and acceptance evidence.

## Structure
- `apps/api`: NestJS API
- `apps/admin-web`, `apps/pos-web`, `apps/kitchen-web`, `apps/storefront-web`: planned web apps
- `apps/customer-mobile`, `apps/rider-mobile`: planned Flutter apps
- `infra/postgres`: migrations and local database bootstrap
- `docs/`: architecture, security, roadmap and decisions

## Local setup
1. Install Node.js 22+ and pnpm 10+.
2. Copy `.env.example` to `.env` and replace local credentials.
3. Start dependencies: `docker compose up -d`.
4. Install packages: `pnpm install`.
5. Run API: `pnpm dev:api`.
6. Health: `GET /api/v1/health`.

## Security invariants
- Tenant identity is derived from authenticated server-side membership.
- Never trust tenant/outlet IDs from unauthenticated clients.
- Tenant-owned data uses composite constraints and PostgreSQL RLS.
- Runtime DB roles must not own protected tables or have BYPASSRLS.
- Financial and stock ledgers are append-only; corrections use compensating entries.
- Never commit secrets or customer data.
- No undocumented scraping or unofficial aggregator APIs.

See [implementation status](docs/IMPLEMENTATION-STATUS.md) and docs for [brand](docs/BRAND.md), [architecture](docs/architecture/OVERVIEW.md), [database](docs/architecture/DATABASE.md), [security](docs/architecture/TENANCY-AND-SECURITY.md), [permissions](docs/architecture/PERMISSIONS.md), [API](docs/architecture/API.md), [reuse register](docs/OPEN-SOURCE-REUSE.md), [roadmap](docs/ROADMAP.md) and [definition of done](docs/DEFINITION-OF-DONE.md).