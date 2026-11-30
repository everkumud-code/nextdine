import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDiscount } from './discount-calculator';

test('applies a percentage discount in integer paise', () => {
  assert.deepEqual(calculateDiscount({unitPrice:199.99,quantity:2,discountType:'percentage',discountValue:10}), {listUnitPricePaise:19999,unitPricePaise:17999,discountAmountPaise:4000});
});

test('applies a fixed per-unit discount and caps it at the list price', () => {
  assert.deepEqual(calculateDiscount({unitPrice:50,quantity:3,discountType:'fixed',discountValue:15}), {listUnitPricePaise:5000,unitPricePaise:3500,discountAmountPaise:4500});
  assert.deepEqual(calculateDiscount({unitPrice:50,quantity:1,discountType:'fixed',discountValue:80}), {listUnitPricePaise:5000,unitPricePaise:0,discountAmountPaise:5000});
});

test('leaves lines unchanged when no active discount is selected', () => {
  assert.deepEqual(calculateDiscount({unitPrice:100,quantity:1}), {listUnitPricePaise:10000,unitPricePaise:10000,discountAmountPaise:0});
});

test('rejects invalid percentage discounts', () => {
  assert.throws(() => calculateDiscount({unitPrice:100,quantity:1,discountType:'percentage',discountValue:101}), /cannot exceed 100/);
});