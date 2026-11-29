import test from 'node:test';
import assert from 'node:assert/strict';
import { NotFoundException } from '@nestjs/common';
import { CatalogService } from './catalog.service';

const principal = {
  sub: '10000000-0000-4000-8000-000000000001',
  tenantId: '20000000-0000-4000-8000-000000000002',
  membershipId: '30000000-0000-4000-8000-000000000003',
  role: 'owner',
};

function service(found = true) {
  const statements: string[] = [];
  const client = {
    query: async (sql: string) => {
      statements.push(sql);
      if (sql.includes('SELECT 1 FROM membership_roles')) return { rows: [{}], rowCount: 1 };
      if (sql.includes('UPDATE product_prices')) return { rows: found ? [{ id: 'price' }] : [], rowCount: found ? 1 : 0 };
      if (sql.includes('UPDATE product_discounts')) return { rows: found ? [{ id: 'discount', is_active: false }] : [], rowCount: found ? 1 : 0 };
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  };
  const pool = { connect: async () => client } as never;
  return { instance: new CatalogService(pool), statements };
}

test('updates a price only within the supplied tenant and price list', async () => {
  const { instance, statements } = service();
  const result = await instance.updatePrice(principal, '40000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000005', { amount: 125 }) as { price: { id: string } };
  assert.equal(result.price.id, 'price');
  assert.ok(statements.some(sql => sql.includes('WHERE id=$1 AND tenant_id=$2 AND price_list_id=$3')));
  assert.ok(statements.some(sql => sql.includes('INSERT INTO audit_logs')));
});

test('returns not found rather than updating a price outside the selected list', async () => {
  const { instance } = service(false);
  await assert.rejects(
    () => instance.updatePrice(principal, '40000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000005', { amount: 125 }),
    NotFoundException,
  );
});

test('deactivates a discount and records an audit event', async () => {
  const { instance, statements } = service();
  const result = await instance.deactivateDiscount(principal, '40000000-0000-4000-8000-000000000004', '60000000-0000-4000-8000-000000000006') as { discount: { is_active: boolean } };
  assert.equal(result.discount.is_active, false);
  assert.ok(statements.some(sql => sql.includes('INSERT INTO audit_logs')));
});

test('does not report success for a missing or already inactive discount', async () => {
  const { instance } = service(false);
  await assert.rejects(
    () => instance.deactivateDiscount(principal, '40000000-0000-4000-8000-000000000004', '60000000-0000-4000-8000-000000000006'),
    NotFoundException,
  );
});
