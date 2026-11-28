# API Conventions

Base path: `/api/v1`.

Use REST/JSON for commands/queries; OpenAPI 3.x; WebSockets for POS/KDS events; verified webhooks for providers; OAuth2/OIDC-compatible auth and secure web sessions; cursor pagination; UTC ISO-8601; decimal monetary values as decimal strings plus currency; stable error codes; Idempotency-Key on order/payment/refund commands; correlation IDs in responses and logs.

Tenant selection may be requested by the client only among memberships already authorized by the server. Outlet scope is checked per request.

## API domains
/auth, /platform/tenants, /platform/plans, /platform/subscriptions, /organizations, /brands, /outlets, /users, /roles, /permissions, /catalog, /tables, /orders, /pos, /invoices, /payments, /refunds, /kitchens, /kots, /delivery, /riders, /inventory, /recipes, /purchases, /vendors, /customers, /loyalty, /expenses, /reports, /integrations, /webhooks, /notifications.

## Initial implemented contracts
- POST /auth/register
- POST /auth/login
- POST /auth/refresh
- POST /auth/logout
- GET /auth/me
- GET /health

All other endpoints are planned until implemented with DTO validation, tests and authorization scopes.

## Event envelope
```json
{
  "id": "uuid",
  "type": "order.created",
  "occurredAt": "2026-11-28T12:00:00Z",
  "tenantId": "uuid",
  "outletId": "uuid",
  "aggregateId": "uuid",
  "aggregateVersion": 1,
  "correlationId": "uuid",
  "data": {}
}
```

Consumers validate ownership and handle repeated delivery idempotently. Webhook handlers verify signatures/timestamps and use retries/dead-letter handling. Never expose DB errors, stack traces, secrets or another tenant's identifiers.