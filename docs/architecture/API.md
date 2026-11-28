# API Conventions

Base path: `/api/v1`.

Use REST/JSON for commands/queries; OpenAPI 3.x; WebSockets for POS/KDS events; verified webhooks for providers; OAuth2/OIDC-compatible auth and secure web sessions; cursor pagination; UTC ISO-8601; decimal monetary values as decimal strings plus currency; stable error codes; Idempotency-Key on order/payment/refund commands; correlation IDs in responses and logs.

Tenant selection may be requested by the client only among memberships already authorized by the server. Outlet scope is checked per request.

## Implemented API contracts
- POST /auth/register — creates a restaurant tenant, organization, first outlet and owner account.
- POST /auth/login — email/password login.
- POST /auth/refresh — rotates a refresh token.
- POST /auth/logout — revokes the supplied refresh token.
- GET /auth/me — returns authenticated identity and active tenant claims.
- GET /auth/tenants — lists the authenticated user's active restaurant memberships.
- POST /auth/switch-tenant — issues a new session for a tenant where the user has active membership.
- GET /onboarding/outlets — permission-checked outlet list.
- POST /onboarding/outlets — permission-checked outlet creation.
- GET /catalog/categories and POST /catalog/categories — tenant-scoped category hierarchy.
- GET /catalog/units and POST /catalog/units — measurement units and precision.
- GET /catalog/products?search= and POST /catalog/products — product master listing and creation.
- GET /catalog/products/:productId and PATCH /catalog/products/:productId — product detail and partial update.
- POST /catalog/products/:productId/archive — soft archive; product history remains intact.
- GET/POST /catalog/products/:productId/variants — list and create pack/portion variants.
- GET/POST /catalog/products/:productId/barcodes and GET /catalog/barcodes/:barcode — list, register and look up barcodes.
- GET/POST /catalog/price-lists — list and create channel price lists.
- GET/POST /catalog/price-lists/:priceListId/prices — list and create time-bounded product prices.
- GET/POST /catalog/price-lists/:priceListId/discounts — list and create time-bounded discounts.
- GET/POST /catalog/tax-profiles — list and create tenant GST, exempt and non-GST tax profiles.
- PATCH /catalog/tax-profiles/:taxProfileId and POST /catalog/tax-profiles/:taxProfileId/deactivate — update or safely deactivate unassigned tax profiles.
- GST calculator foundation is available as an internal pure utility at `modules/billing/tax-calculator.ts`; it is not yet exposed as a public invoice API.
- All catalog UUID path parameters are validated before reaching PostgreSQL.
- GET /health — API liveness.

## Planned API domains
/platform/tenants, /platform/plans, /platform/subscriptions, /organizations, /brands, /users, /roles, /permissions, /outlets, /catalog, /tables, /orders, /pos, /invoices, /payments, /refunds, /kitchens, /kots, /delivery, /riders, /inventory, /recipes, /purchases, /vendors, /customers, /loyalty, /expenses, /reports, /integrations, /webhooks, /notifications.

These planned domains are not implemented until DTO validation, tests and authorization scopes are present.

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
