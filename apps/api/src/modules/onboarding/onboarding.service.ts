import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../../database/database.module';
import { withTenantTransaction } from '../../database/tenant-context';
import type { AccessClaims } from '../auth/auth.types';

interface OutletInput { name: string; code: string; timezone: string; currency: string; }

@Injectable()
export class OnboardingService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  private async assertPermission(
    client: import('pg').PoolClient,
    principal: AccessClaims,
    permission: string,
  ): Promise<void> {
    const result = await client.query(
      'SELECT 1 FROM membership_roles mr JOIN role_permissions rp ON rp.tenant_id=mr.tenant_id AND rp.role_id=mr.role_id WHERE mr.membership_id=$1 AND mr.tenant_id=$2 AND rp.permission_code=$3 LIMIT 1',
      [principal.membershipId, principal.tenantId, permission],
    );
    if (!result.rowCount) throw new ForbiddenException('Missing permission: ' + permission);
  }

  async listOutlets(principal: AccessClaims) {
    return withTenantTransaction(this.pool, principal.tenantId, principal.sub, async client => {
      await this.assertPermission(client, principal, 'outlets.view.tenant');
      const result = await client.query(
        'SELECT id,code,name,timezone,currency,status,created_at FROM outlets WHERE tenant_id=$1 ORDER BY created_at ASC',
        [principal.tenantId],
      );
      return { outlets: result.rows };
    });
  }

  async listStaff(principal: AccessClaims) {
    return withTenantTransaction(this.pool, principal.tenantId, principal.sub, async client => {
      await this.assertPermission(client, principal, 'users.membership.manage.tenant');
      const result = await client.query(
        `SELECT m.id AS membership_id,m.status,m.joined_at,u.id AS user_id,u.email,u.phone,u.full_name,
                COALESCE(jsonb_agg(jsonb_build_object('outletId',o.id,'outletName',o.name,'outletCode',o.code))
                  FILTER (WHERE o.id IS NOT NULL),'[]'::jsonb) AS outlets
         FROM tenant_memberships m
         JOIN users u ON u.id=m.user_id
         LEFT JOIN user_outlet_assignments a ON a.tenant_id=m.tenant_id AND a.membership_id=m.id
         LEFT JOIN outlets o ON o.tenant_id=a.tenant_id AND o.id=a.outlet_id
         WHERE m.tenant_id=$1
         GROUP BY m.id,u.id
         ORDER BY u.full_name,m.joined_at NULLS LAST`,
        [principal.tenantId],
      );
      return { staff: result.rows };
    });
  }

  async assignStaffOutlet(principal: AccessClaims, membershipId: string, outletId: string) {
    return withTenantTransaction(this.pool, principal.tenantId, principal.sub, async client => {
      await this.assertPermission(client, principal, 'users.membership.manage.tenant');
      const membership = await client.query(
        "SELECT id FROM tenant_memberships WHERE id=$1 AND tenant_id=$2 AND status='active'",
        [membershipId, principal.tenantId],
      );
      if (!membership.rowCount) throw new NotFoundException('Active staff membership not found');
      const outlet = await client.query(
        "SELECT id FROM outlets WHERE id=$1 AND tenant_id=$2 AND status='active'",
        [outletId, principal.tenantId],
      );
      if (!outlet.rowCount) throw new NotFoundException('Active outlet not found');
      const inserted = await client.query(
        'INSERT INTO user_outlet_assignments(tenant_id,membership_id,outlet_id) VALUES($1,$2,$3) ON CONFLICT(membership_id,outlet_id) DO NOTHING RETURNING membership_id,outlet_id',
        [principal.tenantId, membershipId, outletId],
      );
      await client.query(
        "INSERT INTO audit_logs(tenant_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,'staff.outlet.assigned','tenant_membership',$3,$4::jsonb)",
        [principal.tenantId, principal.sub, membershipId, JSON.stringify({ outletId, changed: Boolean(inserted.rowCount) })],
      );
      return { assigned: true, changed: Boolean(inserted.rowCount), membershipId, outletId };
    });
  }

  async removeStaffOutlet(principal: AccessClaims, membershipId: string, outletId: string) {
    return withTenantTransaction(this.pool, principal.tenantId, principal.sub, async client => {
      await this.assertPermission(client, principal, 'users.membership.manage.tenant');
      const removed = await client.query(
        'DELETE FROM user_outlet_assignments WHERE tenant_id=$1 AND membership_id=$2 AND outlet_id=$3 RETURNING membership_id,outlet_id',
        [principal.tenantId, membershipId, outletId],
      );
      if (!removed.rowCount) throw new NotFoundException('Staff outlet assignment not found');
      await client.query(
        "INSERT INTO audit_logs(tenant_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,'staff.outlet.removed','tenant_membership',$3,$4::jsonb)",
        [principal.tenantId, principal.sub, membershipId, JSON.stringify({ outletId })],
      );
      return { removed: true, membershipId, outletId };
    });
  }

  async createOutlet(principal: AccessClaims, input: OutletInput) {
    return withTenantTransaction(this.pool, principal.tenantId, principal.sub, async client => {
      await this.assertPermission(client, principal, 'outlets.create.tenant');
      const organization = await client.query(
        'SELECT id FROM organizations WHERE tenant_id=$1 ORDER BY created_at ASC LIMIT 1',
        [principal.tenantId],
      );
      if (!organization.rows[0]) throw new NotFoundException('Restaurant organization not found');

      const outletId = randomUUID();
      await client.query(
        'INSERT INTO outlets(id,tenant_id,organization_id,code,name,timezone,currency) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [outletId, principal.tenantId, organization.rows[0].id, input.code, input.name, input.timezone, input.currency],
      );
      await client.query(
        "INSERT INTO audit_logs(tenant_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,'outlet.created','outlet',$3,$4::jsonb)",
        [principal.tenantId, principal.sub, outletId, JSON.stringify({ code: input.code, name: input.name })],
      );
      return { outlet: { id: outletId, ...input, status: 'active' } };
    });
  }
}
