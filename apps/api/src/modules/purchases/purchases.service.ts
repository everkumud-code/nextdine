import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../database/database.module';
import { withTenantTransaction } from '../../database/tenant-context';
import type { AccessClaims } from '../auth/auth.types';
import { calculateStockMovement } from '../inventory/inventory.calculator';
import { calculatePurchaseLineAmounts as lineAmounts, decimalToScaled as scaled, formatPaise as money } from './purchases.calculator';

type VendorInput={name:string;legalName?:string|null;gstin?:string|null;phone?:string|null;email?:string|null;contactPerson?:string|null;paymentTermsDays:number;openingBalance:number;openingBalanceType:'payable'|'advance'};
type ReceiptItem={productId:string;variantId?:string|null;purchaseOrderItemId?:string;quantity:number;unitCost:number;taxRate:number};
type ReceiptInput={vendorId:string;supplierInvoiceNumber:string;supplierInvoiceDate:string;receivedDate:string;notes?:string;items:ReceiptItem[];idempotencyKey:string};
type PaymentInput={vendorId:string;paymentDate:string;method:'cash'|'upi'|'card'|'bank_transfer'|'cheque'|'other';amount:number;reference?:string;notes?:string;idempotencyKey:string};
type ReturnItem={purchaseReceiptItemId:string;quantity:number};
type ReturnInput={vendorId:string;creditNoteNumber:string;returnDate:string;notes?:string;items:ReturnItem[];idempotencyKey:string};

@Injectable()
export class PurchasesService{
 constructor(@Inject(PG_POOL) private readonly pool:Pool){}
 private async permission(c:PoolClient,p:AccessClaims,code:string){
  const r=await c.query('SELECT 1 FROM membership_roles mr JOIN role_permissions rp ON rp.tenant_id=mr.tenant_id AND rp.role_id=mr.role_id WHERE mr.membership_id=$1 AND mr.tenant_id=$2 AND rp.permission_code=$3 LIMIT 1',[p.membershipId,p.tenantId,code]);
  if(!r.rowCount)throw new ForbiddenException('Missing permission: '+code);
 }
 private async outletAccess(c:PoolClient,p:AccessClaims,outletId:string){
  const r=await c.query(`SELECT 1 WHERE EXISTS(SELECT 1 FROM user_outlet_assignments WHERE tenant_id=$1 AND membership_id=$2 AND outlet_id=$3)
   OR EXISTS(SELECT 1 FROM membership_roles mr JOIN role_permissions rp ON rp.tenant_id=mr.tenant_id AND rp.role_id=mr.role_id WHERE mr.tenant_id=$1 AND mr.membership_id=$2 AND rp.permission_code='outlets.view.tenant')`,[p.tenantId,p.membershipId,outletId]);
  if(!r.rowCount)throw new ForbiddenException('Membership is not assigned to this outlet');
 }
 private sameReceiptItems(a:ReceiptItem[],b:ReceiptItem[]){
  const key=(x:ReceiptItem)=>[x.productId,x.variantId??'',x.purchaseOrderItemId??'',scaled(x.quantity,4).toString(),scaled(x.unitCost,4).toString(),scaled(x.taxRate,3).toString()].join('|');
  const left=a.map(key).sort(),right=b.map(key).sort();
  return left.length===right.length&&left.every((value,index)=>value===right[index]);
 }
 private async receiptReplayMatches(c:PoolClient,tenantId:string,receiptId:string,items:ReceiptItem[]){
  const rows=await c.query('SELECT product_id,variant_id,purchase_order_item_id,quantity,unit_cost,tax_rate FROM purchase_receipt_items WHERE tenant_id=$1 AND receipt_id=$2 ORDER BY line_number',[tenantId,receiptId]);
  const saved:ReceiptItem[]=rows.rows.map((r:any)=>({productId:r.product_id,variantId:r.variant_id,purchaseOrderItemId:r.purchase_order_item_id??undefined,quantity:Number(r.quantity),unitCost:Number(r.unit_cost),taxRate:Number(r.tax_rate)}));
  return this.sameReceiptItems(items,saved);
 }
 private async audit(c:PoolClient,p:AccessClaims,action:string,type:string,id:string,metadata:unknown){
  await c.query('INSERT INTO audit_logs(tenant_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[p.tenantId,p.sub,action,type,id,JSON.stringify(metadata)]);
 }
 async listVendors(p:AccessClaims){
  return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
   await this.permission(c,p,'vendors.view.tenant');
   const r=await c.query(`SELECT v.id,v.name,v.legal_name,v.gstin,v.phone,v.email,v.contact_person,v.payment_terms_days,v.is_active,v.created_at,
    COALESCE(SUM(l.credit_amount-l.debit_amount),0)::numeric(14,2) AS outstanding
    FROM vendors v LEFT JOIN vendor_ledger_entries l ON l.tenant_id=v.tenant_id AND l.vendor_id=v.id
    WHERE v.tenant_id=$1 GROUP BY v.id ORDER BY v.name LIMIT 500`,[p.tenantId]);
   return {vendors:r.rows};
  });
 }
 async createVendor(p:AccessClaims,i:VendorInput){
  return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
   await this.permission(c,p,'vendors.manage.tenant');
   const id=randomUUID();
   try{
    await c.query(`INSERT INTO vendors(id,tenant_id,name,legal_name,gstin,phone,email,contact_person,payment_terms_days,opening_balance,opening_balance_type)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[id,p.tenantId,i.name,i.legalName??null,i.gstin??null,i.phone??null,i.email??null,i.contactPerson??null,i.paymentTermsDays,i.openingBalance,i.openingBalanceType]);
   }catch(e){if((e as {code?:string}).code==='23505')throw new ConflictException('Vendor GSTIN or unique details already exist');throw e;}
   if(i.openingBalance>0){
    const amount=money(scaled(i.openingBalance,2));
    await c.query(`INSERT INTO vendor_ledger_entries(tenant_id,vendor_id,entry_type,reference_type,reference_id,debit_amount,credit_amount,description,idempotency_key,recorded_by)
     VALUES($1,$2,$3,'vendor_opening',$2,$4,$5,'Opening vendor balance','opening:'||$2::text,$6)`,
     [p.tenantId,id,i.openingBalanceType==='advance'?'opening_advance':'opening_payable',i.openingBalanceType==='advance'?amount:'0.00',i.openingBalanceType==='payable'?amount:'0.00',p.sub]);
   }
   await this.audit(c,p,'vendors.created','vendor',id,{name:i.name});
   return {vendor:{id,name:i.name}};
  });
 }
 async vendorLedger(p:AccessClaims,vendorId:string){
  return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
   await this.permission(c,p,'vendors.view.tenant');
   const vendor=await c.query('SELECT id,name,gstin,phone FROM vendors WHERE tenant_id=$1 AND id=$2',[p.tenantId,vendorId]);
   if(!vendor.rowCount)throw new NotFoundException('Vendor not found');
   const entries=await c.query(`SELECT id,entry_type,reference_type,reference_id,debit_amount,credit_amount,description,created_at,
    SUM(credit_amount-debit_amount) OVER(ORDER BY created_at,id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)::numeric(14,2) AS running_balance
    FROM vendor_ledger_entries WHERE tenant_id=$1 AND vendor_id=$2 ORDER BY created_at,id LIMIT 1000`,[p.tenantId,vendorId]);
   const total=await c.query('SELECT COALESCE(SUM(credit_amount-debit_amount),0)::numeric(14,2) AS outstanding FROM vendor_ledger_entries WHERE tenant_id=$1 AND vendor_id=$2',[p.tenantId,vendorId]);
   return {vendor:vendor.rows[0],entries:entries.rows,outstanding:total.rows[0].outstanding};
  });
 }
 async listReceipts(p:AccessClaims,outletId:string){
  return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
   await this.permission(c,p,'purchases.view.outlet');await this.outletAccess(c,p,outletId);
   const r=await c.query(`SELECT pr.id,pr.receipt_number,pr.supplier_invoice_number,pr.supplier_invoice_date,pr.received_date,pr.status,pr.subtotal,pr.tax_total,pr.grand_total,pr.created_at,v.id AS vendor_id,v.name AS vendor_name,
    (SELECT count(*)::int FROM purchase_receipt_items i WHERE i.tenant_id=pr.tenant_id AND i.receipt_id=pr.id) AS item_count
    FROM purchase_receipts pr JOIN vendors v ON v.tenant_id=pr.tenant_id AND v.id=pr.vendor_id
    WHERE pr.tenant_id=$1 AND pr.outlet_id=$2 ORDER BY pr.received_date DESC,pr.receipt_number DESC LIMIT 200`,[p.tenantId,outletId]);
   return {receipts:r.rows};
  });
 }
 async receive(p:AccessClaims,outletId:string,i:ReceiptInput){
  return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
   await this.permission(c,p,'purchases.receive.outlet');await this.outletAccess(c,p,outletId);
   const outlet=await c.query("SELECT id FROM outlets WHERE tenant_id=$1 AND id=$2 AND status='active'",[p.tenantId,outletId]);
   if(!outlet.rowCount)throw new NotFoundException('Active outlet not found');
   const replay=await c.query('SELECT id,receipt_number,vendor_id,supplier_invoice_number,supplier_invoice_date,received_date,notes,grand_total FROM purchase_receipts WHERE tenant_id=$1 AND outlet_id=$2 AND idempotency_key=$3',[p.tenantId,outletId,i.idempotencyKey]);
   if(replay.rowCount){
    const old=replay.rows[0];if(old.vendor_id!==i.vendorId||old.supplier_invoice_number!==i.supplierInvoiceNumber||String(old.supplier_invoice_date).slice(0,10)!==i.supplierInvoiceDate||String(old.received_date).slice(0,10)!==i.receivedDate||(old.notes??'')!==(i.notes??'')||!(await this.receiptReplayMatches(c,p.tenantId,old.id,i.items)))throw new ConflictException('Idempotency key was already used for a different purchase receipt request');
    return {receipt:old,replayed:true};
   }
   const vendor=await c.query('SELECT id FROM vendors WHERE tenant_id=$1 AND id=$2 AND is_active=true FOR SHARE',[p.tenantId,i.vendorId]);
   if(!vendor.rowCount)throw new NotFoundException('Active vendor not found');
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[p.tenantId+':'+outletId+':purchase-receipt']);
   const lockedReplay=await c.query('SELECT id,receipt_number,vendor_id,supplier_invoice_number,supplier_invoice_date,received_date,notes,grand_total FROM purchase_receipts WHERE tenant_id=$1 AND outlet_id=$2 AND idempotency_key=$3',[p.tenantId,outletId,i.idempotencyKey]);
   if(lockedReplay.rowCount){const old=lockedReplay.rows[0];if(old.vendor_id!==i.vendorId||old.supplier_invoice_number!==i.supplierInvoiceNumber||String(old.supplier_invoice_date).slice(0,10)!==i.supplierInvoiceDate||String(old.received_date).slice(0,10)!==i.receivedDate||(old.notes??'')!==(i.notes??'')||!(await this.receiptReplayMatches(c,p.tenantId,old.id,i.items)))throw new ConflictException('Idempotency key was already used for a different purchase receipt request');return {receipt:old,replayed:true};}
   const seq=await c.query('SELECT COALESCE(MAX(receipt_number),0)+1 AS next_number FROM purchase_receipts WHERE tenant_id=$1 AND outlet_id=$2',[p.tenantId,outletId]);
   const prepared:{item:ReceiptItem;productName:string;sku:string|null;precision:number;amounts:ReturnType<typeof lineAmounts>}[]=[];
   let subtotal=0n,taxTotal=0n;
   for(const item of i.items){
    if(item.purchaseOrderItemId){
     const poLine=await c.query(`SELECT i.id,i.product_id,i.variant_id,i.quantity,po.status,po.vendor_id,po.outlet_id
      FROM purchase_order_items i JOIN purchase_orders po ON po.tenant_id=i.tenant_id AND po.id=i.purchase_order_id
      WHERE i.tenant_id=$1 AND i.id=$2 FOR UPDATE OF po,i`,[p.tenantId,item.purchaseOrderItemId]);
     if(!poLine.rowCount)throw new NotFoundException('Purchase order line not found');
     const line=poLine.rows[0];
     if(line.status!=='approved'||line.vendor_id!==i.vendorId||line.outlet_id!==outletId)throw new BadRequestException('GRN must reference an approved purchase order for the same vendor and outlet');
     if(line.product_id!==item.productId||line.variant_id!==(item.variantId??null))throw new BadRequestException('GRN product and variant must match the purchase order line');
     const received=await c.query(`SELECT COALESCE(SUM(ri.quantity),0)::numeric(14,4) AS quantity
      FROM purchase_receipt_items ri JOIN purchase_receipts r ON r.tenant_id=ri.tenant_id AND r.id=ri.receipt_id
      WHERE ri.tenant_id=$1 AND ri.purchase_order_item_id=$2 AND r.status='received'`,[p.tenantId,item.purchaseOrderItemId]);
     const requestedForLine=i.items.filter(receiptItem=>receiptItem.purchaseOrderItemId===item.purchaseOrderItemId).reduce((total,receiptItem)=>total+scaled(receiptItem.quantity,4),0n);
     if(scaled(received.rows[0].quantity,4)+requestedForLine>scaled(line.quantity,4))throw new ConflictException('GRN quantity exceeds the remaining approved purchase order quantity');
    }
    const product=await c.query(`SELECT p.id,p.name,p.sku,p.base_unit_id,p.is_inventory_tracked,p.is_active,u.precision_scale
      FROM products p LEFT JOIN units u ON u.tenant_id=p.tenant_id AND u.id=p.base_unit_id
      WHERE p.tenant_id=$1 AND p.id=$2 FOR SHARE OF p`,[p.tenantId,item.productId]);
    if(!product.rowCount||!product.rows[0].is_active)throw new NotFoundException('Active product not found: '+item.productId);
    const pr=product.rows[0];if(!pr.is_inventory_tracked)throw new BadRequestException('Purchase receipt items must have inventory tracking enabled: '+pr.name);
    if(!pr.base_unit_id)throw new BadRequestException('Assign a base unit to '+pr.name+' before receiving stock');
    let precision=Number(pr.precision_scale??4);
    if(item.variantId){
     const variant=await c.query(`SELECT v.id,v.pack_unit_id,u.precision_scale FROM product_variants v LEFT JOIN units u ON u.tenant_id=v.tenant_id AND u.id=v.pack_unit_id
      WHERE v.tenant_id=$1 AND v.product_id=$2 AND v.id=$3 AND v.is_active=true`,[p.tenantId,item.productId,item.variantId]);
     if(!variant.rowCount)throw new NotFoundException('Active product variant not found');
     if(variant.rows[0].pack_unit_id)precision=Number(variant.rows[0].precision_scale??precision);
    }
    const amounts=lineAmounts(item.quantity,item.unitCost,item.taxRate);subtotal+=amounts.taxablePaise;taxTotal+=amounts.taxPaise;
    prepared.push({item,productName:pr.name,sku:pr.sku,precision,amounts});
   }
   const duplicateInvoice=await c.query('SELECT id FROM purchase_receipts WHERE tenant_id=$1 AND vendor_id=$2 AND supplier_invoice_number=$3',[p.tenantId,i.vendorId,i.supplierInvoiceNumber]);
   if(duplicateInvoice.rowCount)throw new ConflictException('This supplier invoice has already been received');
   const receiptId=randomUUID(),receiptNumber=String(seq.rows[0].next_number),grandTotal=subtotal+taxTotal;
   try{await c.query(`INSERT INTO purchase_receipts(id,tenant_id,outlet_id,vendor_id,receipt_number,supplier_invoice_number,supplier_invoice_date,received_date,status,subtotal,tax_total,grand_total,notes,received_by,idempotency_key)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,'draft',$9,$10,$11,$12,$13,$14)`,
    [receiptId,p.tenantId,outletId,i.vendorId,receiptNumber,i.supplierInvoiceNumber,i.supplierInvoiceDate,i.receivedDate,money(subtotal),money(taxTotal),money(grandTotal),i.notes??null,p.sub,i.idempotencyKey]);}
   catch(error){if((error as {code?:string}).code==='23505')throw new ConflictException('Supplier invoice number or receipt key already exists');throw error;}
   for(let index=0;index<prepared.length;index++){
    const row=prepared[index];if(!row)throw new BadRequestException('Invalid purchase receipt line');const item=row.item;
    await c.query(`INSERT INTO purchase_receipt_items(tenant_id,receipt_id,line_number,purchase_order_item_id,product_id,variant_id,product_name,sku,quantity,unit_cost,tax_rate,taxable_amount,tax_amount,line_total)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
     [p.tenantId,receiptId,index+1,item.purchaseOrderItemId??null,item.productId,item.variantId??null,row.productName,row.sku,item.quantity,item.unitCost,item.taxRate,row.amounts.taxable,row.amounts.tax,row.amounts.total]);
    await c.query(`INSERT INTO inventory_stock_balances(tenant_id,outlet_id,product_id,variant_id,quantity_on_hand) VALUES($1,$2,$3,$4,0)
     ON CONFLICT (tenant_id,outlet_id,product_id,variant_id) DO NOTHING`,[p.tenantId,outletId,item.productId,item.variantId??null]);
    const balance=await c.query(`SELECT quantity_on_hand FROM inventory_stock_balances WHERE tenant_id=$1 AND outlet_id=$2 AND product_id=$3 AND variant_id IS NOT DISTINCT FROM $4::uuid FOR UPDATE`,[p.tenantId,outletId,item.productId,item.variantId??null]);
    let calculated:{quantityDelta:string;quantityAfter:string};
    try{calculated=calculateStockMovement(balance.rows[0].quantity_on_hand,item.quantity,'purchase_in',Math.min(row.precision,4));}
    catch(error){if(error instanceof RangeError)throw new BadRequestException(error.message);throw error;}
    await c.query(`INSERT INTO inventory_movements(tenant_id,outlet_id,product_id,variant_id,movement_type,quantity_delta,quantity_after,unit_cost,reason,reference,idempotency_key,recorded_by)
     VALUES($1,$2,$3,$4,'purchase_in',$5,$6,$7,'Supplier goods receipt',$8,$9,$10)`,
     [p.tenantId,outletId,item.productId,item.variantId??null,calculated.quantityDelta,calculated.quantityAfter,item.unitCost,receiptNumber,'grn:'+receiptId+':'+index,p.sub]);
    await c.query('UPDATE inventory_stock_balances SET quantity_on_hand=$5,updated_at=now() WHERE tenant_id=$1 AND outlet_id=$2 AND product_id=$3 AND variant_id IS NOT DISTINCT FROM $4::uuid',[p.tenantId,outletId,item.productId,item.variantId??null,calculated.quantityAfter]);
   }
   if(grandTotal>0n){await c.query(`INSERT INTO vendor_ledger_entries(tenant_id,vendor_id,outlet_id,entry_type,reference_type,reference_id,debit_amount,credit_amount,description,idempotency_key,recorded_by)
    VALUES($1,$2,$3,'purchase','purchase_receipt',$4,0,$5,$6,$7,$8)`,
    [p.tenantId,i.vendorId,outletId,receiptId,money(grandTotal),'Supplier invoice '+i.supplierInvoiceNumber,'grn:'+receiptId,p.sub]);}
   await c.query("UPDATE purchase_receipts SET status='received' WHERE tenant_id=$1 AND id=$2 AND status='draft'",[p.tenantId,receiptId]);
   await this.audit(c,p,'purchases.goods_received','purchase_receipt',receiptId,{outletId,vendorId:i.vendorId,receiptNumber,grandTotal:money(grandTotal),lineCount:prepared.length});
   return {receipt:{id:receiptId,receiptNumber,vendorId:i.vendorId,subtotal:money(subtotal),taxTotal:money(taxTotal),grandTotal:money(grandTotal),status:'received'},replayed:false};
  });
 }
 async listPurchaseOrders(p:AccessClaims,outletId:string){
  return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
   await this.permission(c,p,'purchases.view.outlet');await this.outletAccess(c,p,outletId);
   const r=await c.query(`SELECT po.id,po.po_number,po.order_date,po.expected_date,po.status,po.subtotal,po.tax_total,po.grand_total,po.created_at,v.id vendor_id,v.name vendor_name,
    (SELECT count(*)::int FROM purchase_order_items i WHERE i.tenant_id=po.tenant_id AND i.purchase_order_id=po.id) item_count
    FROM purchase_orders po JOIN vendors v ON v.tenant_id=po.tenant_id AND v.id=po.vendor_id
    WHERE po.tenant_id=$1 AND po.outlet_id=$2 ORDER BY po.order_date DESC,po.po_number DESC LIMIT 250`,[p.tenantId,outletId]);
   return {purchaseOrders:r.rows};
  });
 }
 async listReceivablePurchaseOrderLines(p:AccessClaims,outletId:string,vendorId:string){
  return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
   await this.permission(c,p,'purchases.view.outlet');await this.outletAccess(c,p,outletId);
   const r=await c.query(`SELECT po.id AS purchase_order_id,po.po_number,i.id AS purchase_order_item_id,
    i.product_id,i.variant_id,pv.name AS variant_name,i.product_name,i.sku,i.quantity AS ordered_quantity,i.unit_cost,i.tax_rate,
    COALESCE(SUM(ri.quantity) FILTER (WHERE grn.id IS NOT NULL),0)::numeric(14,4) AS received_quantity,
    (i.quantity-COALESCE(SUM(ri.quantity) FILTER (WHERE grn.id IS NOT NULL),0))::numeric(14,4) AS remaining_quantity
    FROM purchase_orders po JOIN purchase_order_items i ON i.tenant_id=po.tenant_id AND i.purchase_order_id=po.id
    LEFT JOIN product_variants pv ON pv.tenant_id=i.tenant_id AND pv.product_id=i.product_id AND pv.id=i.variant_id
    LEFT JOIN purchase_receipt_items ri ON ri.tenant_id=i.tenant_id AND ri.purchase_order_item_id=i.id
    LEFT JOIN purchase_receipts grn ON grn.tenant_id=ri.tenant_id AND grn.id=ri.receipt_id AND grn.status='received'
    WHERE po.tenant_id=$1 AND po.outlet_id=$2 AND po.vendor_id=$3 AND po.status='approved'
    GROUP BY po.id,i.id ORDER BY po.po_number,i.line_number`,[p.tenantId,outletId,vendorId]);
   return {items:r.rows.filter((x:any)=>Number(x.remaining_quantity)>0)};
  });
 }
 private async purchaseOrderReplayMatches(c:PoolClient,tenantId:string,orderId:string,items:any[]){
  const rows=await c.query('SELECT product_id,variant_id,quantity,unit_cost,tax_rate FROM purchase_order_items WHERE tenant_id=$1 AND purchase_order_id=$2 ORDER BY line_number',[tenantId,orderId]);
  const key=(x:any)=>[x.productId,x.variantId??'',scaled(x.quantity,4).toString(),scaled(x.unitCost,4).toString(),scaled(x.taxRate,3).toString()].join('|');
  const requested=items.map(key).sort();
  const saved=rows.rows.map((r:any)=>key({productId:r.product_id,variantId:r.variant_id,quantity:Number(r.quantity),unitCost:Number(r.unit_cost),taxRate:Number(r.tax_rate)})).sort();
  return requested.length===saved.length&&requested.every((value,index)=>value===saved[index]);
 }
 async createPurchaseOrder(p:AccessClaims,outletId:string,i:any){
  return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
   await this.permission(c,p,'purchases.order.create.outlet');await this.outletAccess(c,p,outletId);
   const outlet=await c.query("SELECT id FROM outlets WHERE tenant_id=$1 AND id=$2 AND status='active'",[p.tenantId,outletId]);if(!outlet.rowCount)throw new NotFoundException('Active outlet not found');
   const vendor=await c.query('SELECT id FROM vendors WHERE tenant_id=$1 AND id=$2 AND is_active=true',[p.tenantId,i.vendorId]);if(!vendor.rowCount)throw new NotFoundException('Active vendor not found');
   const replay=await c.query('SELECT id,po_number,status,grand_total,vendor_id,order_date,expected_date,notes FROM purchase_orders WHERE tenant_id=$1 AND outlet_id=$2 AND idempotency_key=$3',[p.tenantId,outletId,i.idempotencyKey]);
   if(replay.rowCount){const old=replay.rows[0];if(old.vendor_id!==i.vendorId||String(old.order_date).slice(0,10)!==i.orderDate||String(old.expected_date??'').slice(0,10)!==String(i.expectedDate??'')||(old.notes??'')!==(i.notes??'')||!(await this.purchaseOrderReplayMatches(c,p.tenantId,old.id,i.items)))throw new ConflictException('Idempotency key was already used for a different purchase order request');return {purchaseOrder:old,replayed:true};}
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[p.tenantId+':'+outletId+':purchase-order']);
   const lockedReplay=await c.query('SELECT id,po_number,status,grand_total,vendor_id,order_date,expected_date,notes FROM purchase_orders WHERE tenant_id=$1 AND outlet_id=$2 AND idempotency_key=$3',[p.tenantId,outletId,i.idempotencyKey]);
   if(lockedReplay.rowCount){const old=lockedReplay.rows[0];if(old.vendor_id!==i.vendorId||String(old.order_date).slice(0,10)!==i.orderDate||String(old.expected_date??'').slice(0,10)!==String(i.expectedDate??'')||(old.notes??'')!==(i.notes??'')||!(await this.purchaseOrderReplayMatches(c,p.tenantId,old.id,i.items)))throw new ConflictException('Idempotency key was already used for a different purchase order request');return {purchaseOrder:old,replayed:true};}
   const seq=await c.query('SELECT COALESCE(MAX(po_number),0)+1 next_number FROM purchase_orders WHERE tenant_id=$1 AND outlet_id=$2',[p.tenantId,outletId]);
   const prepared:any[]=[];let sub=0n,tax=0n;
   for(const line of i.items){
    const pr=await c.query(`SELECT p.id,p.name,p.sku,p.is_active,p.is_inventory_tracked FROM products p WHERE p.tenant_id=$1 AND p.id=$2`,[p.tenantId,line.productId]);
    if(!pr.rowCount||!pr.rows[0].is_active||!pr.rows[0].is_inventory_tracked)throw new BadRequestException('Purchase order line must reference an active inventory-tracked product');
    if(line.variantId){const vr=await c.query('SELECT id FROM product_variants WHERE tenant_id=$1 AND product_id=$2 AND id=$3 AND is_active=true',[p.tenantId,line.productId,line.variantId]);if(!vr.rowCount)throw new NotFoundException('Active product variant not found');}
    const a=lineAmounts(line.quantity,line.unitCost,line.taxRate);sub+=a.taxablePaise;tax+=a.taxPaise;prepared.push({line,product:pr.rows[0],a});
   }
   const id=randomUUID(),number=String(seq.rows[0].next_number),grand=sub+tax;
   await c.query(`INSERT INTO purchase_orders(id,tenant_id,outlet_id,vendor_id,po_number,order_date,expected_date,status,subtotal,tax_total,grand_total,notes,created_by,idempotency_key)
    VALUES($1,$2,$3,$4,$5,$6,$7,'draft',$8,$9,$10,$11,$12,$13)`,[id,p.tenantId,outletId,i.vendorId,number,i.orderDate,i.expectedDate??null,money(sub),money(tax),money(grand),i.notes??null,p.sub,i.idempotencyKey]);
   for(let n=0;n<prepared.length;n++){const x=prepared[n];await c.query(`INSERT INTO purchase_order_items(tenant_id,purchase_order_id,line_number,product_id,variant_id,product_name,sku,quantity,unit_cost,tax_rate,taxable_amount,tax_amount,line_total)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[p.tenantId,id,n+1,x.line.productId,x.line.variantId??null,x.product.name,x.product.sku,x.line.quantity,x.line.unitCost,x.line.taxRate,x.a.taxable,x.a.tax,x.a.total]);}
   await this.audit(c,p,'purchases.order_created','purchase_order',id,{outletId,vendorId:i.vendorId,poNumber:number,total:money(grand)});
   return {purchaseOrder:{id,poNumber:number,status:'draft',subtotal:money(sub),taxTotal:money(tax),grandTotal:money(grand)},replayed:false};
  });
 }
 async transitionPurchaseOrder(p:AccessClaims,outletId:string,poId:string,action:'submit'|'approve'|'reject'|'cancel',reason?:string){
  return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
   const permission=action==='approve'||action==='reject'?'purchases.order.approve.tenant':action==='submit'?'purchases.order.submit.outlet':'purchases.order.create.outlet';
   await this.permission(c,p,permission);await this.outletAccess(c,p,outletId);
   const q=await c.query('SELECT * FROM purchase_orders WHERE tenant_id=$1 AND outlet_id=$2 AND id=$3 FOR UPDATE',[p.tenantId,outletId,poId]);
   if(!q.rowCount)throw new NotFoundException('Purchase order not found');const po=q.rows[0];
   if(action==='submit'){
    if(po.status!=='draft'&&po.status!=='rejected')throw new ConflictException('Only draft or rejected purchase orders can be submitted');
    const n=await c.query('SELECT count(*)::int n FROM purchase_order_items WHERE tenant_id=$1 AND purchase_order_id=$2',[p.tenantId,poId]);if(!n.rows[0].n)throw new BadRequestException('Add at least one line before submitting');
    await c.query("UPDATE purchase_orders SET status='submitted',submitted_by=$3,submitted_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2",[p.tenantId,poId,p.sub]);
   }else if(action==='approve'){
    if(po.status!=='submitted')throw new ConflictException('Only submitted purchase orders can be approved');
    await c.query("UPDATE purchase_orders SET status='approved',approved_by=$3,approved_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2",[p.tenantId,poId,p.sub]);
   }else if(action==='reject'){
    if(po.status!=='submitted')throw new ConflictException('Only submitted purchase orders can be rejected');
    await c.query("UPDATE purchase_orders SET status='rejected',rejected_by=$3,rejected_at=now(),rejection_reason=$4,updated_at=now() WHERE tenant_id=$1 AND id=$2",[p.tenantId,poId,p.sub,reason??null]);
   }else{
    if(!['draft','submitted','rejected'].includes(po.status))throw new ConflictException('This purchase order cannot be cancelled');
    await c.query("UPDATE purchase_orders SET status='cancelled',updated_at=now() WHERE tenant_id=$1 AND id=$2",[p.tenantId,poId]);
   }
   await this.audit(c,p,'purchases.order_'+action,'purchase_order',poId,{outletId,from:po.status,to:action==='submit'?'submitted':action==='approve'?'approved':action==='reject'?'rejected':'cancelled'});
   return {purchaseOrder:{id:poId,status:action==='submit'?'submitted':action==='approve'?'approved':action==='reject'?'rejected':'cancelled'}};
  });
 }
 async recordPayment(p:AccessClaims,outletId:string,i:PaymentInput){
  return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
   await this.permission(c,p,'vendors.pay.outlet');await this.outletAccess(c,p,outletId);
   const vendor=await c.query('SELECT id FROM vendors WHERE tenant_id=$1 AND id=$2 AND is_active=true',[p.tenantId,i.vendorId]);
   if(!vendor.rowCount)throw new NotFoundException('Active vendor not found');
   const duplicate=await c.query('SELECT id,payment_number,amount,payment_date,method,reference,notes FROM vendor_payments WHERE tenant_id=$1 AND outlet_id=$2 AND vendor_id=$3 AND idempotency_key=$4',[p.tenantId,outletId,i.vendorId,i.idempotencyKey]);
   if(duplicate.rowCount){const old=duplicate.rows[0];if(scaled(Number(old.amount),2)!==scaled(i.amount,2)||String(old.payment_date).slice(0,10)!==i.paymentDate||old.method!==i.method||(old.reference??'')!==(i.reference??'')||(old.notes??'')!==(i.notes??''))throw new ConflictException('Idempotency key was used for a different payment request');return {payment:old,replayed:true};}
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[p.tenantId+':'+outletId+':vendor-payment']);
   const lockedDuplicate=await c.query('SELECT id,payment_number,amount,payment_date,method,reference,notes FROM vendor_payments WHERE tenant_id=$1 AND outlet_id=$2 AND vendor_id=$3 AND idempotency_key=$4',[p.tenantId,outletId,i.vendorId,i.idempotencyKey]);
   if(lockedDuplicate.rowCount){const old=lockedDuplicate.rows[0];if(scaled(Number(old.amount),2)!==scaled(i.amount,2)||String(old.payment_date).slice(0,10)!==i.paymentDate||old.method!==i.method||(old.reference??'')!==(i.reference??'')||(old.notes??'')!==(i.notes??''))throw new ConflictException('Idempotency key was used for a different payment request');return {payment:old,replayed:true};}
   const seq=await c.query('SELECT COALESCE(MAX(payment_number),0)+1 AS next_number FROM vendor_payments WHERE tenant_id=$1 AND outlet_id=$2',[p.tenantId,outletId]);
   const id=randomUUID(),amount=money(scaled(i.amount,2));
   await c.query(`INSERT INTO vendor_payments(id,tenant_id,outlet_id,vendor_id,payment_number,payment_date,method,amount,reference,notes,idempotency_key,recorded_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[id,p.tenantId,outletId,i.vendorId,seq.rows[0].next_number,i.paymentDate,i.method,amount,i.reference??null,i.notes??null,i.idempotencyKey,p.sub]);
   await c.query(`INSERT INTO vendor_ledger_entries(tenant_id,vendor_id,outlet_id,entry_type,reference_type,reference_id,debit_amount,credit_amount,description,idempotency_key,recorded_by)
    VALUES($1,$2,$3,'payment','vendor_payment',$4,$5,0,$6,$7,$8)`,[p.tenantId,i.vendorId,outletId,id,amount,'Supplier payment '+seq.rows[0].next_number,'payment:'+id,p.sub]);
   await this.audit(c,p,'vendors.payment_recorded','vendor_payment',id,{outletId,vendorId:i.vendorId,amount,method:i.method});
   return {payment:{id,paymentNumber:String(seq.rows[0].next_number),amount,method:i.method},replayed:false};
  });
 }
 async listReturns(p:AccessClaims,outletId:string){
  return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
   await this.permission(c,p,'purchases.view.outlet');await this.outletAccess(c,p,outletId);
   const r=await c.query(`SELECT vr.id,vr.return_number,vr.credit_note_number,vr.return_date,vr.subtotal,vr.tax_total,vr.grand_total,vr.created_at,v.name AS vendor_name,
    (SELECT count(*)::int FROM vendor_return_items i WHERE i.tenant_id=vr.tenant_id AND i.return_id=vr.id) AS item_count
    FROM vendor_returns vr JOIN vendors v ON v.tenant_id=vr.tenant_id AND v.id=vr.vendor_id
    WHERE vr.tenant_id=$1 AND vr.outlet_id=$2 ORDER BY vr.return_date DESC,vr.return_number DESC LIMIT 200`,[p.tenantId,outletId]);
   return {returns:r.rows};
  });
 }
 async listReturnableItems(p:AccessClaims,outletId:string,vendorId:string){
  return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
   await this.permission(c,p,'purchases.view.outlet');await this.outletAccess(c,p,outletId);
   const r=await c.query(`SELECT i.id AS purchase_receipt_item_id,i.receipt_id,r.receipt_number,r.supplier_invoice_number,r.received_date,
    i.product_id,i.variant_id,i.product_name,i.sku,i.quantity AS received_quantity,i.unit_cost,i.tax_rate,
    COALESCE(SUM(ri.quantity),0)::numeric(14,4) AS returned_quantity,
    (i.quantity-COALESCE(SUM(ri.quantity),0))::numeric(14,4) AS returnable_quantity
    FROM purchase_receipt_items i JOIN purchase_receipts r ON r.tenant_id=i.tenant_id AND r.id=i.receipt_id
    LEFT JOIN vendor_return_items ri ON ri.tenant_id=i.tenant_id AND ri.purchase_receipt_item_id=i.id
    WHERE i.tenant_id=$1 AND r.outlet_id=$2 AND r.vendor_id=$3 AND r.status='received'
    GROUP BY i.id,r.id ORDER BY r.received_date DESC,r.receipt_number DESC,i.line_number`,[p.tenantId,outletId,vendorId]);
   return {items:r.rows.filter((x:any)=>Number(x.returnable_quantity)>0)};
  });
 }
 private async supplierReturnReplayMatches(c:PoolClient,tenantId:string,returnId:string,items:ReturnItem[]){
  const rows=await c.query('SELECT purchase_receipt_item_id,quantity FROM vendor_return_items WHERE tenant_id=$1 AND return_id=$2 ORDER BY line_number',[tenantId,returnId]);
  const key=(x:ReturnItem)=>[x.purchaseReceiptItemId,scaled(x.quantity,4).toString()].join('|');
  const requested=items.map(key).sort(),saved=rows.rows.map((r:any)=>key({purchaseReceiptItemId:r.purchase_receipt_item_id,quantity:Number(r.quantity)})).sort();
  return requested.length===saved.length&&requested.every((value,index)=>value===saved[index]);
 }
 async returnGoods(p:AccessClaims,outletId:string,i:ReturnInput){
  return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
   await this.permission(c,p,'purchases.return.outlet');await this.outletAccess(c,p,outletId);
   const outlet=await c.query("SELECT id FROM outlets WHERE tenant_id=$1 AND id=$2 AND status='active'",[p.tenantId,outletId]);
   if(!outlet.rowCount)throw new NotFoundException('Active outlet not found');
   const replay=await c.query('SELECT id,return_number,vendor_id,credit_note_number,return_date,notes,grand_total FROM vendor_returns WHERE tenant_id=$1 AND outlet_id=$2 AND idempotency_key=$3',[p.tenantId,outletId,i.idempotencyKey]);
   if(replay.rowCount){const old=replay.rows[0];if(old.vendor_id!==i.vendorId||old.credit_note_number!==i.creditNoteNumber||String(old.return_date).slice(0,10)!==i.returnDate||(old.notes??'')!==(i.notes??'')||!(await this.supplierReturnReplayMatches(c,p.tenantId,old.id,i.items)))throw new ConflictException('Idempotency key was already used for a different supplier return request');return {return:old,replayed:true};}
   const vendor=await c.query('SELECT id FROM vendors WHERE tenant_id=$1 AND id=$2 AND is_active=true FOR SHARE',[p.tenantId,i.vendorId]);
   if(!vendor.rowCount)throw new NotFoundException('Active vendor not found');
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[p.tenantId+':'+outletId+':supplier-return']);
   const lockedReplay=await c.query('SELECT id,return_number,vendor_id,credit_note_number,return_date,notes,grand_total FROM vendor_returns WHERE tenant_id=$1 AND outlet_id=$2 AND idempotency_key=$3',[p.tenantId,outletId,i.idempotencyKey]);
   if(lockedReplay.rowCount){const old=lockedReplay.rows[0];if(old.vendor_id!==i.vendorId||old.credit_note_number!==i.creditNoteNumber||String(old.return_date).slice(0,10)!==i.returnDate||(old.notes??'')!==(i.notes??'')||!(await this.supplierReturnReplayMatches(c,p.tenantId,old.id,i.items)))throw new ConflictException('Idempotency key was already used for a different supplier return request');return {return:old,replayed:true};}
   const seq=await c.query('SELECT COALESCE(MAX(return_number),0)+1 AS next_number FROM vendor_returns WHERE tenant_id=$1 AND outlet_id=$2',[p.tenantId,outletId]);
   const prepared:{item:ReturnItem;source:any;amounts:ReturnType<typeof lineAmounts>}[]=[];
   let subtotal=0n,taxTotal=0n;
   for(const item of i.items){
    const source=await c.query(`SELECT i.id,i.receipt_id,i.product_id,i.variant_id,i.product_name,i.sku,i.quantity,i.unit_cost,i.tax_rate,
      r.vendor_id,r.outlet_id,r.status,COALESCE(vu.precision_scale,bu.precision_scale,4) AS precision
      FROM purchase_receipt_items i JOIN purchase_receipts r ON r.tenant_id=i.tenant_id AND r.id=i.receipt_id
      JOIN products p ON p.tenant_id=i.tenant_id AND p.id=i.product_id
      LEFT JOIN units bu ON bu.tenant_id=p.tenant_id AND bu.id=p.base_unit_id
      LEFT JOIN product_variants v ON v.tenant_id=i.tenant_id AND v.product_id=i.product_id AND v.id=i.variant_id
      LEFT JOIN units vu ON vu.tenant_id=v.tenant_id AND vu.id=v.pack_unit_id
      WHERE i.tenant_id=$1 AND i.id=$2 FOR UPDATE OF i`,[p.tenantId,item.purchaseReceiptItemId]);
    if(!source.rowCount)throw new NotFoundException('Original purchase receipt line not found');
    const row=source.rows[0];
    if(row.vendor_id!==i.vendorId||row.outlet_id!==outletId||row.status!=='received')throw new BadRequestException('Return line must belong to a received purchase from this vendor and outlet');
    const returned=await c.query('SELECT COALESCE(SUM(quantity),0)::numeric(14,4) AS quantity FROM vendor_return_items WHERE tenant_id=$1 AND purchase_receipt_item_id=$2',[p.tenantId,item.purchaseReceiptItemId]);
    const available=scaled(row.quantity,4)-scaled(returned.rows[0].quantity,4);
    if(scaled(item.quantity,4)>available)throw new ConflictException('Return quantity exceeds remaining received quantity for '+row.product_name);
    const amounts=lineAmounts(item.quantity,row.unit_cost,row.tax_rate);
    subtotal+=amounts.taxablePaise;taxTotal+=amounts.taxPaise;
    prepared.push({item,source:row,amounts});
   }
   const duplicate=await c.query('SELECT id FROM vendor_returns WHERE tenant_id=$1 AND vendor_id=$2 AND credit_note_number=$3',[p.tenantId,i.vendorId,i.creditNoteNumber]);
   if(duplicate.rowCount)throw new ConflictException('This supplier credit note has already been recorded');
   const id=randomUUID(),number=String(seq.rows[0].next_number),grandTotal=subtotal+taxTotal;
   await c.query(`INSERT INTO vendor_returns(id,tenant_id,outlet_id,vendor_id,return_number,credit_note_number,return_date,subtotal,tax_total,grand_total,notes,recorded_by,idempotency_key)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [id,p.tenantId,outletId,i.vendorId,number,i.creditNoteNumber,i.returnDate,money(subtotal),money(taxTotal),money(grandTotal),i.notes??null,p.sub,i.idempotencyKey]);
   for(let index=0;index<prepared.length;index++){
    const row=prepared[index];if(!row)throw new BadRequestException('Invalid supplier return line');
    const src=row.source,item=row.item;
    await c.query(`INSERT INTO vendor_return_items(tenant_id,return_id,line_number,purchase_receipt_item_id,product_id,variant_id,product_name,sku,quantity,unit_cost,tax_rate,taxable_amount,tax_amount,line_total)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
     [p.tenantId,id,index+1,item.purchaseReceiptItemId,src.product_id,src.variant_id,src.product_name,src.sku,item.quantity,src.unit_cost,src.tax_rate,row.amounts.taxable,row.amounts.tax,row.amounts.total]);
    const balance=await c.query(`SELECT quantity_on_hand FROM inventory_stock_balances WHERE tenant_id=$1 AND outlet_id=$2 AND product_id=$3 AND variant_id IS NOT DISTINCT FROM $4::uuid FOR UPDATE`,[p.tenantId,outletId,src.product_id,src.variant_id]);
    if(!balance.rowCount)throw new ConflictException('No stock balance exists for returned product '+src.product_name);
    let calc:{quantityDelta:string;quantityAfter:string};
    try{calc=calculateStockMovement(balance.rows[0].quantity_on_hand,item.quantity,'return_out',Math.min(Number(src.precision??4),4));}
    catch(error){if(error instanceof RangeError)throw new ConflictException(error.message);throw error;}
    await c.query(`INSERT INTO inventory_movements(tenant_id,outlet_id,product_id,variant_id,movement_type,quantity_delta,quantity_after,unit_cost,reason,reference,idempotency_key,recorded_by)
     VALUES($1,$2,$3,$4,'return_out',$5,$6,$7,'Supplier return',$8,$9,$10)`,
     [p.tenantId,outletId,src.product_id,src.variant_id,calc.quantityDelta,calc.quantityAfter,src.unit_cost,'SR-'+number,'supplier-return:'+id+':'+index,p.sub]);
    await c.query('UPDATE inventory_stock_balances SET quantity_on_hand=$5,updated_at=now() WHERE tenant_id=$1 AND outlet_id=$2 AND product_id=$3 AND variant_id IS NOT DISTINCT FROM $4::uuid',[p.tenantId,outletId,src.product_id,src.variant_id,calc.quantityAfter]);
   }
   if(grandTotal>0n)await c.query(`INSERT INTO vendor_ledger_entries(tenant_id,vendor_id,outlet_id,entry_type,reference_type,reference_id,debit_amount,credit_amount,description,idempotency_key,recorded_by)
    VALUES($1,$2,$3,'debit_note','vendor_return',$4,$5,0,$6,$7,$8)`,
    [p.tenantId,i.vendorId,outletId,id,money(grandTotal),'Supplier return credit note '+i.creditNoteNumber,'supplier-return:'+id,p.sub]);
   await c.query("UPDATE vendor_returns SET status='posted' WHERE tenant_id=$1 AND id=$2 AND status='draft'",[p.tenantId,id]);
   await this.audit(c,p,'purchases.supplier_returned','vendor_return',id,{outletId,vendorId:i.vendorId,returnNumber:number,grandTotal:money(grandTotal),lineCount:prepared.length});
   return {return:{id,returnNumber:number,vendorId:i.vendorId,subtotal:money(subtotal),taxTotal:money(taxTotal),grandTotal:money(grandTotal),status:'posted'},replayed:false};
  });
 }

}
