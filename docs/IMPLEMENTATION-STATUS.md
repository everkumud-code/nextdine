# Implementation Status

Last updated: 2026-11-28

## Implemented in repository
- Independent NextDine brand and enterprise SaaS architecture documentation.
- NestJS API bootstrap and health endpoint.
- PostgreSQL platform, tenant, organization, outlet and catalog foundation migrations.
- Tenant context helper using transaction-local PostgreSQL settings.
- PostgreSQL RLS baseline for tenant-owned tables and self-membership lookup.
- Email/password registration using Argon2id password hashing.
- Access JWTs (15-minute expiry) and opaque rotating refresh tokens stored as SHA-256 hashes (30-day expiry).
- Restaurant registration creates a tenant, organization, first outlet, owner membership, owner role and initial permission assignments.
- Permission-checked outlet listing and creation endpoints.
- Local Docker Compose, separated local runtime/migrator roles and migration runner.
- CI workflow that installs dependencies and compiles the API.

## API endpoints currently implemented
- GET /api/v1/health
- POST /api/v1/auth/register
- POST /api/v1/auth/login
- POST /api/v1/auth/refresh
- POST /api/v1/auth/logout
- GET /api/v1/auth/me
- GET /api/v1/onboarding/outlets
- POST /api/v1/onboarding/outlets

## Not yet implemented — do not assume availability
- Email verification delivery and verification endpoint.
- SMS/WhatsApp OTP verification.
- Password reset, MFA, social login and tenant switching.
- Login throttling, lockout policy and full security event monitoring.
- Full outlet assignment administration and user invitation workflow.
- Automated unit/integration tests for authentication and tenant isolation.
- Product/category APIs, POS, KOT/KDS, payments, delivery and subscription billing.
- Production secrets management, managed database deployment, backups and monitoring.

## Release gate
Do not deploy to production or onboard real customers until migrations have been run against a clean PostgreSQL instance, CI build passes, authentication and cross-tenant integration tests pass, rate limiting and verification flows are implemented, secrets are rotated, and a security review is signed off.
