# Tenant Isolation and Security Baseline

## Trust model
Assume clients can tamper with body, URL IDs, headers, query parameters, local storage and mobile state. A supplied tenant_id/outlet_id is never proof of access.

## Request context
1. Authenticate user and session.
2. Load active tenant membership from trusted server-side records.
3. Verify tenant status and membership.
4. Resolve permitted outlet scope.
5. Begin DB transaction and set transaction-local tenant and user context.
6. Execute scoped queries; transaction end clears context.

Never use connection-level session state that can leak through pooled DB connections.

## PostgreSQL RLS
Enable and FORCE RLS on tenant-owned tables. Missing context denies access. Runtime DB role must not own protected tables and must not have BYPASSRLS. Keep migration credentials separate. Authentication may resolve a user's own memberships through a narrowly scoped current-user policy; it must not grant access to other users' membership rows. Every background job must establish and validate tenant context independently.

## Outlet scoping
Tenant membership alone is insufficient for outlet-limited staff. Check outlet assignments on every operation. Consolidated multi-outlet access requires explicit permission.

## Other controls
- Private tenant-scoped object storage; authorize every signed URL.
- Tenant/outlet in cache keys; no shared authenticated response cache.
- Authorize WebSocket subscriptions server-side.
- Secrets in a secret manager, not ordinary tables/logs.
- Short-lived access tokens, rotated refresh tokens, MFA for sensitive roles, session revocation, login throttling and Argon2id password hashing.
- Audit authentication, permission changes, refunds, invoice voids, stock adjustments, exports, support access and credential changes.
- Support access is time-bound, reasoned and audited; platform support has no implicit tenant-data access.

## Mandatory tests
Cross-tenant CRUD, cross-outlet access, IDOR, runtime-role RLS, connection-pool leakage, worker/job isolation, cache/WebSocket isolation, signed URL authorization, report/export scoping and webhook verification. No production release before automated isolation tests pass.