# Implementation Status

Last updated: 2026-11-28

## Implemented in repository
- Independent NextDine brand and enterprise SaaS architecture documentation.
- NestJS API bootstrap and health endpoint.
- PostgreSQL platform, tenant, organization, outlet and catalog foundation migrations.
- Transaction-local tenant/user context and PostgreSQL RLS baseline.
- Email/password registration using Argon2id password hashing.
- 15-minute access JWTs and opaque rotating refresh tokens stored as SHA-256 hashes (30-day expiry).
- Restaurant registration creates a tenant, organization, first outlet, owner membership, owner role and initial permissions.
- Multi-tenant membership listing and tenant switching.
- Permission-checked outlet listing and creation endpoints.
- Tenant-scoped Product Master APIs for categories, units, product creation/search/detail/update/archive, variants, barcode registration/listing/lookup, price lists/product prices and discounts read APIs, outlet price-list assignment.
- Tenant GST profile management with configurable GST/cess rates and product/variant assignment.
- GST jurisdiction foundation: organization and outlet two-digit GST state codes, with outlet-level override.
- Pure GST calculator foundation for intra-state CGST/SGST, inter-state IGST, cess, tax-inclusive/exclusive prices and integer-paise outputs.
- Six focused GST calculator tests covering intra/inter-state split, inclusive pricing, cess, exempt supplies and invalid jurisdiction codes.
- Eight PostgreSQL migrations; clean-database migration and forced-RLS checks run in CI.
- Cross-tenant integration check proves a tenant can read only its own products and cannot insert another tenant's product.
- Local Docker Compose, separate runtime/migrator DB roles and migration runner.
- CI workflow configured to install dependencies, compile the API and run GST calculator tests.

## Implemented API endpoints
- GET /api/v1/health
- POST /api/v1/auth/register
- POST /api/v1/auth/login
- POST /api/v1/auth/refresh
- POST /api/v1/auth/logout
- GET /api/v1/auth/me
- GET /api/v1/auth/tenants
- POST /api/v1/auth/switch-tenant
- GET /api/v1/onboarding/outlets
- POST /api/v1/onboarding/outlets
- Catalog category, unit, product, variant, barcode, price-list, discount and tax-profile endpoints documented in docs/architecture/API.md.

## Not yet implemented — do not assume availability
- Invoice creation/posting, invoice numbering, immutable invoice tax-line snapshots and credit notes.
- Customer billing address and verified place-of-supply resolution; callers must currently supply the legally determined place-of-supply state to the calculator.
- GST registration validation, e-invoice/IRN, e-way bill, GSTR reporting and accountant-reviewed statutory compliance.
- GST calculator is a foundational utility, not a complete legally compliant invoicing workflow. Tax treatment and place of supply require accountant/legal review for each supply type.
- Email verification delivery and verification endpoint.
- SMS/WhatsApp OTP verification.
- Password reset, MFA and social login.
- Login throttling, lockout policy and full security event monitoring.
- Full outlet assignment administration and user invitation workflow.
- Automated unit/integration tests for authentication and tenant isolation.
- Product bulk import, price/discount editing/deactivation, outlet price-list reassignment/removal, POS, KOT/KDS, payments, delivery and subscription billing.
- Production secrets management, managed database deployment, backups and monitoring.

## Release gate
Do not deploy to production or onboard real customers until migrations have been run against a clean PostgreSQL instance, CI build passes, authentication and cross-tenant integration tests pass, rate limiting and verification flows are implemented, secrets are rotated, and a security review is signed off.
