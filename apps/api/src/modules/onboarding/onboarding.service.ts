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
