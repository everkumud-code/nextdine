import { ConflictException, ForbiddenException, Injectable, Inject, NotFoundException, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../database/database.module';
import { withTenantTransaction } from '../../database/tenant-context';
import type { AccessClaims } from '../auth/auth.types';
import { calculateGst } from './tax-calculator';

type DraftInput = {
  outletId: string;
  priceListId: string;
  customer: { name: string; gstin?: string | null; billingAddress: Record<string, unknown>; billingStateCode: string };
  placeOfSupply: { stateCode: string; basis: 'accountant_confirmed' | 'merchant_confirmed' };
  lines: Array<{ productId: string; variantId?: string | null; quantity: number }>;
};

@Injectable()
export class BillingService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  private async permission(c: PoolClient, p: AccessClaims, code: string) {
    const r = await c.query(
      'SELECT 1 FROM membership_roles mr JOIN role_permissions rp ON rp.tenant_id=mr.tenant_id AND rp.role_id=mr.role_id WHERE mr.membership_id=$1 AND mr.tenant_id=$2 AND rp.permission_code=$3 LIMIT 1',
      [p.membershipId,p.tenantId,code],
    );
    if (!r.rowCount) throw new ForbiddenException('Missing permission: ' + code);
  }

  private async audit(c: PoolClient,p:AccessClaims,action:string,id:string,metadata:unknown={}) {
    await c.query(
      'INSERT INTO audit_logs(tenant_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
      [p.tenantId,p.sub,action,'invoice',id,JSON.stringify(metadata)],
    );
  }

  async createDraft(p: AccessClaims, input: DraftInput) {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c => {
      await this.permission(c,p,'billing.invoices.create.tenant');

      const outlet = await c.query(
        `SELECT o.id,o.name,o.currency,o.gst_state_code AS outlet_state,
                org.name AS organization_name,org.gstin,org.gst_state_code AS organization_state
           FROM outlets o JOIN organizations org
             ON org.tenant_id=o.tenant_id AND org.id=o.organization_id
          WHERE o.tenant_id=$1 AND o.id=$2 AND o.status='active'`,
        [p.tenantId,input.outletId],
      );
      if (!outlet.rowCount) throw new NotFoundException('Active outlet not found');
      const supplier = outlet.rows[0];
      const supplierState = supplier.outlet_state ?? supplier.organization_state;
      if (!supplierState) throw new ConflictException('Configure GST state code on the organization or outlet before invoicing');

      const list = await c.query(
        `SELECT pl.id,pl.currency
           FROM price_lists pl
           JOIN outlet_price_lists opl ON opl.tenant_id=pl.tenant_id AND opl.price_list_id=pl.id
          WHERE pl.tenant_id=$1 AND pl.id=$2 AND opl.outlet_id=$3
            AND pl.is_active=true`,
        [p.tenantId,input.priceListId,input.outletId],
      );
      if (!list.rowCount) throw new BadRequestException('Price list is not active or is not assigned to this outlet');

      const invoiceId = randomUUID();
      const invoice = await c.query(
        `INSERT INTO invoices(
          id,tenant_id,outlet_id,price_list_id,currency,supplier_name,supplier_gstin,supplier_state_code,
          customer_name,customer_gstin,customer_billing_address,customer_billing_state_code,
          place_of_supply_state_code,place_of_supply_basis,created_by
        ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15)
        RETURNING id,status,currency,created_at`,
        [invoiceId,p.tenantId,input.outletId,input.priceListId,list.rows[0].currency,
          supplier.organization_name,supplier.gstin,supplierState,input.customer.name,
          input.customer.gstin??null,JSON.stringify(input.customer.billingAddress),
          input.customer.billingStateCode,input.placeOfSupply.stateCode,input.placeOfSupply.basis,p.sub],
      );

      let subtotalPaise = 0;
      let taxablePaise = 0;
      let taxPaise = 0;
      let grandPaise = 0;
      const taxGroups = new Map<string,{component:string;rate:number;taxable:number;tax:number}>();

      for (let index=0; index<input.lines.length; index++) {
        const line=input.lines[index];
        if (!line) throw new BadRequestException('Invoice line is missing');
        const priced = await c.query(
          `SELECT p.id,p.name,p.sku,COALESCE(p.hsn_code,tp.hsn_sac_code) AS hsn_sac_code,p.tax_profile_id,
                  COALESCE(v.tax_profile_id,p.tax_profile_id) AS effective_tax_profile_id,
                  COALESCE(v.name,p.name) AS item_name,
                  pp.amount::numeric AS unit_price,
                  tp.tax_type,tp.gst_rate::numeric AS gst_rate,tp.cess_rate::numeric AS cess_rate,
                  tp.is_tax_inclusive
             FROM products p
             LEFT JOIN product_variants v
               ON v.tenant_id=p.tenant_id AND v.product_id=p.id AND v.id=$4 AND v.is_active=true
             JOIN product_prices pp
               ON pp.tenant_id=p.tenant_id AND pp.product_id=p.id
              AND pp.price_list_id=$3 AND (pp.variant_id IS NOT DISTINCT FROM $4)
              AND pp.valid_from<=now() AND (pp.valid_to IS NULL OR pp.valid_to>now())
             LEFT JOIN tax_profiles tp
               ON tp.tenant_id=p.tenant_id AND tp.id=COALESCE(v.tax_profile_id,p.tax_profile_id)
            WHERE p.tenant_id=$1 AND p.id=$2 AND p.is_active=true
              AND ($4::uuid IS NULL OR v.id IS NOT NULL)
            ORDER BY pp.valid_from DESC LIMIT 1`,
          [p.tenantId,line.productId,input.priceListId,line.variantId??null],
        );
        if (!priced.rowCount) throw new BadRequestException(`No active price or product/variant not found for line ${index+1}`);
        const item=priced.rows[0];
        if (!item.effective_tax_profile_id || !item.tax_type) {
          throw new BadRequestException(`Assign an explicit GST/exempt/non-GST tax profile to product line ${index+1}`);
        }
        const taxType=item.tax_type as 'gst'|'exempt'|'non_gst';
        const gstRate=Number(item.gst_rate??0);
        const cessRate=Number(item.cess_rate??0);
        const calc=calculateGst({
          unitPrice:Number(item.unit_price),quantity:line.quantity,
          profile:{taxType,gstRate,cessRate,taxInclusive:Boolean(item.is_tax_inclusive)},
          supplierStateCode:supplierState,
          placeOfSupplyStateCode:input.placeOfSupply.stateCode,
        });
        subtotalPaise += calc.grossBeforeTaxPaise;
        taxablePaise += calc.taxableValuePaise;
        taxPaise += calc.totalTaxPaise;
        grandPaise += calc.totalPaise;

        const money=(paise:number)=>(paise/100).toFixed(2);
        await c.query(
          `INSERT INTO invoice_items(
            tenant_id,invoice_id,line_number,product_id,variant_id,product_name,sku,hsn_sac_code,
            quantity,unit_price,gross_amount,taxable_value,tax_type,gst_rate,cess_rate,
            cgst_amount,sgst_amount,igst_amount,cess_amount,total_tax,line_total
          ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
          [p.tenantId,invoiceId,index+1,item.id,line.variantId??null,item.item_name,item.sku,
            item.hsn_sac_code,line.quantity.toFixed(4),money(calc.unitPricePaise),
            money(calc.grossBeforeTaxPaise),money(calc.taxableValuePaise),taxType,gstRate,cessRate,
            money(calc.cgstPaise),money(calc.sgstPaise),money(calc.igstPaise),money(calc.cessPaise),
            money(calc.totalTaxPaise),money(calc.totalPaise)],
        );

        const components=[
          ['cgst',gstRate/2,calc.cgstPaise],
          ['sgst',gstRate/2,calc.sgstPaise],
          ['igst',gstRate,calc.igstPaise],
          ['cess',cessRate,calc.cessPaise],
        ] as const;
        for(const [component,rate,amount] of components) {
          if(amount<=0) continue;
          const key=component+':'+rate;
          const group=taxGroups.get(key)??{component,rate,taxable:0,tax:0};
          group.taxable+=calc.taxableValuePaise;
          group.tax+=amount;
          taxGroups.set(key,group);
        }
      }

      const money=(paise:number)=>(paise/100).toFixed(2);
      for(const group of taxGroups.values()) {
        await c.query(
          'INSERT INTO invoice_tax_lines(tenant_id,invoice_id,component,rate,taxable_value,tax_amount) VALUES($1,$2,$3,$4,$5,$6)',
          [p.tenantId,invoiceId,group.component,group.rate,money(group.taxable),money(group.tax)],
        );
      }
      const adjustment=grandPaise-(taxablePaise+taxPaise);
      const totals=await c.query(
        `UPDATE invoices SET subtotal=$3,taxable_value=$4,total_tax=$5,grand_total=$6,rounding_adjustment=$7,updated_at=now()
          WHERE tenant_id=$1 AND id=$2
          RETURNING id,status,currency,subtotal,taxable_value,total_tax,grand_total,rounding_adjustment,created_at`,
        [p.tenantId,invoiceId,money(subtotalPaise),money(taxablePaise),money(taxPaise),money(grandPaise),money(adjustment)],
      );
      await this.audit(c,p,'billing.invoice.draft_created',invoiceId,{outletId:input.outletId,lineCount:input.lines.length});
      return {invoice:totals.rows[0],items:(await c.query('SELECT * FROM invoice_items WHERE tenant_id=$1 AND invoice_id=$2 ORDER BY line_number',[p.tenantId,invoiceId])).rows};
    });
  }

  async issue(p: AccessClaims, invoiceId: string) {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c => {
      await this.permission(c,p,'billing.invoices.issue.tenant');
      const found=await c.query(
        'SELECT i.id,i.outlet_id,i.status,i.created_at,o.timezone FROM invoices i JOIN outlets o ON o.tenant_id=i.tenant_id AND o.id=i.outlet_id WHERE i.tenant_id=$1 AND i.id=$2 FOR UPDATE OF i',
        [p.tenantId,invoiceId],
      );
      if(!found.rowCount) throw new NotFoundException('Invoice not found');
      if(found.rows[0].status!=='draft') throw new ConflictException('Only draft invoices can be issued');
      const lineCount=await c.query('SELECT count(*)::int AS count FROM invoice_items WHERE tenant_id=$1 AND invoice_id=$2',[p.tenantId,invoiceId]);
      if(Number(lineCount.rows[0]?.count??0)<1) throw new ConflictException('Cannot issue an invoice without at least one line item');

      const now=new Date();
      const dateParts=new Intl.DateTimeFormat('en-US',{timeZone:found.rows[0].timezone,year:'numeric',month:'2-digit'}).formatToParts(now);
      const year=Number(dateParts.find(part=>part.type==='year')?.value);
      const month=Number(dateParts.find(part=>part.type==='month')?.value);
      const fy=month>=4?`${String(year).slice(-2)}-${String(year+1).slice(-2)}`:`${String(year-1).slice(-2)}-${String(year).slice(-2)}`;
      const seriesKey='FY'+fy;
      const series=await c.query(
        `INSERT INTO invoice_series(tenant_id,outlet_id,series_key,prefix)
         VALUES($1,$2,$3,'INV')
         ON CONFLICT(tenant_id,outlet_id,series_key) DO UPDATE SET updated_at=now()
         RETURNING id,prefix,next_number,number_padding`,
        [p.tenantId,found.rows[0].outlet_id,seriesKey],
      );
      const number=BigInt(series.rows[0].next_number);
      const invoiceNumber=`${series.rows[0].prefix}/${fy}/${String(number).padStart(Number(series.rows[0].number_padding),'0')}`;
      await c.query('UPDATE invoice_series SET next_number=next_number+1,updated_at=now() WHERE id=$1',[series.rows[0].id]);
      const updated=await c.query(
        `UPDATE invoices SET status='issued',invoice_number=$3,issued_at=now(),updated_at=now()
          WHERE tenant_id=$1 AND id=$2 AND status='draft'
          RETURNING id,invoice_number,status,issued_at,subtotal,taxable_value,total_tax,grand_total,currency`,
        [p.tenantId,invoiceId,invoiceNumber],
      );
      await this.audit(c,p,'billing.invoice.issued',invoiceId,{invoiceNumber});
      return {invoice:updated.rows[0]};
    });
  }

  async get(p: AccessClaims, invoiceId: string) {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c => {
      await this.permission(c,p,'billing.invoices.create.tenant');
      const invoice=await c.query('SELECT * FROM invoices WHERE tenant_id=$1 AND id=$2',[p.tenantId,invoiceId]);
      if(!invoice.rowCount) throw new NotFoundException('Invoice not found');
      const [items,taxLines]=await Promise.all([
        c.query('SELECT * FROM invoice_items WHERE tenant_id=$1 AND invoice_id=$2 ORDER BY line_number',[p.tenantId,invoiceId]),
        c.query('SELECT * FROM invoice_tax_lines WHERE tenant_id=$1 AND invoice_id=$2 ORDER BY component,rate',[p.tenantId,invoiceId]),
      ]);
      return {invoice:invoice.rows[0],items:items.rows,taxLines:taxLines.rows};
    });
  }
}
