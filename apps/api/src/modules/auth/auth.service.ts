import { ConflictException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { sign } from 'jsonwebtoken';
import * as argon2 from 'argon2';
import { Pool } from 'pg';
import { withTenantTransaction } from '../../database/tenant-context';
import { PG_POOL } from '../../database/database.module';

interface SessionIdentity { userId: string; tenantId: string; membershipId: string; role: string; }
interface RegisterInput { email: string; password: string; fullName: string; restaurantName: string; outletName?: string; }

@Injectable()
export class AuthService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool, private readonly config: ConfigService) {}

  private accessToken(identity: SessionIdentity): string {
    return sign({
      tenantId: identity.tenantId,
      membershipId: identity.membershipId,
      role: identity.role,
    }, this.config.getOrThrow<string>('JWT_ACCESS_SECRET'), {
      algorithm: 'HS256', subject: identity.userId,
      issuer: 'nextdine-api', audience: 'nextdine-app', expiresIn: '15m',
    });
  }

  private async issueSession(identity: SessionIdentity) {
    const refreshToken = randomBytes(48).toString('base64url');
    const refreshHash = createHash('sha256').update(refreshToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await withTenantTransaction(this.pool,identity.tenantId,identity.userId,async client=>{
      await client.query(
        'INSERT INTO auth_sessions(id,user_id,tenant_id,membership_id,refresh_token_hash,expires_at) VALUES($1,$2,$3,$4,$5,$6)',
        [randomUUID(),identity.userId,identity.tenantId,identity.membershipId,refreshHash,expiresAt],
      );
    });
    return { accessToken: this.accessToken(identity), refreshToken, tokenType: 'Bearer', expiresIn: 900 };
  }

  async register(input: RegisterInput) {
    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
    const client = await this.pool.connect();
    const userId = randomUUID();
    const tenantId = randomUUID();
    const organizationId = randomUUID();
    const outletId = randomUUID();
    const membershipId = randomUUID();
    const roleId = randomUUID();
    const slugBase = input.restaurantName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 35) || 'restaurant';
    const slug = slugBase + '-' + randomBytes(3).toString('hex');

    try {
      await client.query('BEGIN');
      const existing = await client.query('SELECT id FROM users WHERE email=$1', [input.email]);
      if (existing.rowCount) throw new ConflictException('An account with this email already exists');

      await client.query('INSERT INTO users(id,email,password_hash,full_name) VALUES($1,$2,$3,$4)', [userId,input.email,passwordHash,input.fullName]);
      await client.query('INSERT INTO tenants(id,slug,legal_name,display_name) VALUES($1,$2,$3,$4)', [tenantId,slug,input.restaurantName,input.restaurantName]);
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [tenantId]);
      await client.query("SELECT set_config('app.user_id',$1,true)", [userId]);
      await client.query('INSERT INTO organizations(id,tenant_id,name,legal_name) VALUES($1,$2,$3,$3)', [organizationId,tenantId,input.restaurantName]);
      await client.query('INSERT INTO outlets(id,tenant_id,organization_id,code,name) VALUES($1,$2,$3,$4,$5)', [outletId,tenantId,organizationId,'MAIN',input.outletName ?? input.restaurantName]);
      await client.query("INSERT INTO tenant_memberships(id,tenant_id,user_id,status,joined_at) VALUES($1,$2,$3,'active',now())", [membershipId,tenantId,userId]);
      await client.query("INSERT INTO roles(id,tenant_id,code,name,is_system) VALUES($1,$2,'owner','Owner',true)", [roleId,tenantId]);
      await client.query('INSERT INTO membership_roles(tenant_id,membership_id,role_id) VALUES($1,$2,$3)', [tenantId,membershipId,roleId]);
      await client.query('INSERT INTO role_permissions(tenant_id,role_id,permission_code) SELECT $1,$2,code FROM permissions', [tenantId,roleId]);
      await client.query('INSERT INTO user_outlet_assignments(tenant_id,membership_id,outlet_id) VALUES($1,$2,$3)', [tenantId,membershipId,outletId]);
      await client.query(
        "INSERT INTO audit_logs(tenant_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES($1,$2,'tenant.registered','tenant',$1,$3::jsonb)",
        [tenantId,userId,JSON.stringify({ organizationId, outletId })],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }

    const tokens = await this.issueSession({ userId, tenantId, membershipId, role: 'owner' });
    return {
      ...tokens,
      account: { userId, email: input.email, fullName: input.fullName },
      tenant: { tenantId, name: input.restaurantName, slug },
      outlet: { outletId, name: input.outletName ?? input.restaurantName },
    };
  }

  async login(email: string, password: string) {
    const userResult = await this.pool.query('SELECT id,email,password_hash,full_name,status FROM users WHERE email=$1', [email]);
    const user = userResult.rows[0];
    if (!user || user.status !== 'active' || !user.password_hash || !(await argon2.verify(user.password_hash, password))) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const client = await this.pool.connect();
    let identity: SessionIdentity | undefined;
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.user_id',$1,true)", [user.id]);
      const member = await client.query(
        "SELECT m.id AS membership_id,m.tenant_id,t.display_name FROM tenant_memberships m JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=$1 AND m.status='active' AND t.status IN ('trial','active') ORDER BY m.joined_at ASC LIMIT 1",
        [user.id],
      );
      const row = member.rows[0];
      if (!row) throw new UnauthorizedException('No active restaurant membership found');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [row.tenant_id]);
      const roleResult = await client.query(
        'SELECT r.code FROM membership_roles mr JOIN roles r ON r.id=mr.role_id AND r.tenant_id=mr.tenant_id WHERE mr.membership_id=$1 AND mr.tenant_id=$2 ORDER BY r.code LIMIT 1',
        [row.membership_id,row.tenant_id],
      );
      if (!roleResult.rows[0]) throw new UnauthorizedException('No role assigned to this membership');
      identity = { userId: user.id, tenantId: row.tenant_id, membershipId: row.membership_id, role: roleResult.rows[0].code };
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    return {
      ...(await this.issueSession(identity!)),
      account: { userId: user.id, email: user.email, fullName: user.full_name },
    };
  }

  async refresh(refreshToken: string) {
    const hash = createHash('sha256').update(refreshToken).digest('hex');
    const client = await this.pool.connect();
    let identity: SessionIdentity | undefined;
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.refresh_token_hash',$1,true)",[hash]);
      const session = await client.query(
        'SELECT id,user_id,tenant_id,membership_id,expires_at FROM auth_sessions WHERE refresh_token_hash=$1 AND revoked_at IS NULL FOR UPDATE',
        [hash],
      );
      const s = session.rows[0];
      if (!s || new Date(s.expires_at).getTime() <= Date.now()) throw new UnauthorizedException('Refresh token is invalid or expired');
      await client.query("SELECT set_config('app.user_id',$1,true)", [s.user_id]);
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [s.tenant_id]);
      const membership = await client.query(
        "SELECT m.status AS membership_status,u.status AS user_status,t.status AS tenant_status,r.code AS role FROM tenant_memberships m JOIN users u ON u.id=m.user_id JOIN tenants t ON t.id=m.tenant_id JOIN membership_roles mr ON mr.membership_id=m.id AND mr.tenant_id=m.tenant_id JOIN roles r ON r.id=mr.role_id AND r.tenant_id=mr.tenant_id WHERE m.id=$1 AND m.user_id=$2 AND m.tenant_id=$3 ORDER BY r.code LIMIT 1",
        [s.membership_id,s.user_id,s.tenant_id],
      );
      const m = membership.rows[0];
      if (!m || m.user_status !== 'active' || m.membership_status !== 'active' || !['trial','active'].includes(m.tenant_status)) {
        throw new UnauthorizedException('Session is no longer authorized');
      }
      identity = { userId: s.user_id, tenantId: s.tenant_id, membershipId: s.membership_id, role: m.role };
      await client.query('UPDATE auth_sessions SET revoked_at=now() WHERE id=$1', [s.id]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    return this.issueSession(identity!);
  }

  async logout(refreshToken: string) {
    const hash = createHash('sha256').update(refreshToken).digest('hex');
    const client=await this.pool.connect();
    try{
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.refresh_token_hash',$1,true)",[hash]);
      await client.query('UPDATE auth_sessions SET revoked_at=now() WHERE refresh_token_hash=$1 AND revoked_at IS NULL',[hash]);
      await client.query('COMMIT');
    }catch(error){
      await client.query('ROLLBACK').catch(()=>undefined);
      throw error;
    }finally{
      client.release();
    }
    return { success: true };
  }

  async listTenants(userId: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.user_id',$1,true)", [userId]);
      const result = await client.query(
        "SELECT m.tenant_id,t.display_name,t.slug,m.id AS membership_id,m.status FROM tenant_memberships m JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=$1 AND m.status='active' AND t.status IN ('trial','active') ORDER BY t.display_name",
        [userId],
      );
      await client.query('COMMIT');
      return { tenants: result.rows };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async switchTenant(userId: string, tenantId: string) {
    const client = await this.pool.connect();
    let identity: SessionIdentity | undefined;
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.user_id',$1,true)", [userId]);
      const member = await client.query(
        "SELECT m.id AS membership_id,m.tenant_id,t.status AS tenant_status FROM tenant_memberships m JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=$1 AND m.tenant_id=$2 AND m.status='active' AND t.status IN ('trial','active')",
        [userId, tenantId],
      );
      const row = member.rows[0];
      if (!row) throw new UnauthorizedException('No active membership for the selected restaurant');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [tenantId]);
      const role = await client.query(
        'SELECT r.code FROM membership_roles mr JOIN roles r ON r.id=mr.role_id AND r.tenant_id=mr.tenant_id WHERE mr.membership_id=$1 AND mr.tenant_id=$2 ORDER BY r.code LIMIT 1',
        [row.membership_id, tenantId],
      );
      if (!role.rows[0]) throw new UnauthorizedException('No role assigned to this restaurant membership');
      identity = { userId, tenantId, membershipId: row.membership_id, role: role.rows[0].code };
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    return this.issueSession(identity!);
  }
}
