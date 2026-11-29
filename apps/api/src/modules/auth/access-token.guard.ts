import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { verify } from 'jsonwebtoken';
import type { Request } from 'express';
import { Pool } from 'pg';
import { PG_POOL } from '../../database/database.module';
import type { AccessClaims } from './auth.types';

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService,
    @Inject(PG_POOL) private readonly pool: Pool,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request & { user?: AccessClaims }>();
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Access token required');

    let claims: AccessClaims;
    try {
      claims = verify(header.slice(7), this.config.getOrThrow<string>('JWT_ACCESS_SECRET'), {
        algorithms: ['HS256'], issuer: 'nextdine-api', audience: 'nextdine-app',
      }) as AccessClaims;
      if (!claims.sub || !claims.tenantId || !claims.membershipId) throw new Error('Invalid claims');
      if (![claims.sub, claims.tenantId, claims.membershipId].every(value => /^[0-9a-f-]{36}$/i.test(value))) {
        throw new Error('Invalid identifiers');
      }
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.user_id',$1,true)", [claims.sub]);
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [claims.tenantId]);
      const result = await client.query(
        `SELECT r.code AS role
         FROM users u
         JOIN tenant_memberships m ON m.user_id=u.id
         JOIN tenants t ON t.id=m.tenant_id
         JOIN membership_roles mr ON mr.membership_id=m.id AND mr.tenant_id=m.tenant_id
         JOIN roles r ON r.id=mr.role_id AND r.tenant_id=mr.tenant_id
         WHERE u.id=$1 AND u.status='active'
           AND m.id=$2 AND m.tenant_id=$3 AND m.status='active'
           AND t.status IN ('trial','active')
         ORDER BY r.code
         LIMIT 1`,
        [claims.sub, claims.membershipId, claims.tenantId],
      );
      if (!result.rowCount) {
        await client.query('ROLLBACK');
        throw new UnauthorizedException('Account or restaurant membership is no longer active');
      }
      await client.query('COMMIT');
      request.user = { ...claims, role: result.rows[0].role };
      return true;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('Unable to validate access token');
    } finally {
      client.release();
    }
  }
}
