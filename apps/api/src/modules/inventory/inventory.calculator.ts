export type InventoryMovementType='opening'|'adjustment_in'|'adjustment_out'|'wastage'|'return_in'|'return_out'|'sale'|'purchase_in';
const INBOUND=new Set<InventoryMovementType>(['opening','adjustment_in','return_in','purchase_in']);

function toUnits(value:number|string,precision:number):bigint {
  const raw=typeof value==='number'?value.toString():value.trim();
  const match=/^(\d+)(?:\.(\d+))?$/.exec(raw);
  if(!match)throw new RangeError('Quantity must be a positive decimal number');
  const fraction=match[2]??'';
  if(fraction.length>Math.min(precision,4))throw new RangeError(`Quantity supports at most ${Math.min(precision,4)} decimal places for this unit`);
  return BigInt(match[1]??'0')*10000n+BigInt(fraction.padEnd(4,'0')||'0');
}
function formatUnits(value:bigint):string {
  const whole=value/10000n;
  const fraction=(value%10000n).toString().padStart(4,'0');
  return whole.toString()+'.'+fraction;
}
export function calculateStockMovement(current:number|string,quantity:number|string,type:InventoryMovementType,precision=4):{quantityDelta:string;quantityAfter:string} {
  const currentUnits=toUnits(current,4);
  const movementUnits=toUnits(quantity,precision);
  if(movementUnits<=0n)throw new RangeError('Movement quantity must be greater than zero');
  const inbound=INBOUND.has(type);
  const next=currentUnits+(inbound?movementUnits:-movementUnits);
  if(next<0n)throw new RangeError('Insufficient stock: movement would make on-hand quantity negative');
  return {quantityDelta:(inbound?'':'-')+formatUnits(movementUnits),quantityAfter:formatUnits(next)};
}
