import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { calculateGst } from './tax-calculator';

const profile = { taxType: 'gst' as const, gstRate: 5, taxInclusive: false };

test('splits intra-state GST equally into CGST and SGST', () => {
  const result = calculateGst({
    unitPrice: 100, quantity: 1, profile,
    supplierStateCode: '20', placeOfSupplyStateCode: '20',
  });
  assert.equal(result.supplyType, 'intra_state');
  assert.equal(result.taxableValuePaise, 10000);
  assert.equal(result.cgstPaise, 250);
  assert.equal(result.sgstPaise, 250);
  assert.equal(result.igstPaise, 0);
  assert.equal(result.totalPaise, 10500);
});

test('uses IGST for an inter-state supply', () => {
  const result = calculateGst({
    unitPrice: 100, quantity: 1, profile,
    supplierStateCode: '20', placeOfSupplyStateCode: '10',
  });
  assert.equal(result.supplyType, 'inter_state');
  assert.equal(result.cgstPaise, 0);
  assert.equal(result.sgstPaise, 0);
  assert.equal(result.igstPaise, 500);
  assert.equal(result.totalPaise, 10500);
});

test('extracts GST from a tax-inclusive price', () => {
  const result = calculateGst({
    unitPrice: 105, quantity: 1,
    profile: { ...profile, taxInclusive: true },
    supplierStateCode: '20', placeOfSupplyStateCode: '20',
  });
  assert.equal(result.taxableValuePaise, 10000);
  assert.equal(result.totalTaxPaise, 500);
  assert.equal(result.totalPaise, 10500);
});

test('calculates cess in addition to GST', () => {
  const result = calculateGst({
    unitPrice: 100, quantity: 1,
    profile: { ...profile, cessRate: 1 },
    supplierStateCode: '20', placeOfSupplyStateCode: '20',
  });
  assert.equal(result.cessPaise, 100);
  assert.equal(result.totalTaxPaise, 600);
  assert.equal(result.totalPaise, 10600);
});

test('does not apply GST rates to exempt supplies', () => {
  const result = calculateGst({
    unitPrice: 100, quantity: 1,
    profile: { taxType: 'exempt', gstRate: 0, cessRate: 0, taxInclusive: false },
    supplierStateCode: '20', placeOfSupplyStateCode: '20',
  });
  assert.equal(result.supplyType, 'not_applicable');
  assert.equal(result.totalTaxPaise, 0);
  assert.equal(result.totalPaise, 10000);
});

test('rejects missing or malformed GST jurisdiction codes', () => {
  assert.throws(() => calculateGst({
    unitPrice: 100, quantity: 1, profile,
    supplierStateCode: 'JH', placeOfSupplyStateCode: '20',
  }), /two-digit GST state code/);
});

test('keeps fractional quantities and odd-paise GST totals reconcilable', () => {
  const result = calculateGst({
    unitPrice: 0.1, quantity: 1.5, profile,
    supplierStateCode: '20', placeOfSupplyStateCode: '20',
  });
  assert.equal(result.unitPricePaise, 10);
  assert.equal(result.grossBeforeTaxPaise, 15);
  assert.equal(result.cgstPaise, 0);
  assert.equal(result.sgstPaise, 1);
  assert.equal(result.totalTaxPaise, 1);
  assert.equal(result.totalPaise, 16);
  assert.equal(result.taxableValuePaise + result.totalTaxPaise + result.roundingAdjustmentPaise, result.totalPaise);
});

test('extracts GST and cess together from a tax-inclusive amount', () => {
  const result = calculateGst({
    unitPrice: 106, quantity: 1,
    profile: { ...profile, cessRate: 1, taxInclusive: true },
    supplierStateCode: '20', placeOfSupplyStateCode: '20',
  });
  assert.equal(result.taxableValuePaise, 10000);
  assert.equal(result.cgstPaise, 250);
  assert.equal(result.sgstPaise, 250);
  assert.equal(result.cessPaise, 100);
  assert.equal(result.totalTaxPaise, 600);
  assert.equal(result.totalPaise, 10600);
  assert.equal(result.roundingAdjustmentPaise, 0);
});

test('rejects invalid GST rates and non-positive quantities', () => {
  assert.throws(() => calculateGst({
    unitPrice: 100, quantity: 1, profile: { ...profile, gstRate: 101 },
    supplierStateCode: '20', placeOfSupplyStateCode: '20',
  }), /gstRate must be between 0 and 100/);
  assert.throws(() => calculateGst({
    unitPrice: 100, quantity: 0, profile,
    supplierStateCode: '20', placeOfSupplyStateCode: '20',
  }), /quantity must be greater than zero/);
});
