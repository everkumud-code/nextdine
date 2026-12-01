import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../database/database.module';
import { withTenantTransaction } from '../../database/tenant-context';
import type { AccessClaims } from '../auth/auth.types';

type CategoryInput = { name: string; parentId?: string | null };
type UnitInput = { code: string; name: string; precisionScale: number };
type ProductInput = { name: string; categoryId?: string | null; baseUnitId?: string | null; sku?: string | null; description?: string | null; foodType: 'veg'|'non_veg'|'egg'|'other'; hsnCode?: string | null; taxProfileId?: string | null; isInventoryTracked: boolean };
type VariantInput = { name: string; sku?: string | null; portionQuantity?: number; packQuantity?: number; packUnitId?: string | null };
type BarcodeInput = { barcode: string; variantId?: string | null; symbology: string; isPrimary: boolean };
type PriceListInput = { name: string; channel: string; currency: string };
type PriceInput = { productId: string; variantId?: string | null; amount: number; validFrom?: string; validTo?: string | null };
type TaxProfileInput = { name:string; taxType:'gst'|'exempt'|'non_gst'; gstRate:number; cessRate:number; hsnSacCode?:string|null; isTaxInclusive:boolean };
type DiscountInput = { productId: string; variantId?: string | null; discountType: 'percentage'|'fixed'; discountValue: number; validFrom?: string; validTo?: string | null };

@Injectable()
export class CatalogService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}
  private async permission(c: PoolClient, p: AccessClaims, code: string) {
    const r = await c.query('SELECT 1 FROM membership_roles mr JOIN role_permissions rp ON rp.tenant_id=mr.tenant_id AND rp.role_id=mr.role_id WHERE mr.membership_id=$1 AND mr.tenant_id=$2 AND rp.permission_code=$3 LIMIT 1',[p.membershipId,p.tenantId,code]);
    if (!r.rowCount) throw new ForbiddenException('Missing permission: ' + code);
  }
  private async audit(c: PoolClient,p:AccessClaims,action:string,type:string,id:string,metadata:unknown={}) {
    await c.query('INSERT INTO audit_logs(tenant_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[p.tenantId,p.sub,action,type,id,JSON.stringify(metadata)]);
  }
  private async exists(c:PoolClient,table:'products'|'price_lists'|'categories'|'units',id:string,tenantId:string) {
    const r=await c.query('SELECT id FROM '+table+' WHERE id=$1 AND tenant_id=$2',[id,tenantId]);
    if(!r.rowCount) throw new NotFoundException(({products:'Product',price_lists:'Price list',categories:'Category',units:'Unit'} as const)[table]+' not found');
  }
  private async activePriceList(c:PoolClient,priceListId:string,tenantId:string){
    const r=await c.query('SELECT id FROM price_lists WHERE id=$1 AND tenant_id=$2 AND is_active=true',[priceListId,tenantId]);
    if(!r.rowCount)throw new NotFoundException('Active price list not found');
  }
  private async activeProduct(c:PoolClient,productId:string,tenantId:string){
    const r=await c.query('SELECT id FROM products WHERE id=$1 AND tenant_id=$2 AND is_active=true',[productId,tenantId]);
    if(!r.rowCount)throw new NotFoundException('Active product not found');
  }
  private async assertNoDiscountOverlap(c:PoolClient,tenantId:string,priceListId:string,productId:string,variantId:string|null,validFrom:string,validTo:string|null,excludeId?:string){
    const overlap=await c.query("SELECT id FROM product_discounts WHERE tenant_id=$1 AND price_list_id=$2 AND product_id=$3 AND variant_id IS NOT DISTINCT FROM $4::uuid AND is_active=true AND ($7::uuid IS NULL OR id<>$7) AND valid_from<COALESCE($6::timestamptz,'infinity'::timestamptz) AND COALESCE(valid_to,'infinity'::timestamptz)>$5::timestamptz LIMIT 1",[tenantId,priceListId,productId,variantId,validFrom,validTo,excludeId??null]);
    if(overlap.rowCount)throw new ConflictException('Discount validity period overlaps an active discount for this product/variant');
  }
  private async lockPriceScope(c:PoolClient,tenantId:string,priceListId:string,productId:string,variantId:string|null){
    const key=[tenantId,priceListId,productId,variantId??'base'].join(':');
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
  }
  private async assertNoPriceOverlap(c:PoolClient,tenantId:string,priceListId:string,productId:string,variantId:string|null,validFrom:string,validTo:string|null,excludeId?:string){
    const overlap=await c.query(`SELECT id FROM product_prices WHERE tenant_id=$1 AND price_list_id=$2 AND product_id=$3 AND variant_id IS NOT DISTINCT FROM $4::uuid AND ($7::uuid IS NULL OR id<>$7) AND valid_from<COALESCE($6::timestamptz,'infinity'::timestamptz) AND COALESCE(valid_to,'infinity'::timestamptz)>$5::timestamptz LIMIT 1`,[tenantId,priceListId,productId,variantId,validFrom,validTo,excludeId??null]);
    if(overlap.rowCount)throw new ConflictException('Price validity period overlaps an existing price for this product/variant');
  }
  private async unique<T>(work:()=>Promise<T>):Promise<T> {
    try{return await work();}catch(e){if((e as {code?:string}).code==='23505')throw new ConflictException('A record with this code or identifier already exists');throw e;}
  }
  async listCategories(p:AccessClaims){return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{await this.permission(c,p,'catalog.products.view.tenant');const r=await c.query('SELECT id,parent_id,name,sort_order,is_active,created_at FROM categories WHERE tenant_id=$1 ORDER BY sort_order,name',[p.tenantId]);return {categories:r.rows};});}
  async createCategory(p:AccessClaims,i:CategoryInput){return this.unique(()=>withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{await this.permission(c,p,'catalog.categories.manage.tenant');if(i.parentId)await this.exists(c,'categories',i.parentId,p.tenantId);const id=randomUUID();const r=await c.query('INSERT INTO categories(id,tenant_id,parent_id,name) VALUES($1,$2,$3,$4) RETURNING id,parent_id,name,sort_order,is_active',[id,p.tenantId,i.parentId??null,i.name]);await this.audit(c,p,'catalog.category.created','category',id,{name:i.name});return {category:r.rows[0]};}));}
  async listUnits(p:AccessClaims){return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{await this.permission(c,p,'catalog.products.view.tenant');const r=await c.query('SELECT id,code,name,precision_scale FROM units WHERE tenant_id=$1 ORDER BY name',[p.tenantId]);return {units:r.rows};});}
  async createUnit(p:AccessClaims,i:UnitInput){return this.unique(()=>withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{await this.permission(c,p,'catalog.units.manage.tenant');const id=randomUUID();const r=await c.query('INSERT INTO units(id,tenant_id,code,name,precision_scale) VALUES($1,$2,$3,$4,$5) RETURNING id,code,name,precision_scale',[id,p.tenantId,i.code,i.name,i.precisionScale]);await this.audit(c,p,'catalog.unit.created','unit',id,{code:i.code});return {unit:r.rows[0]};}));}
  async listProducts(p:AccessClaims,search:string|null){return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{await this.permission(c,p,'catalog.products.view.tenant');const r=await c.query("SELECT p.id,p.sku,p.name,p.description,p.food_type,p.hsn_code,p.tax_profile_id,p.is_inventory_tracked,p.is_active,p.category_id,c.name AS category_name,p.base_unit_id,u.name AS base_unit_name,p.created_at,p.updated_at FROM products p LEFT JOIN categories c ON c.tenant_id=p.tenant_id AND c.id=p.category_id LEFT JOIN units u ON u.tenant_id=p.tenant_id AND u.id=p.base_unit_id WHERE p.tenant_id=$1 AND ($2::text IS NULL OR p.name ILIKE $2 OR COALESCE(p.sku,'') ILIKE $2) ORDER BY p.name LIMIT 200",[p.tenantId,search?'%'+search+'%':null]);return {products:r.rows};});}
  async createProduct(p:AccessClaims,i:ProductInput){return this.unique(()=>withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{await this.permission(c,p,'catalog.products.create.tenant');if(i.categoryId)await this.exists(c,'categories',i.categoryId,p.tenantId);if(i.baseUnitId)await this.exists(c,'units',i.baseUnitId,p.tenantId);if(i.taxProfileId){const tax=await c.query('SELECT id FROM tax_profiles WHERE id=$1 AND tenant_id=$2 AND is_active=true',[i.taxProfileId,p.tenantId]);if(!tax.rowCount)throw new NotFoundException('Active tax profile not found');}const id=randomUUID();const r=await c.query('INSERT INTO products(id,tenant_id,category_id,base_unit_id,sku,name,description,food_type,hsn_code,tax_profile_id,is_inventory_tracked) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,sku,name,description,food_type,hsn_code,tax_profile_id,is_inventory_tracked,is_active,category_id,base_unit_id,created_at,updated_at',[id,p.tenantId,i.categoryId??null,i.baseUnitId??null,i.sku??null,i.name,i.description??null,i.foodType,i.hsnCode??null,i.taxProfileId??null,i.isInventoryTracked]);await this.audit(c,p,'catalog.product.created','product',id,{name:i.name,sku:i.sku??null});return {product:r.rows[0]};}));}
  async createVariant(p:AccessClaims,productId:string,i:VariantInput){return this.unique(()=>withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{await this.permission(c,p,'catalog.variants.manage.tenant');await this.activeProduct(c,productId,p.tenantId);if(i.packUnitId)await this.exists(c,'units',i.packUnitId,p.tenantId);const id=randomUUID();const r=await c.query('INSERT INTO product_variants(id,tenant_id,product_id,sku,name,portion_quantity,pack_quantity,pack_unit_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,product_id,sku,name,portion_quantity,pack_quantity,pack_unit_id,is_active',[id,p.tenantId,productId,i.sku??null,i.name,i.portionQuantity??null,i.packQuantity??null,i.packUnitId??null]);await this.audit(c,p,'catalog.variant.created','product_variant',id,{productId,name:i.name});return {variant:r.rows[0]};}));}
  async createBarcode(p:AccessClaims,productId:string,i:BarcodeInput){return this.unique(()=>withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{await this.permission(c,p,'catalog.barcodes.manage.tenant');await this.activeProduct(c,productId,p.tenantId);if(i.variantId){const v=await c.query('SELECT id FROM product_variants WHERE id=$1 AND product_id=$2 AND tenant_id=$3 AND is_active=true',[i.variantId,productId,p.tenantId]);if(!v.rowCount)throw new NotFoundException('Active variant not found for this product');}if(i.isPrimary)await c.query('UPDATE product_barcodes SET is_primary=false WHERE tenant_id=$1 AND product_id=$2',[p.tenantId,productId]);const id=randomUUID();const r=await c.query('INSERT INTO product_barcodes(id,tenant_id,product_id,variant_id,barcode,symbology,is_primary) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,product_id,variant_id,barcode,symbology,is_primary',[id,p.tenantId,productId,i.variantId??null,i.barcode,i.symbology,i.isPrimary]);await this.audit(c,p,'catalog.barcode.created','product_barcode',id,{barcode:i.barcode});return {barcode:r.rows[0]};}));}
  async updateBarcode(p:AccessClaims,productId:string,barcodeId:string,input:Partial<Pick<BarcodeInput,'barcode'|'variantId'|'symbology'|'isPrimary'>>){
    return this.unique(()=>withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.barcodes.manage.tenant');
      const current=await c.query('SELECT id,variant_id FROM product_barcodes WHERE id=$1 AND tenant_id=$2 AND product_id=$3 AND is_active=true FOR UPDATE',[barcodeId,p.tenantId,productId]);
      if(!current.rowCount)throw new NotFoundException('Active barcode not found');
      const variantId=Object.prototype.hasOwnProperty.call(input,'variantId')?input.variantId??null:current.rows[0].variant_id;
      if(variantId){const v=await c.query('SELECT id FROM product_variants WHERE id=$1 AND product_id=$2 AND tenant_id=$3 AND is_active=true',[variantId,productId,p.tenantId]);if(!v.rowCount)throw new NotFoundException('Active variant not found for this product');}
      const isPrimary=input.isPrimary===true;
      if(isPrimary)await c.query('UPDATE product_barcodes SET is_primary=false WHERE tenant_id=$1 AND product_id=$2 AND is_active=true',[p.tenantId,productId]);
      const r=await c.query('UPDATE product_barcodes SET barcode=COALESCE($4,barcode),variant_id=$5,symbology=COALESCE($6,symbology),is_primary=CASE WHEN $7 THEN true ELSE CASE WHEN $8 THEN false ELSE is_primary END END WHERE id=$1 AND tenant_id=$2 AND product_id=$3 AND is_active=true RETURNING id,product_id,variant_id,barcode,symbology,is_primary,is_active',[barcodeId,p.tenantId,productId,input.barcode??null,variantId,input.symbology??null,Object.prototype.hasOwnProperty.call(input,'isPrimary'),isPrimary]);
      await this.audit(c,p,'catalog.barcode.updated','product_barcode',barcodeId,{productId,fields:Object.keys(input)});
      return {barcode:r.rows[0]};
    }));
  }
  async deactivateBarcode(p:AccessClaims,productId:string,barcodeId:string){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.barcodes.manage.tenant');
      const r=await c.query('UPDATE product_barcodes SET is_active=false,is_primary=false WHERE id=$1 AND tenant_id=$2 AND product_id=$3 AND is_active=true RETURNING id,product_id,barcode,is_active',[barcodeId,p.tenantId,productId]);
      if(!r.rowCount)throw new NotFoundException('Active barcode not found');
      await this.audit(c,p,'catalog.barcode.deactivated','product_barcode',barcodeId,{productId});
      return {barcode:r.rows[0]};
    });
  }
  async lookupBarcode(p:AccessClaims,barcode:string){return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{await this.permission(c,p,'catalog.products.view.tenant');const r=await c.query('SELECT b.barcode,b.symbology,b.is_primary,p.id AS product_id,p.sku,p.name AS product_name,p.food_type,v.id AS variant_id,v.sku AS variant_sku,v.name AS variant_name,v.pack_quantity,v.pack_unit_id FROM product_barcodes b JOIN products p ON p.tenant_id=b.tenant_id AND p.id=b.product_id LEFT JOIN product_variants v ON v.tenant_id=b.tenant_id AND v.id=b.variant_id WHERE b.tenant_id=$1 AND b.barcode=$2 AND b.is_active=true AND p.is_active=true AND (v.id IS NULL OR v.is_active=true)',[p.tenantId,barcode]);if(!r.rowCount)throw new NotFoundException('Barcode not found');return {item:r.rows[0]};});}
  async createPriceList(p:AccessClaims,i:PriceListInput){return this.unique(()=>withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{await this.permission(c,p,'catalog.pricing.manage.tenant');const id=randomUUID();const r=await c.query('INSERT INTO price_lists(id,tenant_id,name,channel,currency) VALUES($1,$2,$3,$4,$5) RETURNING id,name,channel,currency,is_active',[id,p.tenantId,i.name,i.channel,i.currency]);await this.audit(c,p,'catalog.price_list.created','price_list',id,{name:i.name,channel:i.channel});return {priceList:r.rows[0]};}));}
  async assignPriceList(p:AccessClaims,priceListId:string,outletId:string,i:{isDefault:boolean}){
    return this.unique(()=>withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.pricing.manage.tenant');
      await this.exists(c,'price_lists',priceListId,p.tenantId);
      const outlet=await c.query('SELECT id FROM outlets WHERE id=$1 AND tenant_id=$2',[outletId,p.tenantId]);
      if(!outlet.rowCount)throw new NotFoundException('Outlet not found');
      if(i.isDefault)await c.query('UPDATE outlet_price_lists SET is_default=false WHERE tenant_id=$1 AND outlet_id=$2',[p.tenantId,outletId]);
      const id=randomUUID();
      const r=await c.query('INSERT INTO outlet_price_lists(id,tenant_id,outlet_id,price_list_id,is_default) VALUES($1,$2,$3,$4,$5) RETURNING id,outlet_id,price_list_id,is_default',[id,p.tenantId,outletId,priceListId,i.isDefault]);
      await this.audit(c,p,'catalog.price_list.assigned','outlet_price_list',id,{outletId,priceListId,isDefault:i.isDefault});
      return {assignment:r.rows[0]};
    }));
  }
  async createDiscount(p:AccessClaims,priceListId:string,i:DiscountInput){
    return this.unique(()=>withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.pricing.manage.tenant');
      await this.activePriceList(c,priceListId,p.tenantId);
      await this.activeProduct(c,i.productId,p.tenantId);
      const variantId=i.variantId??null;
      if(variantId){const v=await c.query('SELECT id FROM product_variants WHERE id=$1 AND product_id=$2 AND tenant_id=$3 AND is_active=true',[variantId,i.productId,p.tenantId]);if(!v.rowCount)throw new NotFoundException('Active variant not found for this product');}
      const validFrom=i.validFrom??new Date().toISOString();
      await this.lockPriceScope(c,p.tenantId,priceListId,i.productId,variantId);
      await this.assertNoDiscountOverlap(c,p.tenantId,priceListId,i.productId,variantId,validFrom,i.validTo??null);
      const id=randomUUID();
      const r=await c.query('INSERT INTO product_discounts(id,tenant_id,price_list_id,product_id,variant_id,discount_type,discount_value,valid_from,valid_to) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,price_list_id,product_id,variant_id,discount_type,discount_value,valid_from,valid_to,is_active',[id,p.tenantId,priceListId,i.productId,variantId,i.discountType,i.discountValue,validFrom,i.validTo??null]);
      await this.audit(c,p,'catalog.discount.created','product_discount',id,{productId:i.productId,discountType:i.discountType,discountValue:i.discountValue,validFrom,validTo:i.validTo??null});
      return {discount:r.rows[0]};
    }));
  }
  async updateDiscount(p:AccessClaims,priceListId:string,discountId:string,input:Partial<Pick<DiscountInput,'discountType'|'discountValue'|'validFrom'|'validTo'>>){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.pricing.manage.tenant');
      const current=await c.query('SELECT id,product_id,variant_id,valid_from,valid_to FROM product_discounts WHERE id=$1 AND tenant_id=$2 AND price_list_id=$3 AND is_active=true FOR UPDATE',[discountId,p.tenantId,priceListId]);
      if(!current.rowCount)throw new NotFoundException('Active discount not found');
      const row=current.rows[0];
      const validFrom=input.validFrom??new Date(row.valid_from).toISOString();
      const validTo=Object.prototype.hasOwnProperty.call(input,'validTo')?input.validTo??null:(row.valid_to?new Date(row.valid_to).toISOString():null);
      await this.lockPriceScope(c,p.tenantId,priceListId,row.product_id,row.variant_id??null);
      await this.assertNoDiscountOverlap(c,p.tenantId,priceListId,row.product_id,row.variant_id??null,validFrom,validTo,discountId);
      const hasType=Object.prototype.hasOwnProperty.call(input,'discountType');
      const hasValue=Object.prototype.hasOwnProperty.call(input,'discountValue');
      const result=await c.query('UPDATE product_discounts SET discount_type=CASE WHEN $4 THEN $5 ELSE discount_type END,discount_value=CASE WHEN $6 THEN $7 ELSE discount_value END,valid_from=$8::timestamptz,valid_to=$9::timestamptz WHERE id=$1 AND tenant_id=$2 AND price_list_id=$3 AND is_active=true RETURNING id,price_list_id,product_id,variant_id,discount_type,discount_value,valid_from,valid_to,is_active',[discountId,p.tenantId,priceListId,hasType,input.discountType??null,hasValue,input.discountValue??null,validFrom,validTo]);
      await this.audit(c,p,'catalog.discount.updated','product_discount',discountId,{fields:Object.keys(input)});
      return {discount:result.rows[0]};
    });
  }
  async setPrice(p:AccessClaims,priceListId:string,i:PriceInput){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.pricing.manage.tenant');
      await this.activePriceList(c,priceListId,p.tenantId);
      await this.activeProduct(c,i.productId,p.tenantId);
      const variantId=i.variantId??null;
      if(variantId){
        const v=await c.query('SELECT id FROM product_variants WHERE id=$1 AND product_id=$2 AND tenant_id=$3 AND is_active=true',[variantId,i.productId,p.tenantId]);
        if(!v.rowCount)throw new NotFoundException('Active variant not found for this product');
      }
      const validFrom=i.validFrom??new Date().toISOString();
      await this.lockPriceScope(c,p.tenantId,priceListId,i.productId,variantId);
      await this.assertNoPriceOverlap(c,p.tenantId,priceListId,i.productId,variantId,validFrom,i.validTo??null);
      const id=randomUUID();
      const r=await c.query('INSERT INTO product_prices(id,tenant_id,price_list_id,product_id,variant_id,amount,valid_from,valid_to) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,price_list_id,product_id,variant_id,amount,valid_from,valid_to',[id,p.tenantId,priceListId,i.productId,variantId,i.amount,validFrom,i.validTo??null]);
      await this.audit(c,p,'catalog.price.created','product_price',id,{productId:i.productId,amount:i.amount,validFrom,validTo:i.validTo??null});
      return {price:r.rows[0]};
    });
  }

  async getProduct(p:AccessClaims,productId:string){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.products.view.tenant');
      const r=await c.query(`SELECT p.id,p.sku,p.name,p.description,p.food_type,p.hsn_code,p.is_inventory_tracked,p.is_active,p.category_id,c.name AS category_name,p.base_unit_id,u.name AS base_unit_name,p.created_at,p.updated_at FROM products p LEFT JOIN categories c ON c.tenant_id=p.tenant_id AND c.id=p.category_id LEFT JOIN units u ON u.tenant_id=p.tenant_id AND u.id=p.base_unit_id WHERE p.tenant_id=$1 AND p.id=$2`,[p.tenantId,productId]);
      if(!r.rowCount)throw new NotFoundException('Product not found');
      return {product:r.rows[0]};
    });
  }
  async updateProduct(p:AccessClaims,productId:string,input:Partial<ProductInput>){
    const columns:Record<string,string>={name:'name',categoryId:'category_id',baseUnitId:'base_unit_id',sku:'sku',description:'description',foodType:'food_type',hsnCode:'hsn_code',taxProfileId:'tax_profile_id',isInventoryTracked:'is_inventory_tracked'};
    return this.unique(()=>withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.products.update.tenant');
      await this.exists(c,'products',productId,p.tenantId);
      if(input.categoryId)await this.exists(c,'categories',input.categoryId,p.tenantId);
      if(input.baseUnitId)await this.exists(c,'units',input.baseUnitId,p.tenantId);
      if(input.taxProfileId){const tax=await c.query('SELECT id FROM tax_profiles WHERE id=$1 AND tenant_id=$2 AND is_active=true',[input.taxProfileId,p.tenantId]);if(!tax.rowCount)throw new NotFoundException('Active tax profile not found');}
      const entries=Object.entries(input).filter(([key])=>columns[key]);
      if(!entries.length)throw new ConflictException('No product fields supplied');
      const values:unknown[]=[productId,p.tenantId];
      const set=entries.map(([key,value])=>{values.push(value);return columns[key]+'=$'+values.length;});
      const r=await c.query(`UPDATE products SET ${set.join(',')},updated_at=now() WHERE id=$1 AND tenant_id=$2 RETURNING id,sku,name,description,food_type,hsn_code,tax_profile_id,is_inventory_tracked,is_active,category_id,base_unit_id,created_at,updated_at`,values);
      await this.audit(c,p,'catalog.product.updated','product',productId,{fields:entries.map(([key])=>key)});
      return {product:r.rows[0]};
    }));
  }
  async archiveProduct(p:AccessClaims,productId:string){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.products.update.tenant');
      const r=await c.query('UPDATE products SET is_active=false,updated_at=now() WHERE id=$1 AND tenant_id=$2 AND is_active=true RETURNING id,name,is_active,updated_at',[productId,p.tenantId]);
      if(!r.rowCount)throw new NotFoundException('Active product not found');
      await this.audit(c,p,'catalog.product.archived','product',productId);
      return {product:r.rows[0]};
    });
  }
  async listVariants(p:AccessClaims,productId:string){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.products.view.tenant');
      await this.exists(c,'products',productId,p.tenantId);
      const r=await c.query('SELECT id,product_id,sku,name,portion_quantity,pack_quantity,pack_unit_id,is_active FROM product_variants WHERE tenant_id=$1 AND product_id=$2 ORDER BY name',[p.tenantId,productId]);
      return {variants:r.rows};
    });
  }
  async listBarcodes(p:AccessClaims,productId:string){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.products.view.tenant');
      await this.exists(c,'products',productId,p.tenantId);
      const r=await c.query('SELECT id,product_id,variant_id,barcode,symbology,is_primary,is_active,created_at FROM product_barcodes WHERE tenant_id=$1 AND product_id=$2 ORDER BY is_active DESC,is_primary DESC,barcode',[p.tenantId,productId]);
      return {barcodes:r.rows};
    });
  }
  async listPriceLists(p:AccessClaims){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.products.view.tenant');
      const r=await c.query('SELECT id,name,channel,currency,is_active FROM price_lists WHERE tenant_id=$1 ORDER BY name',[p.tenantId]);
      return {priceLists:r.rows};
    });
  }
  async listOutletPriceLists(p:AccessClaims,outletId:string){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.products.view.tenant');
      const outlet=await c.query("SELECT id FROM outlets WHERE tenant_id=$1 AND id=$2 AND status='active'",[p.tenantId,outletId]);
      if(!outlet.rowCount)throw new NotFoundException('Active outlet not found');
      const r=await c.query("SELECT pl.id,pl.name,pl.channel,pl.currency,pl.is_active,opl.is_default FROM outlet_price_lists opl JOIN price_lists pl ON pl.tenant_id=opl.tenant_id AND pl.id=opl.price_list_id WHERE opl.tenant_id=$1 AND opl.outlet_id=$2 AND pl.is_active=true ORDER BY opl.is_default DESC,pl.name",[p.tenantId,outletId]);
      return {priceLists:r.rows};
    });
  }

  async listPrices(p:AccessClaims,priceListId:string,productId:string|null){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.products.view.tenant');
      await this.exists(c,'price_lists',priceListId,p.tenantId);
      const r=await c.query(`SELECT pp.id,pp.price_list_id,pp.product_id,p.name AS product_name,pp.variant_id,pv.name AS variant_name,pp.amount,pp.valid_from,pp.valid_to FROM product_prices pp JOIN products p ON p.tenant_id=pp.tenant_id AND p.id=pp.product_id LEFT JOIN product_variants pv ON pv.tenant_id=pp.tenant_id AND pv.id=pp.variant_id WHERE pp.tenant_id=$1 AND pp.price_list_id=$2 AND ($3::uuid IS NULL OR pp.product_id=$3) ORDER BY p.name,pp.valid_from DESC`,[p.tenantId,priceListId,productId]);
      return {prices:r.rows};
    });
  }
  async listDiscounts(p:AccessClaims,priceListId:string){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.products.view.tenant');
      await this.exists(c,'price_lists',priceListId,p.tenantId);
      const r=await c.query(`SELECT d.id,d.price_list_id,d.product_id,p.name AS product_name,d.variant_id,v.name AS variant_name,d.discount_type,d.discount_value,d.valid_from,d.valid_to,d.is_active FROM product_discounts d JOIN products p ON p.tenant_id=d.tenant_id AND p.id=d.product_id LEFT JOIN product_variants v ON v.tenant_id=d.tenant_id AND v.id=d.variant_id WHERE d.tenant_id=$1 AND d.price_list_id=$2 ORDER BY d.valid_from DESC`,[p.tenantId,priceListId]);
      return {discounts:r.rows};
    });
  }


  async listTaxProfiles(p:AccessClaims){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.products.view.tenant');
      const r=await c.query('SELECT id,name,tax_type,gst_rate,cess_rate,hsn_sac_code,is_tax_inclusive,is_active,created_at,updated_at FROM tax_profiles WHERE tenant_id=$1 ORDER BY name',[p.tenantId]);
      return {taxProfiles:r.rows};
    });
  }
  async createTaxProfile(p:AccessClaims,i:TaxProfileInput){
    return this.unique(()=>withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.tax.manage.tenant');
      const id=randomUUID();
      const r=await c.query('INSERT INTO tax_profiles(id,tenant_id,name,tax_type,gst_rate,cess_rate,hsn_sac_code,is_tax_inclusive) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,name,tax_type,gst_rate,cess_rate,hsn_sac_code,is_tax_inclusive,is_active',[id,p.tenantId,i.name,i.taxType,i.gstRate,i.cessRate,i.hsnSacCode??null,i.isTaxInclusive]);
      await this.audit(c,p,'catalog.tax_profile.created','tax_profile',id,{name:i.name,taxType:i.taxType,gstRate:i.gstRate,cessRate:i.cessRate});
      return {taxProfile:r.rows[0]};
    }));
  }
  async updateTaxProfile(p:AccessClaims,id:string,i:Partial<TaxProfileInput>){
    const columns:Record<string,string>={name:'name',taxType:'tax_type',gstRate:'gst_rate',cessRate:'cess_rate',hsnSacCode:'hsn_sac_code',isTaxInclusive:'is_tax_inclusive'};
    return this.unique(()=>withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.tax.manage.tenant');
      const current=await c.query('SELECT tax_type,gst_rate,cess_rate FROM tax_profiles WHERE id=$1 AND tenant_id=$2',[id,p.tenantId]);
      if(!current.rowCount)throw new NotFoundException('Tax profile not found');
      const merged={taxType:i.taxType??current.rows[0].tax_type,gstRate:i.gstRate??Number(current.rows[0].gst_rate),cessRate:i.cessRate??Number(current.rows[0].cess_rate)};
      if(merged.taxType!=='gst'&&(merged.gstRate!==0||merged.cessRate!==0))throw new ConflictException('Exempt/non-GST profiles must have zero GST and cess');
      const entries=Object.entries(i).filter(([key])=>columns[key]);
      if(!entries.length)throw new ConflictException('No tax profile fields supplied');
      const values:unknown[]=[id,p.tenantId];
      const set=entries.map(([key,value])=>{values.push(value);return columns[key]+'=$'+values.length;});
      const r=await c.query(`UPDATE tax_profiles SET ${set.join(',')},updated_at=now() WHERE id=$1 AND tenant_id=$2 RETURNING id,name,tax_type,gst_rate,cess_rate,hsn_sac_code,is_tax_inclusive,is_active,updated_at`,values);
      if(!r.rowCount)throw new NotFoundException('Tax profile not found');
      await this.audit(c,p,'catalog.tax_profile.updated','tax_profile',id,{fields:entries.map(([key])=>key)});
      return {taxProfile:r.rows[0]};
    }));
  }
  async deactivateTaxProfile(p:AccessClaims,id:string){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.tax.manage.tenant');
      const linked=await c.query('SELECT 1 FROM products WHERE tenant_id=$1 AND tax_profile_id=$2 UNION ALL SELECT 1 FROM product_variants WHERE tenant_id=$1 AND tax_profile_id=$2 LIMIT 1',[p.tenantId,id]);
      if(linked.rowCount)throw new ConflictException('Tax profile is assigned to a product or variant; reassign it before deactivation');
      const r=await c.query('UPDATE tax_profiles SET is_active=false,updated_at=now() WHERE id=$1 AND tenant_id=$2 AND is_active=true RETURNING id,name,is_active',[id,p.tenantId]);
      if(!r.rowCount)throw new NotFoundException('Active tax profile not found');
      await this.audit(c,p,'catalog.tax_profile.deactivated','tax_profile',id);
      return {taxProfile:r.rows[0]};
    });
  }

  async updateVariant(p:AccessClaims,productId:string,variantId:string,input:Partial<VariantInput>){
    const columns:Record<string,string>={name:'name',sku:'sku',portionQuantity:'portion_quantity',packQuantity:'pack_quantity',packUnitId:'pack_unit_id'};
    return this.unique(()=>withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.variants.manage.tenant');
      await this.exists(c,'products',productId,p.tenantId);
      if(input.packUnitId)await this.exists(c,'units',input.packUnitId,p.tenantId);
      const entries=Object.entries(input).filter(([key])=>columns[key]);
      if(!entries.length)throw new ConflictException('No variant fields supplied');
      const values:unknown[]=[variantId,p.tenantId,productId];
      const set=entries.map(([key,value])=>{values.push(value);return columns[key]+'=$'+values.length;});
      const r=await c.query('UPDATE product_variants SET '+set.join(',')+' WHERE id=$1 AND tenant_id=$2 AND product_id=$3 AND is_active=true RETURNING id,product_id,sku,name,portion_quantity,pack_quantity,pack_unit_id,is_active',values);
      if(!r.rowCount)throw new NotFoundException('Active variant not found');
      await this.audit(c,p,'catalog.variant.updated','product_variant',variantId,{productId,fields:entries.map(([key])=>key)});
      return {variant:r.rows[0]};
    }));
  }

  async deactivateVariant(p:AccessClaims,productId:string,variantId:string){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.variants.manage.tenant');
      const r=await c.query('UPDATE product_variants SET is_active=false WHERE id=$1 AND tenant_id=$2 AND product_id=$3 AND is_active=true RETURNING id,product_id,name,is_active',[variantId,p.tenantId,productId]);
      if(!r.rowCount)throw new NotFoundException('Active variant not found');
      await this.audit(c,p,'catalog.variant.deactivated','product_variant',variantId,{productId});
      return {variant:r.rows[0]};
    });
  }
  async updatePrice(p:AccessClaims,priceListId:string,priceId:string,input:Partial<Pick<PriceInput,'amount'|'validFrom'|'validTo'>>){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.pricing.manage.tenant');
      const current=await c.query('SELECT id,product_id,variant_id,valid_from,valid_to FROM product_prices WHERE id=$1 AND tenant_id=$2 AND price_list_id=$3 FOR UPDATE',[priceId,p.tenantId,priceListId]);
      if(!current.rowCount)throw new NotFoundException('Price entry not found');
      const row=current.rows[0];
      const validFrom=input.validFrom??new Date(row.valid_from).toISOString();
      const validTo=Object.prototype.hasOwnProperty.call(input,'validTo')?input.validTo??null:(row.valid_to?new Date(row.valid_to).toISOString():null);
      await this.lockPriceScope(c,p.tenantId,priceListId,row.product_id,row.variant_id??null);
      await this.assertNoPriceOverlap(c,p.tenantId,priceListId,row.product_id,row.variant_id??null,validFrom,validTo,priceId);
      const hasAmount=Object.prototype.hasOwnProperty.call(input,'amount');
      const result=await c.query('UPDATE product_prices SET amount=CASE WHEN $4 THEN $5 ELSE amount END,valid_from=$6::timestamptz,valid_to=$7::timestamptz WHERE id=$1 AND tenant_id=$2 AND price_list_id=$3 RETURNING id,price_list_id,product_id,variant_id,amount,valid_from,valid_to',[priceId,p.tenantId,priceListId,hasAmount,input.amount??null,validFrom,validTo]);
      await this.audit(c,p,'catalog.price.updated','product_price',priceId,{fields:[...(hasAmount?['amount']:[]),...(Object.prototype.hasOwnProperty.call(input,'validFrom')?['validFrom']:[]),...(Object.prototype.hasOwnProperty.call(input,'validTo')?['validTo']:[])]});
      return {price:result.rows[0]};
    });
  }

  async deactivateDiscount(p:AccessClaims,priceListId:string,discountId:string){
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'catalog.pricing.manage.tenant');
      const result=await c.query('UPDATE product_discounts SET is_active=false WHERE id=$1 AND tenant_id=$2 AND price_list_id=$3 AND is_active=true RETURNING id,price_list_id,product_id,is_active',[discountId,p.tenantId,priceListId]);
      if(!result.rowCount)throw new NotFoundException('Active discount not found');
      await this.audit(c,p,'catalog.discount.deactivated','product_discount',discountId);
      return {discount:result.rows[0]};
    });
  }
}
