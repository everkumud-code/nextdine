import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../database/database.module';
import { withTenantTransaction } from '../../database/tenant-context';
import type { AccessClaims } from '../auth/auth.types';
import { calculateGst } from '../billing/tax-calculator';
import { calculateDiscount } from './discount-calculator';
import { calculateStockMovement } from '../inventory/inventory.calculator';

type CreateOrderInput = {
  outletId:string; priceListId:string; orderType:'dine_in'|'takeaway'|'delivery';
  tableLabel?:string; customerName?:string; customerPhone?:string; notes?:string;
  lines:Array<{productId:string;variantId?:string|null;quantity:number;notes?:string}>; idempotencyKey:string;
  placeOfSupplyStateCode:string; placeOfSupplyBasis:'accountant_confirmed'|'merchant_confirmed';
};
const money=(value:number)=>value.toFixed(2);
@Injectable()
export class OrdersService {
  constructor(@Inject(PG_POOL) private readonly pool:Pool) {}
  private async permission(c:PoolClient,p:AccessClaims,code:string) {
    const r=await c.query('SELECT 1 FROM membership_roles mr JOIN role_permissions rp ON rp.tenant_id=mr.tenant_id AND rp.role_id=mr.role_id WHERE mr.membership_id=$1 AND mr.tenant_id=$2 AND rp.permission_code=$3 LIMIT 1',[p.membershipId,p.tenantId,code]);
    if(!r.rowCount) throw new ForbiddenException('Missing permission: '+code);
  }
  private async audit(c:PoolClient,p:AccessClaims,action:string,id:string,metadata:unknown={}) {
    await c.query('INSERT INTO audit_logs(tenant_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[p.tenantId,p.sub,action,'order',id,JSON.stringify(metadata)]);
  }
  /** Tenant-wide outlet permission is explicit; otherwise membership must be assigned to this outlet. */
  private async assertOutletAccess(c:PoolClient,p:AccessClaims,outletId:string) {
    const access=await c.query(
      `SELECT 1 WHERE EXISTS (
         SELECT 1 FROM user_outlet_assignments
         WHERE tenant_id=$1 AND membership_id=$2 AND outlet_id=$3
       ) OR EXISTS (
         SELECT 1 FROM membership_roles mr
         JOIN role_permissions rp ON rp.tenant_id=mr.tenant_id AND rp.role_id=mr.role_id
         WHERE mr.tenant_id=$1 AND mr.membership_id=$2 AND rp.permission_code='outlets.view.tenant'
       )`,
      [p.tenantId,p.membershipId,outletId],
    );
    if(!access.rowCount) throw new ForbiddenException('Membership is not assigned to this outlet');
  }
  async create(p:AccessClaims,input:CreateOrderInput) {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'orders.create.outlet');
      await this.assertOutletAccess(c,p,input.outletId);
      const outlet=await c.query("SELECT o.id,o.currency,o.gst_state_code AS outlet_state,org.gst_state_code AS organization_state FROM outlets o JOIN organizations org ON org.tenant_id=o.tenant_id AND org.id=o.organization_id WHERE o.tenant_id=$1 AND o.id=$2 AND o.status='active'",[p.tenantId,input.outletId]);
      if(!outlet.rowCount) throw new NotFoundException('Active outlet not found');
      const supplierState=outlet.rows[0].outlet_state??outlet.rows[0].organization_state;
      if(!supplierState) throw new ConflictException('Configure GST state code on the organization or outlet before POS checkout');
      if(!/^[0-9]{2}$/.test(input.placeOfSupplyStateCode)) throw new BadRequestException('A valid two-digit place-of-supply state code is required');
      const replay=await c.query('SELECT id,order_number,status,order_type,subtotal,tax_total,grand_total,currency FROM orders WHERE tenant_id=$1 AND outlet_id=$2 AND idempotency_key=$3',[p.tenantId,input.outletId,input.idempotencyKey]);
      if(replay.rowCount) return {order:replay.rows[0],replayed:true};
      const list=await c.query('SELECT pl.id,pl.currency FROM price_lists pl JOIN outlet_price_lists opl ON opl.tenant_id=pl.tenant_id AND opl.price_list_id=pl.id WHERE pl.tenant_id=$1 AND pl.id=$2 AND opl.outlet_id=$3 AND pl.is_active=true',[p.tenantId,input.priceListId,input.outletId]);
      if(!list.rowCount) throw new BadRequestException('Active price list is not assigned to this outlet');
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[input.outletId]);
      const numberResult=await c.query('SELECT COALESCE(MAX(order_number),0)+1 AS next_number FROM orders WHERE tenant_id=$1 AND outlet_id=$2',[p.tenantId,input.outletId]);
      const orderNumber=Number(numberResult.rows[0].next_number);
      const orderId=randomUUID();
      let subtotalPaise=0; let taxablePaise=0; let taxPaise=0; let grandPaise=0; let discountTotalPaise=0;
      const taxGroups=new Map<string,{component:string;rate:number;taxable:number;tax:number}>();
      const prepared:Array<{id:string;productId:string;variantId:string|null;name:string;sku:string|null;hsn:string|null;quantity:number;listPricePaise:number;pricePaise:number;linePaise:number;discountPaise:number;discountType:string|null;discountValue:number|null;taxablePaise:number;taxType:'gst'|'exempt'|'non_gst';gstRate:number;cessRate:number;cgstPaise:number;sgstPaise:number;igstPaise:number;cessPaise:number;totalTaxPaise:number;inventoryTracked:boolean;notes?:string}>=[];
      for(let i=0;i<input.lines.length;i++){
        const line=input.lines[i]; if(!line) throw new BadRequestException('Order line is missing');
        const result=await c.query(
          `SELECT p.id,p.name,p.sku,p.is_inventory_tracked,COALESCE(v.name,p.name) AS item_name,pp.amount::numeric AS unit_price,
                    d.discount_type,d.discount_value::numeric AS discount_value,
                    COALESCE(p.hsn_code,tp.hsn_sac_code) AS hsn_sac_code,
                    COALESCE(v.tax_profile_id,p.tax_profile_id) AS effective_tax_profile_id,
                    tp.tax_type,tp.gst_rate::numeric AS gst_rate,tp.cess_rate::numeric AS cess_rate,tp.is_tax_inclusive
             FROM products p
             LEFT JOIN product_variants v ON v.tenant_id=p.tenant_id AND v.product_id=p.id AND v.id=$4 AND v.is_active=true
             LEFT JOIN tax_profiles tp ON tp.tenant_id=p.tenant_id AND tp.id=COALESCE(v.tax_profile_id,p.tax_profile_id) AND tp.is_active=true
             JOIN product_prices pp ON pp.tenant_id=p.tenant_id AND pp.product_id=p.id AND pp.price_list_id=$3
              AND pp.variant_id IS NOT DISTINCT FROM $4 AND pp.valid_from<=now() AND (pp.valid_to IS NULL OR pp.valid_to>now())
             LEFT JOIN LATERAL (
               SELECT discount_type,discount_value FROM product_discounts d
               WHERE d.tenant_id=p.tenant_id AND d.price_list_id=$3 AND d.product_id=p.id
                 AND d.variant_id IS NOT DISTINCT FROM $4 AND d.is_active=true
                 AND d.valid_from<=now() AND (d.valid_to IS NULL OR d.valid_to>now())
               ORDER BY d.valid_from DESC LIMIT 1
             ) d ON true
            WHERE p.tenant_id=$1 AND p.id=$2 AND p.is_active=true ORDER BY pp.valid_from DESC LIMIT 1`,
          [p.tenantId,line.productId,input.priceListId,line.variantId??null]);
        if(!result.rowCount) throw new BadRequestException(`No active price or product found for line ${i+1}`);
        const row=result.rows[0];
        if(!row.effective_tax_profile_id||!row.tax_type) throw new BadRequestException(`Assign an active GST/exempt/non-GST tax profile to product line ${i+1}`);
        const taxType=row.tax_type as 'gst'|'exempt'|'non_gst';
        const discountValue=row.discount_value===null||row.discount_value===undefined?null:Number(row.discount_value);
        const discount=calculateDiscount({unitPrice:Number(row.unit_price),quantity:line.quantity,discountType:row.discount_type??null,discountValue});
        const listPricePaise=discount.listUnitPricePaise;
        const pricePaise=discount.unitPricePaise;
        const discountPaise=discount.discountAmountPaise;
        const calc=calculateGst({unitPrice:pricePaise/100,quantity:line.quantity,profile:{taxType,gstRate:Number(row.gst_rate??0),cessRate:Number(row.cess_rate??0),taxInclusive:Boolean(row.is_tax_inclusive)},supplierStateCode:supplierState,placeOfSupplyStateCode:input.placeOfSupplyStateCode});
        const linePaise=calc.grossBeforeTaxPaise;
        discountTotalPaise+=discountPaise;
        subtotalPaise+=linePaise; taxablePaise+=calc.taxableValuePaise; taxPaise+=calc.totalTaxPaise; grandPaise+=calc.totalPaise;
        const components=[['cgst',calc.rates.gst/2,calc.cgstPaise],['sgst',calc.rates.gst/2,calc.sgstPaise],['igst',calc.rates.gst,calc.igstPaise],['cess',calc.rates.cess,calc.cessPaise]] as const;
        for(const [component,rate,amount] of components){if(amount<=0)continue;const key=component+':'+rate;const group=taxGroups.get(key)??{component,rate,taxable:0,tax:0};group.taxable+=calc.taxableValuePaise;group.tax+=amount;taxGroups.set(key,group);}
        prepared.push({id:randomUUID(),productId:row.id,variantId:line.variantId??null,name:row.item_name,sku:row.sku,hsn:row.hsn_sac_code,quantity:line.quantity,listPricePaise,pricePaise,linePaise,discountPaise,discountType:row.discount_type??null,discountValue, taxablePaise:calc.taxableValuePaise,taxType,gstRate:calc.rates.gst,cessRate:calc.rates.cess,cgstPaise:calc.cgstPaise,sgstPaise:calc.sgstPaise,igstPaise:calc.igstPaise,cessPaise:calc.cessPaise,totalTaxPaise:calc.totalTaxPaise,inventoryTracked:Boolean(row.is_inventory_tracked),notes:line.notes});
      }
      const subtotal=money(subtotalPaise/100); const discountTotal=money(discountTotalPaise/100); const taxable=money(taxablePaise/100); const taxTotal=money(taxPaise/100); const grandTotal=money(grandPaise/100);
      await c.query(
        `INSERT INTO orders(id,tenant_id,outlet_id,price_list_id,order_number,idempotency_key,order_type,table_label,customer_name,customer_phone,currency,subtotal,taxable_value,tax_total,discount_total,grand_total,place_of_supply_state_code,place_of_supply_basis,notes,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [orderId,p.tenantId,input.outletId,input.priceListId,orderNumber,input.idempotencyKey,input.orderType,input.tableLabel??null,input.customerName??null,input.customerPhone??null,list.rows[0].currency,subtotal,taxable,taxTotal,discountTotal,grandTotal,input.placeOfSupplyStateCode,input.placeOfSupplyBasis,input.notes??null,p.sub]);
      // Deduct tracked stock in the same transaction as the POS order.
      // A missing balance is treated as zero, so an unstocked item cannot oversell.
      for(const item of prepared){
        if(!item.inventoryTracked) continue;
        await c.query(`INSERT INTO inventory_stock_balances(tenant_id,outlet_id,product_id,variant_id,quantity_on_hand)
          VALUES($1,$2,$3,$4,0) ON CONFLICT (tenant_id,outlet_id,product_id,variant_id) DO NOTHING`,
          [p.tenantId,input.outletId,item.productId,item.variantId]);
        const balance=await c.query(`SELECT quantity_on_hand FROM inventory_stock_balances
          WHERE tenant_id=$1 AND outlet_id=$2 AND product_id=$3 AND variant_id IS NOT DISTINCT FROM $4::uuid FOR UPDATE`,
          [p.tenantId,input.outletId,item.productId,item.variantId]);
        let movement:{quantityDelta:string;quantityAfter:string};
        try{movement=calculateStockMovement(balance.rows[0].quantity_on_hand,item.quantity,'sale',4);}
        catch(error){if(error instanceof RangeError)throw new ConflictException(`Insufficient stock for ${item.name}: ${error.message}`);throw error;}
        const movementId=randomUUID();
        await c.query(`INSERT INTO inventory_movements(id,tenant_id,outlet_id,product_id,variant_id,movement_type,quantity_delta,quantity_after,reason,reference,idempotency_key,recorded_by)
          VALUES($1,$2,$3,$4,$5,'sale',$6,$7,'POS sale',$8,$9,$10)`,
          [movementId,p.tenantId,input.outletId,item.productId,item.variantId,movement.quantityDelta,movement.quantityAfter,String(orderNumber),`pos:${orderId}:${item.id}`,p.sub]);
        await c.query(`UPDATE inventory_stock_balances SET quantity_on_hand=$5,updated_at=now()
          WHERE tenant_id=$1 AND outlet_id=$2 AND product_id=$3 AND variant_id IS NOT DISTINCT FROM $4::uuid`,
          [p.tenantId,input.outletId,item.productId,item.variantId,movement.quantityAfter]);
      }
      for(let i=0;i<prepared.length;i++){
        const item=prepared[i]; if(!item) continue;
        await c.query('INSERT INTO order_items(id,tenant_id,order_id,line_number,product_id,variant_id,product_name,sku,quantity,unit_price,line_total,list_unit_price,discount_type,discount_value,discount_amount,notes,hsn_sac_code,taxable_value,tax_type,gst_rate,cess_rate,cgst_amount,sgst_amount,igst_amount,cess_amount,total_tax) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)',[item.id,p.tenantId,orderId,i+1,item.productId,item.variantId,item.name,item.sku,item.quantity.toFixed(4),money(item.pricePaise/100),money(item.linePaise/100),money(item.listPricePaise/100),item.discountType,item.discountValue,money(item.discountPaise/100),item.notes??null,item.hsn,money(item.taxablePaise/100),item.taxType,item.gstRate,item.cessRate,money(item.cgstPaise/100),money(item.sgstPaise/100),money(item.igstPaise/100),money(item.cessPaise/100),money(item.totalTaxPaise/100)]);
      }
      for(const group of taxGroups.values()) await c.query('INSERT INTO order_tax_lines(tenant_id,order_id,component,rate,taxable_value,tax_amount) VALUES($1,$2,$3,$4,$5,$6)',[p.tenantId,orderId,group.component,group.rate,money(group.taxable/100),money(group.tax/100)]);
      const ticketNumber=orderNumber;
      const ticket=await c.query("INSERT INTO kitchen_tickets(tenant_id,outlet_id,order_id,ticket_number,status) VALUES($1,$2,$3,$4,'queued') RETURNING id,ticket_number,status,created_at",[p.tenantId,input.outletId,orderId,ticketNumber]);
      for(const item of prepared) await c.query("INSERT INTO kitchen_ticket_items(tenant_id,ticket_id,order_item_id,product_name,quantity,notes) VALUES($1,$2,$3,$4,$5,$6)",[p.tenantId,ticket.rows[0].id,item.id,item.name,item.quantity.toFixed(4),item.notes??null]);
      await this.audit(c,p,'pos.order.created',orderId,{orderNumber,lineCount:prepared.length,kitchenTicketId:ticket.rows[0].id});
      return {order:{id:orderId,orderNumber,status:'placed',orderType:input.orderType,subtotal,discountTotal,taxableValue:taxable,taxTotal,grandTotal,placeOfSupplyStateCode:input.placeOfSupplyStateCode,currency:list.rows[0].currency},replayed:false,items:prepared.map(x=>({name:x.name,quantity:x.quantity,listUnitPrice:money(x.listPricePaise/100),unitPrice:money(x.pricePaise/100),discountAmount:money(x.discountPaise/100),lineTotal:money(x.linePaise/100),taxType:x.taxType,totalTax:money(x.totalTaxPaise/100)})),kitchenTicket:ticket.rows[0]};
    });
  }

  async kitchenQueue(p:AccessClaims,outletId:string) {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'kitchen.view.outlet');
      await this.assertOutletAccess(c,p,outletId);
      const outlet=await c.query('SELECT id FROM outlets WHERE tenant_id=$1 AND id=$2',[p.tenantId,outletId]);
      if(!outlet.rowCount) throw new NotFoundException('Outlet not found');
      const rows=await c.query(`
        SELECT kt.id,kt.ticket_number,kt.status,kt.station,kt.created_at,
               o.id AS order_id,o.order_number,o.order_type,o.table_label,o.notes AS order_notes,
               COALESCE(json_agg(json_build_object(
                 'id',kti.id,'orderItemId',kti.order_item_id,'name',kti.product_name,
                 'quantity',kti.quantity,'notes',kti.notes,'status',kti.status
               ) ORDER BY kti.created_at) FILTER (WHERE kti.id IS NOT NULL),'[]'::json) AS items
        FROM kitchen_tickets kt
        JOIN orders o ON o.tenant_id=kt.tenant_id AND o.id=kt.order_id
        LEFT JOIN kitchen_ticket_items kti ON kti.tenant_id=kt.tenant_id AND kti.ticket_id=kt.id
        WHERE kt.tenant_id=$1 AND kt.outlet_id=$2 AND kt.status IN ('queued','preparing','ready')
        GROUP BY kt.id,o.id ORDER BY kt.created_at ASC LIMIT 100
      `,[p.tenantId,outletId]);
      return {tickets:rows.rows};
    });
  }
  async updateKitchenStatus(p:AccessClaims,ticketId:string,status:'preparing'|'ready'|'served'|'cancelled') {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'kitchen.update.outlet');
      const found=await c.query('SELECT id,order_id,outlet_id,status FROM kitchen_tickets WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[p.tenantId,ticketId]);
      if(!found.rowCount) throw new NotFoundException('Kitchen ticket not found');
      await this.assertOutletAccess(c,p,found.rows[0].outlet_id);
      const current=found.rows[0].status as string;
      const allowed:Record<string,string[]>={queued:['preparing','cancelled'],preparing:['ready','cancelled'],ready:['served','cancelled'],served:[],cancelled:[]};
      if(!allowed[current]?.includes(status)) throw new ConflictException(`Invalid kitchen ticket transition: ${current} → ${status}`);
      const updated=await c.query('UPDATE kitchen_tickets SET status=$3,updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,ticket_number,status,updated_at',[p.tenantId,ticketId,status]);
      await c.query('UPDATE kitchen_ticket_items SET status=$3 WHERE tenant_id=$1 AND ticket_id=$2',[p.tenantId,ticketId,status]);
      const orderStatus=status==='preparing'?'preparing':status==='ready'?'ready':status==='served'?'served':status==='cancelled'?'cancelled':null;
      if(orderStatus) await c.query('UPDATE orders SET status=$3,updated_at=now() WHERE tenant_id=$1 AND id=$2',[p.tenantId,found.rows[0].order_id,orderStatus]);
      const stockReversals=status==='cancelled'?await this.restoreTrackedStockForCancelledOrder(c,p,found.rows[0].order_id,found.rows[0].outlet_id,ticketId):0;
      await this.audit(c,p,'kitchen.ticket.status_changed',ticketId,{from:current,to:status,orderId:found.rows[0].order_id,stockReversals});
      return {ticket:updated.rows[0]};
    });
  }
  async detail(p:AccessClaims,orderId:string) {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'orders.view.assigned_outlets');
      const order=await c.query(`SELECT o.id,o.outlet_id,ol.name AS outlet_name,org.display_name AS merchant_name,org.gstin AS merchant_gstin,COALESCE(ol.gst_state_code,org.gst_state_code) AS merchant_state_code,o.order_number,o.order_type,o.status,o.table_label,o.customer_name,o.customer_phone,o.subtotal,o.tax_total,o.discount_total,o.grand_total,o.currency,o.notes,o.created_at FROM orders o JOIN outlets ol ON ol.tenant_id=o.tenant_id AND ol.id=o.outlet_id JOIN organizations org ON org.tenant_id=ol.tenant_id AND org.id=ol.organization_id WHERE o.tenant_id=$1 AND o.id=$2`,[p.tenantId,orderId]);
      if(!order.rowCount) throw new NotFoundException('Order not found');
      await this.assertOutletAccess(c,p,order.rows[0].outlet_id);
      const [items,payments,taxLines]=await Promise.all([
        c.query('SELECT id,product_name,sku,quantity,unit_price,line_total,list_unit_price,discount_type,discount_value,discount_amount,hsn_sac_code,taxable_value,tax_type,gst_rate,cess_rate,cgst_amount,sgst_amount,igst_amount,cess_amount,total_tax,notes FROM order_items WHERE tenant_id=$1 AND order_id=$2 ORDER BY line_number',[p.tenantId,orderId]),
        c.query('SELECT id,method,status,amount,currency,reference,recorded_at FROM payments WHERE tenant_id=$1 AND order_id=$2 ORDER BY recorded_at',[p.tenantId,orderId]),
        c.query('SELECT component,rate,taxable_value,tax_amount FROM order_tax_lines WHERE tenant_id=$1 AND order_id=$2 ORDER BY component,rate',[p.tenantId,orderId])
      ]);
      return {order:order.rows[0],items:items.rows,payments:payments.rows,taxLines:taxLines.rows};
    });
  }

  async list(p:AccessClaims,outletId:string) {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'orders.view.assigned_outlets');
      const outlet=await c.query('SELECT id FROM outlets WHERE tenant_id=$1 AND id=$2',[p.tenantId,outletId]);
      if(!outlet.rowCount) throw new NotFoundException('Outlet not found');
      await this.assertOutletAccess(c,p,outletId);
      const rows=await c.query('SELECT o.id,o.order_number,o.order_type,o.status,o.customer_name,o.subtotal,o.tax_total,o.grand_total,o.currency,o.created_at,kt.id AS kitchen_ticket_id,kt.ticket_number,kt.status AS kitchen_status FROM orders o LEFT JOIN kitchen_tickets kt ON kt.tenant_id=o.tenant_id AND kt.order_id=o.id WHERE o.tenant_id=$1 AND o.outlet_id=$2 ORDER BY o.created_at DESC LIMIT 100',[p.tenantId,outletId]);
      return {orders:rows.rows};
    });
  }
  private async restoreTrackedStockForCancelledOrder(c:PoolClient,p:AccessClaims,orderId:string,outletId:string,reference:string){
    const sales=await c.query(`SELECT id,product_id,variant_id,quantity_delta FROM inventory_movements
      WHERE tenant_id=$1 AND outlet_id=$2 AND movement_type='sale' AND idempotency_key LIKE $3
      ORDER BY created_at FOR UPDATE`,[p.tenantId,outletId,`pos:${orderId}:%`]);
    for(const sale of sales.rows){
      const quantity=String(sale.quantity_delta).replace(/^-/,'');
      await c.query(`INSERT INTO inventory_stock_balances(tenant_id,outlet_id,product_id,variant_id,quantity_on_hand)
        VALUES($1,$2,$3,$4,0) ON CONFLICT (tenant_id,outlet_id,product_id,variant_id) DO NOTHING`,
        [p.tenantId,outletId,sale.product_id,sale.variant_id]);
      const balance=await c.query(`SELECT quantity_on_hand FROM inventory_stock_balances
        WHERE tenant_id=$1 AND outlet_id=$2 AND product_id=$3 AND variant_id IS NOT DISTINCT FROM $4::uuid FOR UPDATE`,
        [p.tenantId,outletId,sale.product_id,sale.variant_id]);
      const reversal=calculateStockMovement(balance.rows[0].quantity_on_hand,quantity,'return_in',4);
      await c.query(`INSERT INTO inventory_movements(tenant_id,outlet_id,product_id,variant_id,movement_type,quantity_delta,quantity_after,reason,reference,idempotency_key,recorded_by)
        VALUES($1,$2,$3,$4,'return_in',$5,$6,'POS order cancelled',$7,$8,$9)`,
        [p.tenantId,outletId,sale.product_id,sale.variant_id,reversal.quantityDelta,reversal.quantityAfter,reference,`cancel:${orderId}:${sale.id}`,p.sub]);
      await c.query(`UPDATE inventory_stock_balances SET quantity_on_hand=$5,updated_at=now()
        WHERE tenant_id=$1 AND outlet_id=$2 AND product_id=$3 AND variant_id IS NOT DISTINCT FROM $4::uuid`,
        [p.tenantId,outletId,sale.product_id,sale.variant_id,reversal.quantityAfter]);
    }
    return sales.rowCount??0;
  }
  async updateStatus(p:AccessClaims,orderId:string,status:'preparing'|'ready'|'served'|'completed'|'cancelled') {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'orders.update.assigned_outlets');
      const found=await c.query('SELECT id,outlet_id,status FROM orders WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[p.tenantId,orderId]);
      if(!found.rowCount) throw new NotFoundException('Order not found');
      await this.assertOutletAccess(c,p,found.rows[0].outlet_id);
      const current=found.rows[0].status as string;
      const transitions:Record<string,string[]>={placed:['preparing','cancelled'],preparing:['ready','cancelled'],ready:['served','cancelled'],served:['completed'],completed:[],cancelled:[]};
      if(!transitions[current]?.includes(status)) throw new ConflictException(`Invalid order status transition: ${current} → ${status}`);
      const updated=await c.query('UPDATE orders SET status=$3,updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING id,status,updated_at',[p.tenantId,orderId,status]);
      const kitchenStatus=status==='preparing'?'preparing':status==='ready'?'ready':status==='served'?'served':status==='cancelled'?'cancelled':null;
      if(kitchenStatus) await c.query('UPDATE kitchen_tickets SET status=$3,updated_at=now() WHERE tenant_id=$1 AND order_id=$2',[p.tenantId,orderId,kitchenStatus]);
      const stockReversals=status==='cancelled'?await this.restoreTrackedStockForCancelledOrder(c,p,orderId,found.rows[0].outlet_id,orderId):0;
      await this.audit(c,p,'pos.order.status_changed',orderId,{from:current,to:status,stockReversals});
      return {order:updated.rows[0]};
    });
  }
  async recordPayment(p:AccessClaims,orderId:string,input:{outletId:string;method:'cash'|'upi'|'card'|'bank_transfer'|'other';amount:number;reference?:string;idempotencyKey:string}) {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'payments.record.outlet');
      await this.assertOutletAccess(c,p,input.outletId);
      const existing=await c.query('SELECT * FROM payments WHERE tenant_id=$1 AND outlet_id=$2 AND idempotency_key=$3',[p.tenantId,input.outletId,input.idempotencyKey]);
      if(existing.rowCount) {
        if(existing.rows[0].order_id!==orderId) throw new ConflictException('Idempotency key was already used for another order');
        return {payment:existing.rows[0],replayed:true};
      }
      const order=await c.query('SELECT id,outlet_id,grand_total,currency,status FROM orders WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[p.tenantId,orderId]);
      if(!order.rowCount||order.rows[0].outlet_id!==input.outletId) throw new NotFoundException('Order not found for this outlet');
      if(['cancelled','completed'].includes(order.rows[0].status)) throw new ConflictException('Cannot record payment for a closed order');
      const paid=await c.query("SELECT COALESCE(SUM(amount),0)::numeric AS amount FROM payments WHERE tenant_id=$1 AND order_id=$2 AND status='recorded'",[p.tenantId,orderId]);
      const remaining=Number(order.rows[0].grand_total)-Number(paid.rows[0].amount);
      if(input.amount>remaining+0.00001) throw new BadRequestException('Payment exceeds the outstanding order balance');
      // Link cash tenders to the active register so the day-close expected balance is reconcilable.
      // Cash taken outside an opened register remains recorded but is intentionally not counted in a drawer.
      let cashRegisterSessionId:string|null=null;
      if(input.method==='cash') {
        const activeSession=await c.query("SELECT id FROM cash_register_sessions WHERE tenant_id=$1 AND outlet_id=$2 AND status='open' FOR UPDATE",[p.tenantId,input.outletId]);
        if(activeSession.rowCount) cashRegisterSessionId=activeSession.rows[0].id;
      }
      const result=await c.query("INSERT INTO payments(tenant_id,outlet_id,order_id,method,amount,currency,reference,idempotency_key,recorded_by,status,cash_register_session_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'recorded',$10) RETURNING id,method,status,amount,currency,reference,recorded_at,cash_register_session_id",[p.tenantId,input.outletId,orderId,input.method,input.amount.toFixed(2),order.rows[0].currency,input.reference??null,input.idempotencyKey,p.sub,cashRegisterSessionId]);
      await this.audit(c,p,'pos.payment.recorded',result.rows[0].id,{orderId,method:input.method,amount:input.amount});
      return {payment:result.rows[0],replayed:false};
    });
  }
}
