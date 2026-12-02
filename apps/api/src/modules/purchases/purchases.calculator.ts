export type PurchaseLineAmounts={taxable:string;tax:string;total:string;taxablePaise:bigint;taxPaise:bigint};
export function decimalToScaled(value:number|string,digits:number):bigint{
 const raw=String(value),match=/^(\d+)(?:\.(\d+))?$/.exec(raw);
 if(!match)throw new RangeError('Invalid decimal value');
 const fraction=match[2]??'';
 if(fraction.length>digits)throw new RangeError(`Value supports at most ${digits} decimal places`);
 return BigInt(match[1]??'0')*10n**BigInt(digits)+BigInt(fraction.padEnd(digits,'0')||'0');
}
export function formatPaise(paise:bigint):string{
 const sign=paise<0n?'-':'';
 const absolute=paise<0n?-paise:paise;
 return sign+(absolute/100n).toString()+'.'+(absolute%100n).toString().padStart(2,'0');
}
export function calculatePurchaseLineAmounts(quantity:number|string,unitCost:number|string,taxRate:number|string):PurchaseLineAmounts{
 const quantityUnits=decimalToScaled(quantity,4),costUnits=decimalToScaled(unitCost,4),rate=decimalToScaled(taxRate,3);
 if(quantityUnits<=0n||costUnits<0n||rate<0n||rate>100000n)throw new RangeError('Invalid purchase quantity, cost or tax rate');
 const taxablePaise=(quantityUnits*costUnits+500000n)/1000000n;
 const taxPaise=(taxablePaise*rate+50000n)/100000n;
 return {taxable:formatPaise(taxablePaise),tax:formatPaise(taxPaise),total:formatPaise(taxablePaise+taxPaise),taxablePaise,taxPaise};
}

export type PurchaseReplayLine={productId:string;variantId?:string|null;purchaseOrderItemId?:string|null;quantity:number|string;unitCost:number|string;taxRate:number|string};
export function samePurchaseReplayLines(left:PurchaseReplayLine[],right:PurchaseReplayLine[]):boolean{
 const key=(x:PurchaseReplayLine)=>JSON.stringify([x.productId,x.variantId??'',x.purchaseOrderItemId??'',decimalToScaled(x.quantity,4).toString(),decimalToScaled(x.unitCost,4).toString(),decimalToScaled(x.taxRate,3).toString()]);
 const a=left.map(key).sort(),b=right.map(key).sort();
 return a.length===b.length&&a.every((value,index)=>value===b[index]);
}
export type SupplierReturnReplayLine={purchaseReceiptItemId:string;quantity:number|string};
export function sameSupplierReturnReplayLines(left:SupplierReturnReplayLine[],right:SupplierReturnReplayLine[]):boolean{
 const key=(x:SupplierReturnReplayLine)=>JSON.stringify([x.purchaseReceiptItemId,decimalToScaled(x.quantity,4).toString()]);
 const a=left.map(key).sort(),b=right.map(key).sort();
 return a.length===b.length&&a.every((value,index)=>value===b[index]);
}

export function addRequestedQuantityWithinAvailable(requested:Map<string,bigint>,itemId:string,quantity:number|string,available:bigint):boolean{
 const next=(requested.get(itemId)??0n)+decimalToScaled(quantity,4);
 if(next>available)return false;
 requested.set(itemId,next);
 return true;
}
