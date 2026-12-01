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
      if (sql.includes('SELECT id FROM products WHERE id=$1 AND tenant_id=$2 AND is_active=true')) return { rows: found ? [{ id: 'product' }] : [], rowCount: found ? 1 : 0 };
      if (sql.includes('SELECT id,product_id,variant_id,valid_from,valid_to FROM product_discounts')) return { rows: found ? [{ id: 'discount', product_id: 'product', variant_id: null, valid_from: '2026-01-01T00:00:00.000Z', valid_to: null }] : [], rowCount: found ? 1 : 0 };
      if (sql.includes('SELECT id FROM product_discounts WHERE')) return { rows: [], rowCount: 0 };
      if (sql.includes('UPDATE product_discounts SET discount_type=')) return { rows: found ? [{ id: 'discount', discount_value: '10' }] : [], rowCount: found ? 1 : 0 };
      if (sql.includes('SELECT id,product_id,variant_id,valid_from,valid_to FROM product_prices')) return { rows: found ? [{ id: 'price', product_id: 'product', variant_id: null, valid_from: '2026-01-01T00:00:00.000Z', valid_to: null }] : [], rowCount: found ? 1 : 0 };
      if (sql.includes('SELECT id FROM product_prices WHERE')) return { rows: [], rowCount: 0 };
      if (sql.includes('UPDATE product_prices')) return { rows: found ? [{ id: 'price' }] : [], rowCount: found ? 1 : 0 };
      if (sql.includes('UPDATE product_discounts')) return { rows: found ? [{ id: 'discount', is_active: false }] : [], rowCount: found ? 1 : 0 };
      if (sql.includes('UPDATE product_barcodes SET is_active=false')) return { rows: found ? [{ id: 'barcode', is_active: false }] : [], rowCount: found ? 1 : 0 };
      if (sql.includes('SELECT id,variant_id FROM product_barcodes')) return { rows: found ? [{ id: 'barcode', variant_id: null }] : [], rowCount: found ? 1 : 0 };
      if (sql.includes('UPDATE product_barcodes SET barcode=')) return { rows: found ? [{ id: 'barcode', is_active: true }] : [], rowCount: found ? 1 : 0 };
      if (sql.includes('UPDATE product_variants SET is_active=false')) return { rows: found ? [{ id: 'variant', is_active: false }] : [], rowCount: found ? 1 : 0 };
      if (sql.includes('UPDATE product_variants SET')) return { rows: found ? [{ id: 'variant', is_active: true }] : [], rowCount: found ? 1 : 0 };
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

test('updates a variant within its parent product and records audit metadata', async () => {
  const { instance, statements } = service();
  const result = await instance.updateVariant(principal, '70000000-0000-4000-8000-000000000007', '80000000-0000-4000-8000-000000000008', { name: 'Large' }) as { variant: { id: string } };
  assert.equal(result.variant.id, 'variant');
  assert.ok(statements.some(sql => sql.includes('WHERE id=$1 AND tenant_id=$2 AND product_id=$3 AND is_active=true')));
  assert.ok(statements.some(sql => sql.includes('INSERT INTO audit_logs')));
});

test('does not update a variant outside its parent product', async () => {
  const { instance } = service(false);
  await assert.rejects(() => instance.updateVariant(principal, '70000000-0000-4000-8000-000000000007', '80000000-0000-4000-8000-000000000008', { name: 'Large' }), NotFoundException);
});

test('deactivates a variant using a tenant and parent-product scoped update', async () => {
  const { instance, statements } = service();
  const result = await instance.deactivateVariant(principal, '70000000-0000-4000-8000-000000000007', '80000000-0000-4000-8000-000000000008') as { variant: { is_active: boolean } };
  assert.equal(result.variant.is_active, false);
  assert.ok(statements.some(sql => sql.includes('UPDATE product_variants SET is_active=false')));
  assert.ok(statements.some(sql => sql.includes('INSERT INTO audit_logs')));
});

test('returns not found when a variant is already inactive or not owned by the product', async () => {
  const { instance } = service(false);
  await assert.rejects(() => instance.deactivateVariant(principal, '70000000-0000-4000-8000-000000000007', '80000000-0000-4000-8000-000000000008'), NotFoundException);
});

test('rejects overlapping price validity windows', async () => {
  const { instance } = service();
  const overlapService = new CatalogService({
    connect: async () => ({
      query: async (sql: string) => {
        if (sql.includes('SELECT 1 FROM membership_roles')) return { rows: [{}], rowCount: 1 };
        if (sql.includes('SELECT id FROM price_lists')) return { rows: [{ id: 'list' }], rowCount: 1 };
        if (sql.includes('SELECT id FROM products')) return { rows: [{ id: 'product' }], rowCount: 1 };
        if (sql.includes('SELECT id FROM product_prices WHERE')) return { rows: [{ id: 'overlap' }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined,
    }),
  } as never);
  await assert.rejects(() => overlapService.setPrice(principal, '40000000-0000-4000-8000-000000000004', { productId: '70000000-0000-4000-8000-000000000007', amount: 100 }), /overlaps an existing price/);
  void instance;
});

test('soft-deactivates a barcode and records an audit event', async () => {
  const { instance, statements } = service();
  const result = await instance.deactivateBarcode(principal, '70000000-0000-4000-8000-000000000007', '80000000-0000-4000-8000-000000000008') as { barcode: { is_active: boolean } };
  assert.equal(result.barcode.is_active, false);
  assert.ok(statements.some(sql => sql.includes('UPDATE product_barcodes SET is_active=false')));
  assert.ok(statements.some(sql => sql.includes('INSERT INTO audit_logs')));
});

test('updates barcode within its product and audits the change', async () => {
  const { instance, statements } = service();
  const result = await instance.updateBarcode(principal, '70000000-0000-4000-8000-000000000007', '80000000-0000-4000-8000-000000000008', { barcode: '8901234567890' }) as { barcode: { id: string } };
  assert.equal(result.barcode.id, 'barcode');
  assert.ok(statements.some(sql => sql.includes('WHERE id=$1 AND tenant_id=$2 AND product_id=$3 AND is_active=true')));
  assert.ok(statements.some(sql => sql.includes('INSERT INTO audit_logs')));
});


test('updates an active discount within its price list and audits it', async () => {
  const { instance, statements } = service();
  const result = await instance.updateDiscount(principal, '40000000-0000-4000-8000-000000000004', '60000000-0000-4000-8000-000000000006', { discountValue: 10 }) as { discount: { id: string } };
  assert.equal(result.discount.id, 'discount');
  assert.ok(statements.some(sql => sql.includes('UPDATE product_discounts SET discount_type=')));
  assert.ok(statements.some(sql => sql.includes('INSERT INTO audit_logs')));
});

test('rejects overlapping active discount periods', async () => {
  const overlapService = new CatalogService({
    connect: async () => ({
      query: async (sql: string) => {
        if (sql.includes('SELECT 1 FROM membership_roles')) return { rows: [{}], rowCount: 1 };
        if (sql.includes('SELECT id FROM price_lists')) return { rows: [{ id: 'list' }], rowCount: 1 };
        if (sql.includes('SELECT id FROM products')) return { rows: [{ id: 'product' }], rowCount: 1 };
        if (sql.includes('SELECT id FROM product_discounts WHERE')) return { rows: [{ id: 'overlap' }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined,
    }),
  } as never);
  await assert.rejects(() => overlapService.createDiscount(principal, '40000000-0000-4000-8000-000000000004', { productId: '70000000-0000-4000-8000-000000000007', discountType: 'percentage', discountValue: 10 }), /overlaps an active discount/);
});


test('does not create a variant for an archived product', async () => {
  const { instance, statements } = service(false);
  await assert.rejects(
    () => instance.createVariant(principal, '70000000-0000-4000-8000-000000000007', { name: 'Large' }),
    NotFoundException,
  );
  assert.ok(statements.some(sql => sql.includes('is_active=true')));
});

test('does not create a barcode for an archived product', async () => {
  const { instance, statements } = service(false);
  await assert.rejects(
    () => instance.createBarcode(principal, '70000000-0000-4000-8000-000000000007', { barcode: '8901234567890', symbology: 'ean13', isPrimary: true }),
    NotFoundException,
  );
  assert.ok(statements.some(sql => sql.includes('is_active=true')));
});

test('does not attach a barcode to an inactive variant', async () => {
  const statements: string[] = [];
  const instance = new CatalogService({
    connect: async () => ({
      query: async (sql: string) => {
        statements.push(sql);
        if (sql.includes('SELECT 1 FROM membership_roles')) return { rows: [{}], rowCount: 1 };
        if (sql.includes('SELECT id FROM products WHERE id=$1 AND tenant_id=$2 AND is_active=true')) return { rows: [{ id: 'product' }], rowCount: 1 };
        if (sql.includes('SELECT id FROM product_variants WHERE id=$1 AND product_id=$2 AND tenant_id=$3 AND is_active=true')) return { rows: [], rowCount: 0 };
        return { rows: [], rowCount: 1 };
      },
      release: () => undefined,
    }),
  } as never);
  await assert.rejects(
    () => instance.createBarcode(principal, '70000000-0000-4000-8000-000000000007', { barcode: '8901234567890', variantId: '80000000-0000-4000-8000-000000000008', symbology: 'ean13', isPrimary: true }),
    NotFoundException,
  );
  assert.ok(statements.some(sql => sql.includes('product_variants') && sql.includes('is_active=true')));
});

test('does not create a price on an inactive price list', async () => {
  const statements: string[] = [];
  const instance = new CatalogService({
    connect: async () => ({
      query: async (sql: string) => {
        statements.push(sql);
        if (sql.includes('SELECT 1 FROM membership_roles')) return { rows: [{}], rowCount: 1 };
        if (sql.includes('SELECT id FROM price_lists WHERE id=$1 AND tenant_id=$2 AND is_active=true')) return { rows: [], rowCount: 0 };
        return { rows: [{ id: 'product' }], rowCount: 1 };
      },
      release: () => undefined,
    }),
  } as never);
  await assert.rejects(() => instance.setPrice(principal, '40000000-0000-4000-8000-000000000004', { productId: '70000000-0000-4000-8000-000000000007', amount: 100 }), NotFoundException);
  assert.ok(statements.some(sql => sql.includes('price_lists') && sql.includes('is_active=true')));
  assert.ok(!statements.some(sql => sql.includes('INSERT INTO product_prices')));
});

test('does not create a discount on an inactive price list', async () => {
  const statements: string[] = [];
  const instance = new CatalogService({
    connect: async () => ({
      query: async (sql: string) => {
        statements.push(sql);
        if (sql.includes('SELECT 1 FROM membership_roles')) return { rows: [{}], rowCount: 1 };
        if (sql.includes('SELECT id FROM price_lists WHERE id=$1 AND tenant_id=$2 AND is_active=true')) return { rows: [], rowCount: 0 };
        return { rows: [{ id: 'product' }], rowCount: 1 };
      },
      release: () => undefined,
    }),
  } as never);
  await assert.rejects(() => instance.createDiscount(principal, '40000000-0000-4000-8000-000000000004', { productId: '70000000-0000-4000-8000-000000000007', discountType: 'percentage', discountValue: 10 }), NotFoundException);
  assert.ok(statements.some(sql => sql.includes('price_lists') && sql.includes('is_active=true')));
  assert.ok(!statements.some(sql => sql.includes('INSERT INTO product_discounts')));
});
