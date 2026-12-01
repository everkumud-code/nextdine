import test from 'node:test';
import assert from 'node:assert/strict';
import { ConflictException } from '@nestjs/common';
import { BillingService } from './billing.service';

const principal = {
  sub: '10000000-0000-4000-8000-000000000001',
  tenantId: '20000000-0000-4000-8000-000000000002',
  membershipId: '30000000-0000-4000-8000-000000000003',
  role: 'owner',
};

test('does not issue an empty draft invoice or consume a number', async () => {
  const statements: string[] = [];
  const service = new BillingService({
    connect: async () => ({
      query: async (sql: string) => {
        statements.push(sql);
        if (sql.includes('SELECT 1 FROM membership_roles')) return { rows: [{}], rowCount: 1 };
        if (sql.includes('SELECT i.id,i.outlet_id,i.status,i.created_at,o.timezone')) return { rows: [{ id: 'invoice', outlet_id: 'outlet', status: 'draft', timezone: 'Asia/Kolkata' }], rowCount: 1 };
        if (sql.includes('SELECT count(*)::int AS count FROM invoice_items')) return { rows: [{ count: 0 }], rowCount: 1 };
        return { rows: [], rowCount: 1 };
      },
      release: () => undefined,
    }),
  } as never);

  await assert.rejects(
    () => service.issue(principal, '40000000-0000-4000-8000-000000000004'),
    (error: unknown) => error instanceof ConflictException && error.message.includes('without at least one line item'),
  );
  assert.ok(statements.some(sql => sql.includes('SELECT count(*)::int AS count FROM invoice_items')));
  assert.ok(!statements.some(sql => sql.includes('INSERT INTO invoice_series')));
  assert.ok(!statements.some(sql => sql.includes("status='issued'")));
});

test('rejects an inactive variant when creating an invoice draft', async () => {
  const statements: string[] = [];
  const service = new BillingService({
    connect: async () => ({
      query: async (sql: string) => {
        statements.push(sql);
        if (sql.includes('SELECT 1 FROM membership_roles')) return { rows: [{}], rowCount: 1 };
        if (sql.includes('FROM outlets o JOIN organizations org')) return { rows: [{ id: 'outlet', currency: 'INR', outlet_state: '20', organization_state: '20', organization_name: 'Merchant', gstin: null }], rowCount: 1 };
        if (sql.includes('FROM price_lists pl')) return { rows: [{ id: 'list', currency: 'INR' }], rowCount: 1 };
        if (sql.includes('INSERT INTO invoices(')) return { rows: [{ id: 'invoice', status: 'draft', currency: 'INR' }], rowCount: 1 };
        if (sql.includes('FROM products p') && sql.includes('LEFT JOIN product_variants v')) return { rows: [], rowCount: 0 };
        return { rows: [], rowCount: 1 };
      },
      release: () => undefined,
    }),
  } as never);
  await assert.rejects(
    () => service.createDraft(principal, {
      outletId: '40000000-0000-4000-8000-000000000004',
      priceListId: '50000000-0000-4000-8000-000000000005',
      customer: { name: 'Customer', billingAddress: {}, billingStateCode: '20' },
      placeOfSupply: { stateCode: '20', basis: 'merchant_confirmed' },
      lines: [{ productId: '70000000-0000-4000-8000-000000000007', variantId: '80000000-0000-4000-8000-000000000008', quantity: 1 }],
    }),
    /No active price or product\/variant not found for line 1/,
  );
  assert.ok(statements.some(sql => sql.includes('AND ($4::uuid IS NULL OR v.id IS NOT NULL)')));
});
