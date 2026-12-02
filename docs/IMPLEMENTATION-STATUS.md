# Implementation Status

Last updated: 2026-12-02

## Implemented in repository
- Next.js 15 web workspace foundation with responsive NextDine POS interface, forest/sage/white visual system, menu catalogue, category/search filtering, interactive cart quantity controls, order type selection, discount preview and payment-method selection.
- Web CI build step added; web development command available from the repository root.
- Web authentication entry screen with API login, bearer-token API client, one-time refresh retry and logout/session clearing primitives. Tokens are held in tab-scoped session storage for development only; production must use a Secure HttpOnly cookie/BFF.
- Independent NextDine brand and enterprise SaaS architecture documentation.
- NestJS API bootstrap and health endpoint.
- PostgreSQL platform, tenant, organization, outlet and catalog foundation migrations.
- Transaction-local tenant/user context and PostgreSQL RLS baseline.
- Email/password registration using Argon2id password hashing.
- 15-minute access JWTs and opaque rotating refresh tokens stored as SHA-256 hashes (30-day expiry); refresh-session reads/revocations are now constrained by an RLS policy requiring the supplied high-entropy refresh-token hash, while inserts require verified transaction-local user/tenant context.
- Restaurant registration creates a tenant, organization, first outlet, owner membership, owner role and initial permissions.
- Multi-tenant membership listing and tenant switching.
- Permission-checked outlet listing and creation endpoints.
- Tenant-scoped Product Master APIs for categories, units, product creation/search/detail/update/archive, variant create/update/deactivation, barcode registration/listing/lookup/update/soft-deactivation, price lists/product prices and discounts read APIs, outlet price-list assignment. Variant, barcode, price and discount creation now require an active parent product, preventing new child records from being attached to archived products; barcode registration also rejects inactive variants. Price and discount writes also require an active price list.
- Product price and discount validity-window overlap prevention, serialized by tenant/price-list/product/variant transaction advisory locks; conflicting active periods are rejected.
- Discount update lifecycle with tenant/price-list scoping, active-row validation, audit logging and overlap checks.
- Barcode lifecycle migration adds soft deactivation while preserving historical barcode rows; active primary barcode uniqueness remains database-enforced.
- Tenant GST profile management with configurable GST/cess rates and product/variant assignment.
- GST jurisdiction foundation: organization and outlet two-digit GST state codes, with outlet-level override.
- Pure GST calculator foundation for intra-state CGST/SGST, inter-state IGST, cess, tax-inclusive/exclusive prices and integer-paise outputs.
- Nine focused GST calculator tests covering intra/inter-state split, inclusive pricing, cess, exempt supplies, invalid jurisdiction/rates, fractional quantities and paise rounding.
- Invoice draft creation from server-resolved active outlet price lists and product prices; no client-supplied unit prices accepted.
- Invoice item and tax-line snapshots, including product names, HSN/SAC, tax rates, tax split and monetary amounts; invoice draft lookup rejects inactive variants even when historical variant pricing exists.
- Sequential outlet invoice numbering by financial year, allocated transactionally when a draft is issued; empty draft invoices are rejected before a number is consumed.
- Database triggers prevent updates/deletes to issued invoice headers; snapshot triggers also block insert/update/delete and moving item/tax rows after issue, locking the parent invoice to serialize snapshot writes against issue.
- Invoice create, issue and read endpoints are tenant-scoped and permission-checked.
- Twenty-three PostgreSQL migrations; clean-database migration and forced-RLS checks cover tenant-owned resources including cash register sessions/movements, inventory stock/ledger, vendors, purchase receipts, supplier ledger, supplier payments and supplier return documents. Posted GRNs, supplier return documents and their line snapshots, supplier ledger rows and vendor payments are protected by immutable database triggers. CI migration-count and RLS assertions cover all these resources. CI runs focused authentication-service and invoice-lifecycle guard tests.
- POS checkout now requires explicit merchant/accountant-confirmed place-of-supply state and an active product tax profile; applies the single active product/variant discount for the selected price list before GST, computes tax using the shared integer-paise calculator, and persists list-price, discount, net-price and tax snapshots on each order line.
- POS order API with server-resolved price-list snapshots, tenant-scoped order listing/detail, explicit order status transitions and linked kitchen ticket creation.
- Kitchen queue API with outlet-scoped active ticket listing, ticket-item snapshots, validated kitchen status transitions and linked order status updates.
- Kitchen Display web workspace connected to the authenticated outlet-scoped kitchen queue API; loads real KOT item snapshots, advances validated ticket states and refreshes the queue every 8 seconds. Push/WebSocket updates and printer routing remain separate items.
- Inventory foundation: outlet-level stock balances and append-only movement ledger for opening stock, adjustments, wastage, returns, POS sale depletion and supplier GRN inbound movements; tenant RLS, owner permissions, idempotency keys, product/base-unit validation, unit precision enforcement and negative-stock prevention. Inventory web workspace lists balances and recent movements and supports manual stock entries. POS order creation atomically deducts tracked stock and rejects insufficient stock; supplier GRNs atomically increase stock. Variant-level stock entries are selectable in the inventory workspace. Cancelling a POS order through either order or kitchen status transitions restores sold quantities through compensating return movements.
- Procurement foundation: tenant-scoped vendor master with GSTIN/contact and payment terms; opening payable/advance balances; outlet-scoped supplier invoice receiving (GRN), purchase line tax/cost snapshots, purchase-in stock movements, immutable vendor ledger with running balance, supplier payment posting and idempotency. The Next.js procurement workspace supports vendor creation, GRN entry, supplier payments, receipt history and vendor statement viewing. The supplier returns workspace posts a credit note, reduces stock and debits the vendor ledger atomically; it validates remaining returnable quantities against original GRN lines. Purchase orders, invoice attachment/OCR and bill-level payment allocations remain future work.
- Cash Register API and web workspace: outlet-scoped open/current/close and recent-session history endpoints, cash-in/cash-out movement ledger, expected-vs-counted cash variance reconciliation, movement history, audit events, tenant RLS and owner permissions. POS cash tenders are automatically linked to the active register session; non-cash tenders are excluded from drawer cash. Cash-out is rejected if it exceeds expected drawer cash. Integer-paise calculations and focused reconciliation tests are added; the existing POS order test command now also executes the cash-register calculator tests in CI.
- Payment recording endpoint with required idempotency key, duplicate replay handling and outstanding balance validation; records merchant-entered tenders only (no gateway capture/verification).
- Outlet-level authorization is enforced across POS order creation/list/detail/status, payment recording and KDS queue/ticket status APIs; access requires an explicit tenant-wide outlet permission or a membership-to-outlet assignment, with focused authorization tests.
- Cross-tenant integration check proves a tenant can read only its own products and cannot insert another tenant's product.
- Local Docker Compose, separate runtime/migrator DB roles and migration runner.

## Implemented API endpoints
- GET /api/v1/orders/:orderId — retrieve an order, its line items and recorded payments.
- GET /api/v1/kitchen/tickets?outletId=:id — list active outlet kitchen tickets and item snapshots.
- PATCH /api/v1/kitchen/tickets/:ticketId/status — update a kitchen ticket through validated status transitions.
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
- POST /api/v1/billing/invoices — create a draft from an assigned outlet price list.
- POST /api/v1/billing/invoices/:invoiceId/issue — allocate a financial-year invoice number and issue the immutable invoice.
- GET /api/v1/billing/invoices/:invoiceId — retrieve invoice, item and tax snapshots.
- Catalog category, unit, product, variant, barcode, price-list, discount and tax-profile endpoints documented in docs/architecture/API.md.
- GET /api/v1/catalog/outlets/:outletId/price-lists — list only active price lists assigned to an outlet.
- PATCH /api/v1/catalog/products/:productId/barcodes/:barcodeId — update a barcode.
- POST /api/v1/catalog/products/:productId/barcodes/:barcodeId/deactivate — soft-deactivate a barcode.

## Not yet implemented — do not assume availability
- Shift handover, cashier-specific cash custody and cash drawer/printer hardware integration; realtime push/WebSocket delivery for POS/KDS; current KDS uses authenticated API polling every 8 seconds.
- KDS realtime updates, station routing, printer integration and hardware testing. The current KDS web screen uses sample tickets and local state only.
- Payment gateway integration and provider-side UPI/card verification/capture, refunds and settlement reconciliation.
- Discount authorisation/manager overrides and POS-to-statutory-invoice generation/issue linkage remain incomplete. POS tax calculation uses supplied place-of-supply basis and configured tax profiles; legal tax treatment still requires accountant review.
- POS web checkout is connected to authenticated outlet, product, outlet-assigned price-list, order, payment-tender and recent-order APIs. Price-list selection is constrained to the selected outlet. The server resolves final prices, active catalogue discounts and GST. A printable order/payment receipt is available from recent orders; it explicitly states it is not a statutory GST tax invoice. Inventory availability, table management and provider-side payment capture remain incomplete.
- POS requires the operator to explicitly select place-of-supply state; the server applies configured tax profiles. This does not replace accountant review of legal place-of-supply treatment.
- Statutory invoice PDF/print layout, payment capture/allocation, refunds, credit notes and void workflow. The current printable POS receipt is an order/payment receipt only.
- Discounts in invoice draft/issue workflow; current invoice draft uses active catalogue price and GST profile only.
- Customer master/CRM, verified GSTIN validation and address-based legal place-of-supply determination. The draft requires the merchant/accountant to explicitly supply the place-of-supply state and basis.
- GST registration validation, e-invoice/IRN, e-way bill, GSTR reporting and accountant-reviewed statutory compliance.
- The GST calculator and invoice workflow are foundational; they are not a complete legally compliant invoicing workflow. Supply classification, place of supply, HSN/SAC and tax treatment require accountant review for the applicable transaction.
- Email verification delivery and verification endpoint.
- SMS/WhatsApp OTP verification.
- Password reset, MFA and social login.
- Login throttling, lockout policy and full security event monitoring.
- Authentication service unit coverage added for refresh-token rotation, missing/revoked-session rejection, inactive-membership rejection and logout revocation scoping. Full integration coverage for registration, concurrent refresh-token rotation/replay, tenant switching and end-to-end RLS session lifecycle remains outstanding.
- Full outlet assignment administration and user invitation workflow.
- Automated integration tests for invoice lifecycle and authentication.
- Product bulk import/export, discount authorisation/manager overrides, purchase order approvals, recipe-based ingredient consumption, stock transfers between outlets, cancelled-order reversal tests, outlet price-list reassignment/removal, delivery and subscription billing.
- Production secrets management, managed database deployment, backups and monitoring.

## Release gate
Do not deploy to production or onboard real customers until migrations have been run against a clean PostgreSQL instance, CI build passes, authentication and cross-tenant integration tests pass, rate limiting and verification flows are implemented, secrets are rotated, and a security review is signed off.
