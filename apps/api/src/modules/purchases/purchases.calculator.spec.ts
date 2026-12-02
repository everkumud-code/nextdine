import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePurchaseLineAmounts,decimalToScaled,formatPaise,samePurchaseReplayLines,sameSupplierReturnReplayLines,addRequestedQuantityWithinAvailable } from './purchases.calculator';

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
 const first={productId:'p1',variantId:'v1',purchaseOrderItemId:'po1',quantity:2,unitCost:3.125,taxRate:5};
 const second={productId:'p2',quantity:1,unitCost:10,taxRate:0};
 const a=[first,second];
 assert.equal(samePurchaseReplayLines(a,[second,first]),true);
 assert.equal(samePurchaseReplayLines(a,[{...first,variantId:'v2'},second]),false);
 assert.equal(samePurchaseReplayLines(a,[{...first,purchaseOrderItemId:'po2'},second]),false);
 assert.equal(samePurchaseReplayLines(a,[{...first,unitCost:3.126},second]),false);
});
test('supplier return replay comparison is order independent and quantity-sensitive',()=>{
 const first={purchaseReceiptItemId:'ri1',quantity:1.25};
 const second={purchaseReceiptItemId:'ri2',quantity:2};
 const a=[first,second];
 assert.equal(sameSupplierReturnReplayLines(a,[second,first]),true);
 assert.equal(sameSupplierReturnReplayLines(a,[{...first,quantity:1.5},second]),false);
});

test('supplier return cumulative quantity guard rejects duplicate lines above available quantity',()=>{
 const requested=new Map<string,bigint>();
 assert.equal(addRequestedQuantityWithinAvailable(requested,'receipt-line-1',1.25,20000n),true);
 assert.equal(addRequestedQuantityWithinAvailable(requested,'receipt-line-1',0.75,20000n),true);
 assert.equal(addRequestedQuantityWithinAvailable(requested,'receipt-line-1',0.01,20000n),false);
 assert.equal(requested.get('receipt-line-1'),20000n);
});
test('supplier return quantity guard keeps separate receipt lines independent and rejects invalid decimals',()=>{
 const requested=new Map<string,bigint>();
 assert.equal(addRequestedQuantityWithinAvailable(requested,'receipt-line-a',1,10000n),true);
 assert.equal(addRequestedQuantityWithinAvailable(requested,'receipt-line-b',1,10000n),true);
 assert.throws(()=>addRequestedQuantityWithinAvailable(requested,'receipt-line-a',-0.1,10000n),/Invalid decimal/);
 assert.throws(()=>addRequestedQuantityWithinAvailable(requested,'receipt-line-a',1.00001,10000n),/decimal places/);
 assert.equal(requested.get('receipt-line-a'),10000n);
 assert.equal(requested.get('receipt-line-b'),10000n);
});

test('purchase tax calculation handles zero tax and the maximum supported rate',()=>{
 const zero=calculatePurchaseLineAmounts('3.0000','19.99','0.000');
 assert.equal(zero.tax,'0.00');
 assert.equal(zero.total,'59.97');
 const max=calculatePurchaseLineAmounts('1','100','100.000');
 assert.equal(max.tax,'100.00');
 assert.equal(max.total,'200.00');
});

test('purchase calculator rejects negative, signed, blank and exponent-form decimals',()=>{
 for(const value of ['-1','+1','',' 1','1e2']){
  assert.throws(()=>decimalToScaled(value,4),/Invalid decimal/);
 }
 assert.throws(()=>calculatePurchaseLineAmounts(1,-0.01,5),/Invalid purchase/);
});

test('purchase replay comparison treats absent and null optional links equivalently',()=>{
 const absent={productId:'item-1',quantity:'1.0000',unitCost:'2.50',taxRate:'5.000'};
 const explicitNull={...absent,variantId:null,purchaseOrderItemId:null};
 assert.equal(samePurchaseReplayLines([absent],[explicitNull]),true);
 assert.equal(samePurchaseReplayLines([absent],[{...absent,quantity:'1.0001'}]),false);
});

test('supplier return replay detects receipt-item identity changes',()=>{
 assert.equal(sameSupplierReturnReplayLines(
  [{purchaseReceiptItemId:'receipt-a',quantity:'1.0000'}],
  [{purchaseReceiptItemId:'receipt-b',quantity:'1.0000'}],
 ),false);
});

test('paise formatter renders signed amounts with a single leading sign',()=>{
 assert.equal(formatPaise(-1n),'-0.01');
 assert.equal(formatPaise(-12345n),'-123.45');
 assert.equal(formatPaise(0n),'0.00');
});
