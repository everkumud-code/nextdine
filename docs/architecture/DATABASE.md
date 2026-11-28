# Database Architecture

## Conventions
- PostgreSQL is the transactional source of truth.
- UUID primary keys; timestamptz in UTC; outlet/tenant timezone stored explicitly.
- Numeric/decimal for money and quantities, never binary float; persist currency code.
- Explicit state and status-history tables.
- Foreign keys and tenant-aware composite constraints.
- Posted invoices, payments, refunds, settlements and stock movements are append-only; corrections use compensating records.
- Soft delete only for appropriate master data.

## Tenant ownership
Every tenant-owned table either carries tenant_id directly or has an enforced parent ownership path. Use tenant_id on high-risk/high-volume tables. Use composite foreign keys to prevent cross-tenant references.

## Core table groups
**Platform:** tenants, organizations, brands, outlets, tenant_domains, subscriptions, plans, entitlements, SaaS invoices/payments, usage_records, audit_logs.

**Identity:** users, tenant_memberships, roles, permissions, role_permissions, membership_roles, outlet_assignments, auth_sessions, verification_challenges, login_attempts.

**Catalog:** categories, subcategories, products, variants, SKUs, barcodes, units, unit_conversions, modifier_groups, modifiers, menus, menu_items, price_lists, product_prices, outlet_product_availability, combos.

**Orders/billing:** orders, order_items, item_modifiers, order_status_history, order_events, idempotency_keys, invoices, invoice_items, tax_lines, payment_transactions, refunds, credit_notes, cash_sessions, cash_movements, settlement_batches and commissions.

**Kitchen/delivery:** kitchens, stations, routing_rules, KOT tickets/items, preparation_events, delivery_zones, rates, riders, shifts, assignments, tracking and proof_of_delivery.

**Inventory/procurement:** inventory_items, recipes, recipe_versions, recipe_items, warehouses, stock_balances, stock_movements, batches, counts, transfers, wastage, vendors, purchase_orders, goods_receipts, vendor_invoices and payments.

**CRM/finance/integrations:** customers, addresses, consents, loyalty, coupons, feedback, expenses, journals, integration credential references, external mappings, webhooks, sync jobs, outbox_events and failed_jobs.

## Critical constraints
- Unique (tenant_id, outlet_code).
- Unique (tenant_id, SKU) when required.
- Unique provider/account/outlet/external-order identity.
- Unique invoice number within configured tenant/outlet series.
- Unique idempotency key within operation scope.
- Stock movement references source document and immutable quantity/unit/cost snapshots.
- Order item price, tax, discount and modifier values are snapshotted at placement.

## Migration order
1 platform/identity; 2 tenant/outlet security; 3 catalog; 4 orders/outbox; 5 POS/billing; 6 kitchen; 7 integrations; 8 inventory/procurement; 9 delivery; 10 CRM/finance; 11 subscriptions/usage.