# Development Roadmap

## M0 — Upstream and architecture audit
Verify licences, pin revisions, inventory dependencies, identify reusable modules/gaps, threat-model tenancy and money flows. Exit: approved ADRs and reuse register.

## M1 — Platform and tenancy
Monorepo tooling/CI, PostgreSQL migrations, tenants, organizations, brands, outlets, auth, memberships, RBAC, RLS, automated isolation tests, audit log and outbox. Exit: two test tenants pass negative cross-tenant tests.

## M2 — Restaurant setup/catalog
Onboarding, categories, products, SKU/barcodes/UOM, variants/modifiers, menus, price lists, outlet availability, bulk import/export. Exit: tenant configures outlet-specific menus/prices.

## M3 — Orders/POS
Order state machine, dine-in/tables, takeaway/delivery types, POS, discounts, checkout, invoice numbering/tax snapshots, tender records, cash sessions, printer adapter. Exit: POS-to-invoice workflow.

## M4 — Kitchen
KOT, station routing, KDS, real-time events, prep timers, cancellation/modification handling. Exit: correct kitchen routing and completion.

## M5 — Direct ordering
Storefront, cart/checkout, gateway, QR, tracking, notification templates/consent. Exit: direct order enters common order engine.

## M6 — Aggregators
Connector interface, approved Swiggy and Zomato adapters, mappings, idempotent webhooks, status/menu sync where supported, reconciliation/monitoring. Exit: partner-approved test or documented external blocker.

## M7 — Inventory/procurement
Items, recipes/BOM, stock ledger/batches/transfers, wastage/counts, vendors, PO/GRN, consumption reconciliation. Exit: sale creates correct stock movements.

## M8 — Delivery
Zones/rates, riders/shifts, assignments, Flutter rider app, OTP/proof, COD/settlement. Exit: delivered and reconciled order.

## M9 — SaaS commercial engine
Plans/trials/entitlements, subscription billing, usage, tenant lifecycle, support, analytics. Exit: new restaurant self-onboards and pays.

## M10 — Native customer app/business modules
Flutter customer app, discovery, loyalty/CRM, reservations, expenses, finance and advanced reporting. Exit: Android/iOS release candidates.

## M11 — Production readiness
Load/security testing, backup restore drill, DR runbook, monitoring, Anovia UAT, docs and release process. Exit: signed checklist.

Milestones may overlap only after contracts/dependencies are stable. UI screenshots alone never constitute completion.
