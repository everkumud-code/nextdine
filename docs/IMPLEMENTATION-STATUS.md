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
- Tenant-scoped Product Master APIs for categories, units, product creation/search, variants, barcode registration/lookup, price lists/product prices, outlet price-list assignment and product discounts.
- PostgreSQL migration CI verifies all five migrations and forced RLS on tenant-owned tables.
- Cross-tenant integration check proves a tenant can read only its own products and cannot insert another tenant's product.
- Local Docker Compose, separate runtime/migrator DB roles and migration runner.
- CI workflow configured to install dependencies and compile the API.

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

## Not yet implemented — do not assume availability
- Email verification delivery and verification endpoint.
- SMS/WhatsApp OTP verification.
- Password reset, MFA and social login.
- Login throttling, lockout policy and full security event monitoring.
- Full outlet assignment administration and user invitation workflow.
- Automated unit/integration tests for authentication and tenant isolation.
- Product update/archive APIs, bulk import, price/discount editing and retrieval, POS, KOT/KDS, payments, delivery and subscription billing.
- Production secrets management, managed database deployment, backups and monitoring.

## Release gate
Do not deploy to production or onboard real customers until migrations have been run against a clean PostgreSQL instance, CI build passes, authentication and cross-tenant integration tests pass, rate limiting and verification flows are implemented, secrets are rotated, and a security review is signed off.