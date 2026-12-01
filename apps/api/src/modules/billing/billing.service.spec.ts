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
