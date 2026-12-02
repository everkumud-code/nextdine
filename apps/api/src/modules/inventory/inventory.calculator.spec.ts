import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateStockMovement } from './inventory.calculator';

test('opening and inbound adjustments increase on-hand stock',()=>{
  assert.deepEqual(calculateStockMovement('0.0000',12.5,'opening',3),{quantityDelta:'12.5000',quantityAfter:'12.5000'});
  assert.deepEqual(calculateStockMovement('12.5000',2.25,'adjustment_in',3),{quantityDelta:'2.2500',quantityAfter:'14.7500'});
});

test('POS sale movement depletes tracked stock',()=>{
  assert.deepEqual(calculateStockMovement('8.0000',2,'sale',3),{quantityDelta:'-2.0000',quantityAfter:'6.0000'});
});

test('outbound adjustments and wastage reduce stock exactly',()=>{
  assert.deepEqual(calculateStockMovement('10.0000',1.25,'wastage',3),{quantityDelta:'-1.2500',quantityAfter:'8.7500'});
});

test('stock movement cannot create a negative balance',()=>{
  assert.throws(()=>calculateStockMovement('1.0000',1.0001,'adjustment_out',4),/Insufficient stock/);
});

test('unit precision is enforced',()=>{
  assert.throws(()=>calculateStockMovement('5.0000',1.234,'adjustment_in',2),/decimal places/);
});

test('sub-unit arithmetic avoids floating-point drift',()=>{
  assert.deepEqual(calculateStockMovement('0.1000',0.2,'return_in',3),{quantityDelta:'0.2000',quantityAfter:'0.3000'});
});

test('purchase receipt movement increases outlet stock',()=>{
  assert.deepEqual(calculateStockMovement('3.0000',4.5,'purchase_in',3),{quantityDelta:'4.5000',quantityAfter:'7.5000'});
});

test('supplier return movement depletes stock and rejects excess quantity',()=>{
  assert.deepEqual(calculateStockMovement('7.5000',2.25,'return_out',3),{quantityDelta:'-2.2500',quantityAfter:'5.2500'});
  assert.throws(()=>calculateStockMovement('1.0000',1.0001,'return_out',4),/Insufficient stock/);
  assert.throws(()=>calculateStockMovement('5.0000',0.1234,'return_out',2),/decimal places/);
});
