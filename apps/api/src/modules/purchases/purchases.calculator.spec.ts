import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePurchaseLineAmounts,decimalToScaled,formatPaise,samePurchaseReplayLines,sameSupplierReturnReplayLines } from './purchases.calculator';

test('purchase line calculates taxable value and GST in integer paise',()=>{
 const line=calculatePurchaseLineAmounts(2.5,100,5);
 assert.equal(line.taxable,'250.00');
 assert.equal(line.tax,'12.50');
 assert.equal(line.total,'262.50');
});
test('purchase calculator rounds half paise consistently',()=>{
 const line=calculatePurchaseLineAmounts(1,0.005,0);
 assert.equal(line.taxable,'0.01');
 assert.equal(line.total,'0.01');
});
test('purchase calculator supports fractional quantity and unit cost',()=>{
 const line=calculatePurchaseLineAmounts(0.3333,12.3456,18);
 assert.equal(line.taxable,'4.11');
 assert.equal(line.tax,'0.74');
 assert.equal(line.total,'4.85');
});
test('decimal precision and invalid quantities are rejected',()=>{
 assert.throws(()=>decimalToScaled(1.23456,4),/decimal places/);
 assert.throws(()=>calculatePurchaseLineAmounts(0,10,5),/Invalid purchase/);
 assert.throws(()=>calculatePurchaseLineAmounts(1,10,100.001),/Invalid purchase/);
});
test('paise formatting retains two decimal places',()=>{
 assert.equal(formatPaise(12345n),'123.45');
 assert.equal(formatPaise(7n),'0.07');
});

test('purchase replay comparison ignores line order but detects changed variant, PO link and amounts',()=>{
 const a=[{productId:'p1',variantId:'v1',purchaseOrderItemId:'po1',quantity:2,unitCost:3.125,taxRate:5},{productId:'p2',quantity:1,unitCost:10,taxRate:0}];
 const reordered=[a[1],a[0]];
 assert.equal(samePurchaseReplayLines(a,reordered),true);
 assert.equal(samePurchaseReplayLines(a,[{...a[0],variantId:'v2'},a[1]]),false);
 assert.equal(samePurchaseReplayLines(a,[{...a[0],purchaseOrderItemId:'po2'},a[1]]),false);
 assert.equal(samePurchaseReplayLines(a,[{...a[0],unitCost:3.126},a[1]]),false);
});
test('supplier return replay comparison is order independent and quantity-sensitive',()=>{
 const a=[{purchaseReceiptItemId:'ri1',quantity:1.25},{purchaseReceiptItemId:'ri2',quantity:2}];
 assert.equal(sameSupplierReturnReplayLines(a,[a[1],a[0]]),true);
 assert.equal(sameSupplierReturnReplayLines(a,[{...a[0],quantity:1.5},a[1]]),false);
});
