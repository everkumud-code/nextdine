import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../database/database.module';
import { withTenantTransaction } from '../../database/tenant-context';
import type { AccessClaims } from '../auth/auth.types';
import { calculateStockMovement, type InventoryMovementType } from './inventory.calculator';

type MovementInput={outletId:string;productId:string;variantId?:string|null;type:InventoryMovementType;quantity:number;unitCost?:number|null;reason:string;reference?:string;idempotencyKey:string};
@Injectable()
export class InventoryService {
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
  async stock(p:AccessClaims,outletId:string,search:string|null){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'inventory.view.outlet');await this.outletAccess(c,p,outletId);
      const balances=await c.query(`SELECT b.id,b.product_id,b.variant_id,p.name AS product_name,p.sku,v.name AS variant_name,
        u.code AS unit_code,b.quantity_on_hand,b.updated_at
        FROM inventory_stock_balances b JOIN products p ON p.tenant_id=b.tenant_id AND p.id=b.product_id
        LEFT JOIN product_variants v ON v.tenant_id=b.tenant_id AND v.id=b.variant_id
        LEFT JOIN units u ON u.tenant_id=p.tenant_id AND u.id=COALESCE(v.pack_unit_id,p.base_unit_id)
        WHERE b.tenant_id=$1 AND b.outlet_id=$2 AND ($3::text IS NULL OR p.name ILIKE $3 OR COALESCE(p.sku,'') ILIKE $3)
        ORDER BY p.name,v.name NULLS FIRST LIMIT 250`,[p.tenantId,outletId,search?'%'+search+'%':null]);
      const movements=await c.query(`SELECT m.id,m.product_id,m.variant_id,p.name AS product_name,v.name AS variant_name,
        m.movement_type,m.quantity_delta,m.quantity_after,m.unit_cost,m.reason,m.reference,m.created_at
        FROM inventory_movements m JOIN products p ON p.tenant_id=m.tenant_id AND p.id=m.product_id
        LEFT JOIN product_variants v ON v.tenant_id=m.tenant_id AND v.id=m.variant_id
        WHERE m.tenant_id=$1 AND m.outlet_id=$2 AND ($3::text IS NULL OR p.name ILIKE $3 OR COALESCE(p.sku,'') ILIKE $3)
        ORDER BY m.created_at DESC LIMIT 100`,[p.tenantId,outletId,search?'%'+search+'%':null]);
      return {balances:balances.rows,movements:movements.rows};
    });
  }
  async recordMovement(p:AccessClaims,input:MovementInput){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'inventory.adjust.outlet');await this.outletAccess(c,p,input.outletId);
      const outlet=await c.query("SELECT id FROM outlets WHERE tenant_id=$1 AND id=$2 AND status='active'",[p.tenantId,input.outletId]);
      if(!outlet.rowCount)throw new NotFoundException('Active outlet not found');
      const duplicate=await c.query('SELECT id,product_id,variant_id,movement_type,quantity_delta,quantity_after,reason,reference FROM inventory_movements WHERE tenant_id=$1 AND outlet_id=$2 AND idempotency_key=$3',[p.tenantId,input.outletId,input.idempotencyKey]);
      if(duplicate.rowCount){
        const old=duplicate.rows[0];
        const signed=calculateStockMovement('0',input.quantity,input.type,4).quantityDelta;
        if(old.product_id!==input.productId||old.variant_id!==(input.variantId??null)||old.movement_type!==input.type||old.quantity_delta!==signed||old.reason!==input.reason||old.reference!==(input.reference??null))throw new ConflictException('Idempotency key was already used for a different inventory movement');
        return {movement:old,replayed:true};
      }
      const product=await c.query(`SELECT p.id,p.base_unit_id,p.is_inventory_tracked,p.is_active,u.precision_scale
        FROM products p LEFT JOIN units u ON u.tenant_id=p.tenant_id AND u.id=p.base_unit_id
        WHERE p.tenant_id=$1 AND p.id=$2 FOR SHARE OF p`,[p.tenantId,input.productId]);
      if(!product.rowCount||!product.rows[0].is_active)throw new NotFoundException('Active product not found');
      if(!product.rows[0].is_inventory_tracked)throw new BadRequestException('Enable inventory tracking on this product before recording stock');
      if(!product.rows[0].base_unit_id)throw new BadRequestException('Assign a base unit to this product before recording stock');
      let unitPrecision=Number(product.rows[0].precision_scale??4);
      if(input.variantId){
        const variant=await c.query(`SELECT v.id,v.pack_unit_id,u.precision_scale FROM product_variants v
          LEFT JOIN units u ON u.tenant_id=v.tenant_id AND u.id=v.pack_unit_id
          WHERE v.tenant_id=$1 AND v.product_id=$2 AND v.id=$3 AND v.is_active=true`,[p.tenantId,input.productId,input.variantId]);
        if(!variant.rowCount)throw new NotFoundException('Active product variant not found');
        if(variant.rows[0].pack_unit_id)unitPrecision=Number(variant.rows[0].precision_scale??unitPrecision);
      }
      await c.query(`INSERT INTO inventory_stock_balances(tenant_id,outlet_id,product_id,variant_id,quantity_on_hand)
        VALUES($1,$2,$3,$4,0) ON CONFLICT (tenant_id,outlet_id,product_id,variant_id) DO NOTHING`,[p.tenantId,input.outletId,input.productId,input.variantId??null]);
      const balance=await c.query(`SELECT id,quantity_on_hand FROM inventory_stock_balances
        WHERE tenant_id=$1 AND outlet_id=$2 AND product_id=$3 AND variant_id IS NOT DISTINCT FROM $4::uuid FOR UPDATE`,[p.tenantId,input.outletId,input.productId,input.variantId??null]);
      if(input.type==='opening'){
        const prior=await c.query('SELECT id FROM inventory_movements WHERE tenant_id=$1 AND outlet_id=$2 AND product_id=$3 AND variant_id IS NOT DISTINCT FROM $4::uuid LIMIT 1',[p.tenantId,input.outletId,input.productId,input.variantId??null]);
        if(prior.rowCount)throw new ConflictException('Opening stock can only be recorded before other stock movements');
      }
      let calculated:{quantityDelta:string;quantityAfter:string};
      try{calculated=calculateStockMovement(balance.rows[0].quantity_on_hand,input.quantity,input.type,Math.min(unitPrecision,4));}
      catch(error){if(error instanceof RangeError)throw new BadRequestException(error.message);throw error;}
      const id=randomUUID();
      const movement=await c.query(`INSERT INTO inventory_movements(id,tenant_id,outlet_id,product_id,variant_id,movement_type,quantity_delta,quantity_after,unit_cost,reason,reference,idempotency_key,recorded_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
        RETURNING id,product_id,variant_id,movement_type,quantity_delta,quantity_after,unit_cost,reason,reference,created_at`,
        [id,p.tenantId,input.outletId,input.productId,input.variantId??null,input.type,calculated.quantityDelta,calculated.quantityAfter,input.unitCost??null,input.reason,input.reference??null,input.idempotencyKey,p.sub]);
      await c.query('UPDATE inventory_stock_balances SET quantity_on_hand=$5,updated_at=now() WHERE tenant_id=$1 AND outlet_id=$2 AND product_id=$3 AND variant_id IS NOT DISTINCT FROM $4::uuid',[p.tenantId,input.outletId,input.productId,input.variantId??null,calculated.quantityAfter]);
      await c.query("INSERT INTO audit_logs(tenant_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,'inventory.stock_movement_recorded','inventory_movement',$3,$4::jsonb)",[p.tenantId,p.sub,id,JSON.stringify({outletId:input.outletId,productId:input.productId,variantId:input.variantId??null,type:input.type,quantityDelta:calculated.quantityDelta,quantityAfter:calculated.quantityAfter,reason:input.reason})]);
      return {movement:movement.rows[0],replayed:false};
    });
  }
}
