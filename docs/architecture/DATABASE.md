# Database Architecture

## Conventions
- PostgreSQL transactional source of truth.
- UUID primary keys; timestamptz in UTC; outlet/tenant timezone stored explicitly.
- Numeric/decimal for money and quantities, never binary float; persist currency code.
- Explicit state and status-history tables.
- Foreign keys and tenant-aware composite constraints.
- Created/updated timestamps and actor IDs where appropriate.
- Posted invoices, payments, refunds, settlements and stock movements are append-only; corrections use compensating records.
- Soft delete only for appropriate master data.

## Tenant ownership
Every tenant-owned table either carries tenant_id directly or has an enforced parent ownership path. Prefer tenant_id on high-risk/high-volume tables. Use composite foreign keys such as (tenant_id, outlet_id) to prevent cross-tenant references.

## Core table groups
**Platform:** tenants, organizations, brands, outlets, tenant_domains, subscriptions, subscription_plans, subscription_items, feature_entitlements, SaaS invoices/payments, usage_records, audit_logs.

**Identity:** users, user_profiles, tenant_memberships, roles, permissions, role_permissions, user_roles, outlet_assignments, sessions, login_attempts, api_tokens.

**Catalog:** categories, subcategories, products, variants, SKUs, barcodes, units, unit_conversions, modifier_groups, modifiers, menus, menu_items, price_lists, product_prices, outlet_product_availability, combos, combo_items.

**Orders/billing:** orders, order_items, item_modifiers, order_status_history, order_events, order_external_references, idempotency_keys, invoices, invoice_items, invoice_tax_lines, payment_transactions, payment_allocations, refunds, credit_notes, cash_registers, cash_sessions, cash_movements, settlement_batches, settlement_lines, commission_records.

**Kitchen/delivery:** kitchens, kitchen_stations, kitchen_routing_rules, kot_tickets, kot_items, preparation_events, delivery_zones, delivery_rates, riders, rider_shifts, rider_assignments, delivery_events, delivery_location_samples, proof_of_delivery, rider_cash_settlements.

**Inventory/procurement:** inventory_items, inventory_categories, recipes, recipe_versions, recipe_items, warehouses, stock_balances, stock_movements, stock_batches, stock_counts, stock_transfers, wastage_records, vendors, purchase_orders, purchase_order_items, goods_receipts, goods_receipt_items, vendor_invoices, vendor_payments.

**CRM/finance:** customers, customer_addresses, customer_consents, loyalty_accounts, loyalty_transactions, coupons, promotions, campaign_logs, customer_feedback, complaints, expense_categories, expenses, bank_accounts, reconciliation_records, accounting_periods, journal_entries, journal_lines.

**Integrations:** integrations, integration_credential_refs, external_outlets, external_product_mappings, webhook_endpoints, webhook_events, integration_sync_jobs, integration_logs, outbox_events, failed_jobs.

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
