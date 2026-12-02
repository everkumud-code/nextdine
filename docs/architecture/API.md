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
- GET /onboarding/staff — list tenant staff memberships and their outlet assignments; requires `users.membership.manage.tenant`.
- POST /onboarding/staff/:membershipId/outlets/:outletId — assign an active staff membership to an active outlet; duplicate assignment is idempotent.
- DELETE /onboarding/staff/:membershipId/outlets/:outletId — remove a staff outlet assignment; tenant-scoped and audited.
- GET /catalog/categories and POST /catalog/categories — tenant-scoped category hierarchy.
- GET /catalog/units and POST /catalog/units — measurement units and precision.
- GET /catalog/products?search= and POST /catalog/products — product master listing and creation.
- GET /catalog/products/:productId and PATCH /catalog/products/:productId — product detail and partial update.
- POST /catalog/products/:productId/archive — soft archive; product history remains intact.
- GET/POST /catalog/products/:productId/variants — list and create pack/portion variants.
- PATCH /catalog/products/:productId/variants/:variantId — update a variant scoped to its parent product.
- POST /catalog/products/:productId/variants/:variantId/deactivate — soft-deactivate a variant while preserving historical references.
- GET/POST /catalog/products/:productId/barcodes and GET /catalog/barcodes/:barcode — list, register and look up barcodes.
- GET/POST /catalog/price-lists — list and create channel price lists.
- GET/POST /catalog/price-lists/:priceListId/prices — list and create time-bounded product prices.
- PATCH /catalog/price-lists/:priceListId/prices/:priceId — update a tenant-owned price entry.
- GET/POST /catalog/price-lists/:priceListId/discounts — list and create time-bounded discounts.
- POST /catalog/price-lists/:priceListId/discounts/:discountId/deactivate — deactivate a tenant-owned discount.
- GET/POST /catalog/tax-profiles — list and create tenant GST, exempt and non-GST tax profiles.
- PATCH /catalog/tax-profiles/:taxProfileId and POST /catalog/tax-profiles/:taxProfileId/deactivate — update or safely deactivate unassigned tax profiles.
- POST /billing/invoices — create a tenant-scoped invoice draft using server-resolved outlet price-list prices and assigned tax profiles; unit prices are never accepted from the client.
- POST /billing/invoices/:invoiceId/issue — transactionally allocate an outlet/financial-year invoice number and issue the immutable invoice.
- GET /billing/invoices/:invoiceId — read invoice header, item snapshots and tax summary.
- Invoice place-of-supply state is explicitly supplied by a merchant/accountant; the API does not infer statutory place of supply from the billing address.
- All resource UUID path parameters are validated before reaching PostgreSQL.
- GET /orders/:orderId — retrieve order details, line items and recorded payments.
- GET /kitchen/tickets?outletId=:id — retrieve the active outlet kitchen queue with item snapshots.
- PATCH /kitchen/tickets/:ticketId/status — advance a kitchen ticket through queued → preparing → ready → served, or cancel it; updates linked order and ticket-item statuses.
- POST /orders — create an outlet order using server-resolved active price-list prices, explicit place-of-supply state and basis, configured product GST profiles, calculated tax snapshots and a linked kitchen ticket.
- GET /orders?outletId=:id — list recent outlet orders and kitchen ticket state.
- PATCH /orders/:orderId/status — enforce the order lifecycle (placed → preparing → ready → served → completed; cancellation is restricted to open states).
- POST /orders/:orderId/payments — record cash/UPI/card/bank-transfer payment entries with required Idempotency-Key, outstanding-balance checks and replay protection. This records a merchant-entered payment; it does not verify or capture funds through a payment provider.
- GET /cash-register/:outletId/current — retrieve the active cash drawer session and reconciliation totals.
- GET /cash-register/:outletId/sessions?limit=20 — retrieve the latest 1–100 outlet register sessions, including historical closing counts and variance.
- POST /cash-register/:outletId/open — open the outlet drawer with an opening float; only one open session per outlet is permitted.
- POST /cash-register/:outletId/movements — record audited cash-in/cash-out movements; cash-out cannot exceed expected drawer cash.
- POST /cash-register/:outletId/close — close the session using physically counted cash and persist expected cash and variance.
- Cash payments made while a register is open link to that session; non-cash tenders are excluded from drawer cash. Cash-register tables are tenant RLS protected.
- GET /inventory/:outletId/stock?search= — list outlet stock balances and the latest movement ledger for tracked products.
- POST /inventory/:outletId/movements — record an idempotent opening, adjustment, wastage or return movement; quantity delta is derived server-side, unit precision is enforced, and negative stock is rejected.
- POS order creation deducts inventory-tracked product quantities inside the order transaction and appends a `sale` movement. Checkout fails atomically if available stock is insufficient; replayed order idempotency keys do not deduct stock twice.
- Cancelling an order or its kitchen ticket restores the sold tracked quantities through compensating `return_in` movements in the same transaction as the status change.
- Inventory stock balances and movement ledger are tenant RLS protected. Ledger rows are append-only; corrections require compensating movements. Only products marked inventory-tracked with a base unit can receive stock movements. POS sales post `sale` movements, supplier GRNs post `purchase_in`, and order cancellations post compensating `return_in` movements.
- Order, order-item, kitchen-ticket and payment tables are tenant RLS protected.
- GET /vendors and POST /vendors — tenant-scoped supplier master and opening payable/advance entries.
- GET /vendors/:vendorId/ledger — immutable supplier statement with running payable balance.
- GET /purchases/:outletId/orders — outlet-scoped purchase order list.
- POST /purchases/:outletId/orders — idempotently create a draft PO with validated product lines and server-calculated tax totals.
- POST /purchases/:outletId/orders/:orderId/submit — submit a non-empty draft/rejected PO for approval.
- POST /purchases/:outletId/orders/:orderId/approve — approve a submitted PO under the tenant approval permission.
- POST /purchases/:outletId/orders/:orderId/reject — reject a submitted PO with a reason; transitions are audited and status changes are database-guarded.
- POST /purchases/:outletId/orders/:orderId/cancel — cancel a draft, submitted or rejected PO; action is permission-checked and audited.
- GET /purchases/:outletId/receipts — outlet-scoped GRN history.
- POST /purchases/:outletId/receipts — idempotent goods receipt; snapshots supplier invoice lines, updates tracked stock and credits vendor payable in one transaction before posting the receipt as immutable. Optional `purchaseOrderItemId` links a line to an approved PO; vendor, outlet, product and variant must match, and cumulative receipts cannot exceed the ordered quantity.
- POST /purchases/:outletId/payments — idempotent supplier payment with corresponding debit entry in the vendor ledger.
- GET /purchases/:outletId/returns — outlet-scoped supplier debit-note history.
- GET /purchases/:outletId/returnable-items/:vendorId — received supplier lines with remaining returnable quantities.
- POST /purchases/:outletId/returns — idempotent supplier return; validates against original GRN quantities, decreases stock and debits the supplier ledger in one transaction.
- GET /health — API liveness.

## Planned API domains
/platform/tenants, /platform/plans, /organizations, /brands, /users, /roles, /permissions, /outlets, /tables, /orders, /pos, /payments, /refunds, /kitchens, /kots, /delivery, /riders, /inventory, /recipes, /customers, /loyalty, /expenses, /reports, /integrations, /webhooks, /notifications.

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
