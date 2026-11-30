import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { OrdersService } from './orders.service';

const principal={sub:'10000000-0000-4000-8000-000000000001',tenantId:'20000000-0000-4000-8000-000000000002',membershipId:'30000000-0000-4000-8000-000000000003',role:'staff'};
const outletId='40000000-0000-4000-8000-000000000004';

function service(mode:'assigned'|'tenant-wide'|'denied'){
  const statements:string[]=[];
  const client={query:async(sql:string)=>{statements.push(sql);
    if(mode==='assigned'&&sql.includes('user_outlet_assignments'))return {rows:[{ok:1}],rowCount:1};
    if(mode==='tenant-wide'&&sql.includes("rp.permission_code='outlets.view.tenant'"))return {rows:[{ok:1}],rowCount:1};
    return {rows:[],rowCount:0};
  }};
  const instance=new OrdersService({} as never);
  return {instance,client,statements};
}

test('allows an assigned membership to access its outlet',async()=>{
  const {instance,client}=service('assigned');
  await (instance as any).assertOutletAccess(client,principal,outletId);
});

test('allows explicit tenant-wide outlet access',async()=>{
  const {instance,client}=service('tenant-wide');
  await (instance as any).assertOutletAccess(client,principal,outletId);
});

test('rejects access to an unassigned outlet without tenant-wide permission',async()=>{
  const {instance,client}=service('denied');
  await assert.rejects(()=> (instance as any).assertOutletAccess(client,principal,outletId),ForbiddenException);
});