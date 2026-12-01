import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../../database/database.module';
import { withTenantTransaction } from '../../database/tenant-context';
import type { AccessClaims } from '../auth/auth.types';
import { assertCashAvailable, calculateExpectedCash } from './cash-register.calculator';

@Injectable()
export class CashRegisterService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}
  private async permission(c:PoolClient,p:AccessClaims,code:string) {
    const r=await c.query('SELECT 1 FROM membership_roles mr JOIN role_permissions rp ON rp.tenant_id=mr.tenant_id AND rp.role_id=mr.role_id WHERE mr.membership_id=$1 AND mr.tenant_id=$2 AND rp.permission_code=$3 LIMIT 1',[p.membershipId,p.tenantId,code]);
    if(!r.rowCount) throw new ForbiddenException('Missing permission: '+code);
  }
  private async outletAccess(c:PoolClient,p:AccessClaims,outletId:string) {
    const r=await c.query(`SELECT 1 WHERE EXISTS(SELECT 1 FROM user_outlet_assignments WHERE tenant_id=$1 AND membership_id=$2 AND outlet_id=$3)
      OR EXISTS(SELECT 1 FROM membership_roles mr JOIN role_permissions rp ON rp.tenant_id=mr.tenant_id AND rp.role_id=mr.role_id WHERE mr.tenant_id=$1 AND mr.membership_id=$2 AND rp.permission_code='outlets.view.tenant')`,[p.tenantId,p.membershipId,outletId]);
    if(!r.rowCount) throw new ForbiddenException('Membership is not assigned to this outlet');
  }
  private async snapshot(c:PoolClient,tenantId:string,sessionId:string) {
    const result=await c.query(`
      SELECT s.id,s.outlet_id,s.status,s.opening_float,s.expected_cash,s.counted_cash,s.variance,
             s.opening_note,s.closing_note,s.opened_by,s.closed_by,s.opened_at,s.closed_at,
             COALESCE(pay.cash_sales,0)::numeric AS cash_sales,
             COALESCE(m.cash_in,0)::numeric AS cash_in,COALESCE(m.cash_out,0)::numeric AS cash_out,
             COALESCE(json_agg(json_build_object('id',mv.id,'type',mv.movement_type,'amount',mv.amount,'reason',mv.reason,'reference',mv.reference,'createdAt',mv.created_at) ORDER BY mv.created_at) FILTER(WHERE mv.id IS NOT NULL),'[]'::json) AS movements
      FROM cash_register_sessions s
      LEFT JOIN LATERAL (SELECT SUM(amount) cash_sales FROM payments WHERE tenant_id=s.tenant_id AND cash_register_session_id=s.id AND method='cash' AND status='recorded') pay ON true
      LEFT JOIN LATERAL (SELECT SUM(amount) FILTER(WHERE movement_type='cash_in') cash_in,SUM(amount) FILTER(WHERE movement_type='cash_out') cash_out FROM cash_register_movements WHERE tenant_id=s.tenant_id AND session_id=s.id) m ON true
      LEFT JOIN cash_register_movements mv ON mv.tenant_id=s.tenant_id AND mv.session_id=s.id
      WHERE s.tenant_id=$1 AND s.id=$2
      GROUP BY s.id,pay.cash_sales,m.cash_in,m.cash_out`,[tenantId,sessionId]);
    if(!result.rowCount) throw new NotFoundException('Cash register session not found');
    const x=result.rows[0];
    const expected=calculateExpectedCash({openingFloat:x.opening_float,cashSales:x.cash_sales,cashIn:x.cash_in,cashOut:x.cash_out});
    return {...x,expected_cash:expected};
  }
  async history(p:AccessClaims,outletId:string,limit=20) {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'cash_register.view.outlet'); await this.outletAccess(c,p,outletId);
      const r=await c.query('SELECT id FROM cash_register_sessions WHERE tenant_id=$1 AND outlet_id=$2 ORDER BY opened_at DESC LIMIT $3',[p.tenantId,outletId,limit]);
      const sessions=[];
      for(const row of r.rows) sessions.push(await this.snapshot(c,p.tenantId,row.id));
      return {sessions};
    });
  }
  async current(p:AccessClaims,outletId:string) {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'cash_register.view.outlet'); await this.outletAccess(c,p,outletId);
      const r=await c.query("SELECT id FROM cash_register_sessions WHERE tenant_id=$1 AND outlet_id=$2 AND status='open'",[p.tenantId,outletId]);
      return {session:r.rowCount?await this.snapshot(c,p.tenantId,r.rows[0].id):null};
    });
  }
  async open(p:AccessClaims,input:{outletId:string;openingFloat:number;note?:string}) {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'cash_register.manage.outlet'); await this.outletAccess(c,p,input.outletId);
      const outlet=await c.query("SELECT id FROM outlets WHERE tenant_id=$1 AND id=$2 AND status='active'",[p.tenantId,input.outletId]);
      if(!outlet.rowCount) throw new NotFoundException('Active outlet not found');
      const id=randomUUID();
      try {
        await c.query("INSERT INTO cash_register_sessions(id,tenant_id,outlet_id,opening_float,expected_cash,opening_note,opened_by) VALUES($1,$2,$3,$4,$4,$5,$6)",[id,p.tenantId,input.outletId,input.openingFloat.toFixed(2),input.note??null,p.sub]);
      } catch(e:any) { if(e.code==='23505') throw new ConflictException('An open cash register session already exists for this outlet'); throw e; }
      await c.query("INSERT INTO audit_logs(tenant_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,'cash_register.opened','cash_register_session',$3,$4::jsonb)",[p.tenantId,p.sub,id,JSON.stringify({openingFloat:input.openingFloat})]);
      return {session:await this.snapshot(c,p.tenantId,id)};
    });
  }
  async movement(p:AccessClaims,input:{outletId:string;type:'cash_in'|'cash_out';amount:number;reason:string;reference?:string}) {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'cash_register.manage.outlet'); await this.outletAccess(c,p,input.outletId);
      const s=await c.query("SELECT id FROM cash_register_sessions WHERE tenant_id=$1 AND outlet_id=$2 AND status='open' FOR UPDATE",[p.tenantId,input.outletId]);
      if(!s.rowCount) throw new ConflictException('Open a cash register session before recording cash movements');
      if(input.type==='cash_out') {
        const current=await this.snapshot(c,p.tenantId,s.rows[0].id);
        try { assertCashAvailable(current.expected_cash,input.amount.toFixed(2)); }
        catch(error) { if(error instanceof RangeError) throw new BadRequestException(error.message); throw error; }
      }
      await c.query('INSERT INTO cash_register_movements(tenant_id,session_id,movement_type,amount,reason,reference,recorded_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[p.tenantId,s.rows[0].id,input.type,input.amount.toFixed(2),input.reason,input.reference??null,p.sub]);
      await c.query("INSERT INTO audit_logs(tenant_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,'cash_register.movement_recorded','cash_register_session',$3,$4::jsonb)",[p.tenantId,p.sub,s.rows[0].id,JSON.stringify({type:input.type,amount:input.amount,reason:input.reason})]);
      return {session:await this.snapshot(c,p.tenantId,s.rows[0].id)};
    });
  }
  async close(p:AccessClaims,input:{outletId:string;countedCash:number;note?:string}) {
    return withTenantTransaction(this.pool,p.tenantId,p.sub,async c=>{
      await this.permission(c,p,'cash_register.manage.outlet'); await this.outletAccess(c,p,input.outletId);
      const s=await c.query("SELECT id FROM cash_register_sessions WHERE tenant_id=$1 AND outlet_id=$2 AND status='open' FOR UPDATE",[p.tenantId,input.outletId]);
      if(!s.rowCount) throw new ConflictException('No open cash register session exists for this outlet');
      const snapshot=await this.snapshot(c,p.tenantId,s.rows[0].id);
      const expected=Number(snapshot.expected_cash); const variance=Number((input.countedCash-expected).toFixed(2));
      await c.query("UPDATE cash_register_sessions SET status='closed',expected_cash=$3,counted_cash=$4,variance=$5,closing_note=$6,closed_by=$7,closed_at=now() WHERE tenant_id=$1 AND id=$2",[p.tenantId,s.rows[0].id,expected.toFixed(2),input.countedCash.toFixed(2),variance.toFixed(2),input.note??null,p.sub]);
      await c.query("INSERT INTO audit_logs(tenant_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,'cash_register.closed','cash_register_session',$3,$4::jsonb)",[p.tenantId,p.sub,s.rows[0].id,JSON.stringify({expectedCash:expected,countedCash:input.countedCash,variance})]);
      return {session:await this.snapshot(c,p.tenantId,s.rows[0].id)};
    });
  }
}
