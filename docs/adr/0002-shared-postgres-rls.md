# ADR 0002: Shared PostgreSQL with RLS

Status: Accepted

## Context
Efficient onboarding and manageable cloud operations require shared infrastructure with strict isolation.

## Decision
Use shared PostgreSQL schema with tenant_id on tenant-owned tables and FORCE ROW LEVEL SECURITY. Runtime DB role is not table owner and has no BYPASSRLS. Tenant context is derived from verified server membership and applied transaction-locally.

## Consequences
Lower initial operations cost; requires pooled-connection, worker and RLS isolation tests. Dedicated databases may be an enterprise isolation tier later.