# NextDine — Open Restaurant Operating System

Multi-tenant Restaurant POS, Orders, Kitchen, Delivery, Inventory and SaaS platform.

## Frozen product decisions
- Independent technology brand; cloud-first SaaS.
- Subscription revenue; multi-tenant organization/outlet model.
- Web: SaaS admin, restaurant admin, POS, KDS, customer storefront.
- Mobile: Flutter Android/iOS customer and rider apps.
- Backend: NestJS/TypeScript; web: Next.js/TypeScript; database: PostgreSQL; cache/jobs: Redis.
- REST API, WebSockets, verified webhooks; Docker and CI/CD.
- Open-source distribution; proposed AGPL-3.0 pending final legal review.

## Status
This is the initial architecture foundation, not a production-ready POS. A module is complete only when implementation, automated tests, security review and acceptance criteria pass.

## Planned monorepo

```text
apps/api
apps/admin-web
apps/pos-web
apps/kitchen-web
apps/storefront-web
apps/customer-mobile
apps/rider-mobile
packages/contracts
packages/domain
packages/permissions
packages/ui
infra/docker
infra/postgres
docs/architecture
docs/adr
docs/security
docs/runbooks
```

## Engineering rules
1. Every tenant-owned operation is tenant-scoped and outlet-scoped where required.
2. Tenant context comes from authenticated server-side membership, never an untrusted client claim.
3. PostgreSQL RLS is defence in depth, not a replacement for authorization.
4. Money uses decimal-safe arithmetic; tax and discounts are server-authoritative.
5. Financial and stock ledgers are auditable and corrected by compensating transactions.
6. Webhooks are verified, idempotent and retryable.
7. No scraping or undocumented Swiggy/Zomato APIs; use approved partner interfaces.
8. Upstream code is reused only after licence, notice, dependency and security review.
9. Never commit secrets.
10. No feature is complete on screenshots alone.

Read [architecture](docs/architecture/OVERVIEW.md), [database](docs/architecture/DATABASE.md), [security](docs/architecture/TENANCY-AND-SECURITY.md), [permissions](docs/architecture/PERMISSIONS.md), [API](docs/architecture/API.md), [reuse register](docs/OPEN-SOURCE-REUSE.md), [roadmap](docs/ROADMAP.md) and [definition of done](docs/DEFINITION-OF-DONE.md).
