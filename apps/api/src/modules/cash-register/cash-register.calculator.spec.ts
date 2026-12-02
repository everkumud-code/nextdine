import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCashAvailable, calculateCashVariance, calculateExpectedCash } from './cash-register.calculator';

test('expected drawer cash includes float, cash sales and cash-in, less cash-out',()=>{
  assert.equal(calculateExpectedCash({openingFloat:'2000.00',cashSales:'1250.50',cashIn:'300.00',cashOut:'150.25'}),'3400.25');
});

test('drawer arithmetic is exact to the paise across fractional amounts',()=>{
  assert.equal(calculateExpectedCash({openingFloat:'0.10',cashSales:'0.20',cashIn:'0.30',cashOut:'0.40'}),'0.20');
});

test('cash-out equal to available drawer cash is permitted',()=>{
  assert.doesNotThrow(()=>assertCashAvailable('500.00','500.00'));
});

test('cash-out above available drawer cash is rejected',()=>{
  assert.throws(()=>assertCashAvailable('499.99','500.00'),/exceeds the expected cash available/);
});

test('invalid precision and negative cash values are rejected',()=>{
  assert.throws(()=>calculateExpectedCash({openingFloat:'10.001',cashSales:'0',cashIn:'0',cashOut:'0'}),/at most two decimal places/);
  assert.throws(()=>calculateExpectedCash({openingFloat:10.001,cashSales:0,cashIn:0,cashOut:0}),/at most two decimal places/);
  assert.equal(calculateExpectedCash({openingFloat:0.29,cashSales:0.01,cashIn:0,cashOut:0}),'0.30');
  assert.throws(()=>calculateExpectedCash({openingFloat:'-1.00',cashSales:'0',cashIn:'0',cashOut:'0'}),/non-negative/);
});

test('cash variance is exact for overages and shortages',()=>{
  assert.equal(calculateCashVariance('100.10','100.00'),'0.10');
  assert.equal(calculateCashVariance('99.90','100.00'),'-0.10');
  assert.equal(calculateCashVariance('100.00','100.00'),'0.00');
});
