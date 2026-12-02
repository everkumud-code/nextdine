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
  assert.equal(calculateCashVariance('100.10','100.00'),'-0.10');
  assert.equal(calculateCashVariance('99.90','100.00'),'0.10');
  assert.equal(calculateCashVariance('100.00','100.00'),'0.00');
});

test('cash-out validation rejects malformed and over-precision amounts',()=>{
  assert.throws(()=>assertCashAvailable('100.00','100.001'),/at most two decimal places/);
  assert.throws(()=>assertCashAvailable('100.001','10.00'),/at most two decimal places/);
  assert.throws(()=>assertCashAvailable('100.00','-0.01'),/non-negative/);
  assert.throws(()=>assertCashAvailable('100.00','NaN'),/non-negative/);
});

test('cash variance rejects invalid precision and preserves large exact paise values',()=>{
  assert.throws(()=>calculateCashVariance('10.001','10.00'),/at most two decimal places/);
  assert.throws(()=>calculateCashVariance('10.00','10.001'),/at most two decimal places/);
  assert.equal(calculateCashVariance('90071992547409.91','90071992547409.92'),'0.01');
});

test('cash calculator rejects non-canonical strings instead of coercing them',()=>{
 for(const invalid of ['',' 1.00','+1.00','1e2','.50','1.']){
  assert.throws(()=>calculateExpectedCash({openingFloat:invalid,cashSales:'0',cashIn:'0',cashOut:'0'}));
 }
});

test('cash variance handles exact large values and zero',()=>{
 assert.equal(calculateCashVariance('90071992547409.91','90071992547409.91'),'0.00');
 assert.equal(calculateCashVariance('0.00','0.01'),'0.01');
 assert.equal(calculateCashVariance('0.01','0.00'),'-0.01');
});
