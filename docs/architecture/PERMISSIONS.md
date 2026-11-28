# Permission Model

Use permission-based RBAC plus tenant, organization and outlet scope. Do not hardcode role-name checks in domain services.

Permission format: `<domain>.<resource>.<action>.<scope>`.
Examples: `catalog.products.create.tenant`, `orders.view.assigned_outlets`, `pos.invoice.refund.outlet`, `inventory.stock.adjust.outlet`, `finance.reports.view.all_outlets`, `users.membership.manage.tenant`.

Scopes: platform, tenant, organization, assigned_outlets, outlet, own.

## Baseline platform roles
platform_owner, platform_admin, platform_support, billing_operator, security_auditor.

## Baseline restaurant roles
owner, tenant_admin, organization_admin, outlet_manager, accountant, cashier, waiter, kitchen_manager, chef, store_manager, purchase_manager, delivery_manager, rider, customer_support.

## High-risk actions
Invoice void/cancel, refunds, discounts above threshold, cash drawer adjustment, stock adjustment/write-off, purchase approval, vendor payment, financial export, membership/role changes, integration secret rotation and subscription cancellation require explicit permissions and may require maker-checker approval.

## Evaluation order
1 authenticated principal/session; 2 tenant membership; 3 tenant status and subscription entitlements; 4 permission; 5 data scope; 6 outlet assignment; 7 record ownership/state transition; 8 approval requirement.

Platform support has no implicit access to tenant financial or personal data.
