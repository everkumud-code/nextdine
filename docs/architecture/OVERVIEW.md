# Architecture Overview

## Style
Start with a modular monolith with explicit bounded contexts and asynchronous workers. Extract services only when scale or independent deployment justifies the cost.

## Bounded contexts
- Platform: tenants, organizations, subscriptions, entitlements, usage, support.
- Identity: users, memberships, sessions, roles, permissions, scopes.
- Restaurant setup: brands, outlets, hours, tax and invoice configuration.
- Catalog: categories, products, variants, modifiers, menus, price lists, availability.
- Orders: channel intake, order lifecycle, items, events, cancellation.
- POS/Billing: cash sessions, invoices, taxes, tenders, refunds, credit notes.
- Kitchen: kitchens, stations, routing, KOT, KDS and prep events.
- Delivery: zones, rates, riders, assignments, tracking, proof of delivery.
- Inventory: ingredients, recipes, batches, balances, movements, counts, wastage.
- Procurement: suppliers, purchase orders, receipts, vendor invoices and payments.
- CRM: customers, addresses, consent, loyalty, feedback and complaints.
- Finance: expenses, settlements, commissions and reporting.
- Integrations: provider connections, secret references, mappings, webhooks and sync jobs.

## Deployment components
Next.js admin/POS/KDS/storefront; NestJS API; PostgreSQL; Redis; background workers; private object storage; Flutter customer/rider apps; logs, metrics and traces.

## Critical order flow
Channel adapter -> verified intake -> idempotency check -> tenant/outlet resolution -> catalog mapping -> validation -> persistence -> transactional outbox -> kitchen routing -> KOT/KDS -> fulfillment -> invoice/payment reconciliation -> inventory movement -> analytics.

Represent aggregator order value, provider payment status, commission and actual settlement separately.

## Reliability patterns
Transactional outbox, idempotent commands, exponential retry with jitter, dead-letter queue, explicit order state machine, optimistic concurrency, append-only financial/stock ledgers, timeouts and circuit breakers.

## Offline POS
Cloud is the system of record. POS may maintain an encrypted local catalog cache and durable local command queue. Use globally unique IDs/idempotency keys; never silently discard conflicts. Aggregator intake and online payment authorization cannot be guaranteed offline.
