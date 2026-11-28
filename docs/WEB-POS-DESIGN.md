# NextDine Web POS — UI Foundation

## Design direction
- Primary palette: forest green, sage green, off-white and white.
- Visual language: restrained rounded surfaces, quiet borders, clear typography and generous spacing.
- Operational layout: persistent workspace navigation, service status and shift context, menu catalogue, category filters, search, order panel and payment controls.
- Interaction reference: tactile, clearly grouped controls inspired by professional DJ/hardware interfaces; no decorative control should imply a backend action that is not implemented.

## Current preview capabilities
- Responsive desktop and mobile POS workspace.
- Menu category filtering and text search.
- Add menu items to the current cart; increment/decrement quantities.
- Dine-in, takeaway and delivery order-type selection.
- Discount preview and payment-method selection (UPI, cash, card).
- Dashboard summary cards and outlet identity.

## Preview limitations
- Menu, sales metrics and order identifiers are demonstration data.
- Checkout clears the local cart and displays a demo confirmation only. No payment is collected and no order is persisted.
- Tax is shown as an illustrative 5% estimate only. It is not a statutory tax determination and must not be used for live billing.
- Navigation items outside POS are presentation placeholders.
- Next integration milestone: authenticated tenant/outlet context, live catalogue and price lists, server-side tax/invoice calculation, order/KOT lifecycle, payment capture and receipt printing.

## Local development

```bash
pnpm install
pnpm dev:web
```

The web application is served by Next.js on its default local development port.
