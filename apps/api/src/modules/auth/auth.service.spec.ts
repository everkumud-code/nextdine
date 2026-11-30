import test from 'node:test';
import assert from 'node:assert/strict';
import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';

const identity = {
  userId: '10000000-0000-4000-8000-000000000001',
  tenantId: '20000000-0000-4000-8000-000000000002',
  membershipId: '30000000-0000-4000-8000-000000000003',
  role: 'owner',
};
const session = {
  id: '40000000-0000-4000-8000-000000000004',
  user_id: identity.userId,
  tenant_id: identity.tenantId,
  membership_id: identity.membershipId,
  expires_at: new Date(Date.now() + 60_000),
};

function service(options: { sessionRows?: unknown[]; membershipRows?: unknown[] } = {}) {
  const statements: Array<{ sql: string; values?: unknown[] }> = [];
  const client = {
    query: async (sql: string, values?: unknown[]) => {
      statements.push({ sql, values });
      if (sql.includes('SELECT id,user_id,tenant_id,membership_id,expires_at FROM auth_sessions')) {
        return { rows: options.sessionRows ?? [session], rowCount: (options.sessionRows ?? [session]).length };
      }
      if (sql.includes('SELECT m.status AS membership_status')) {
        return { rows: options.membershipRows ?? [{ membership_status: 'active', user_status: 'active', tenant_status: 'active', role: 'owner' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  };
  const pool = { connect: async () => client } as never;
  const config = { getOrThrow: () => 'test-secret-with-at-least-32-characters' } as never;
  return { auth: new AuthService(pool, config), statements };
}

test('refresh rotates a valid token and inserts the replacement under verified tenant context', async () => {
  const { auth, statements } = service();
  const result = await auth.refresh('r'.repeat(64));
  assert.equal(result.tokenType, 'Bearer');
  assert.equal(result.expiresIn, 900);
  assert.ok(result.accessToken.length > 20);
  assert.ok(result.refreshToken.length > 40);
  assert.ok(statements.some(x => x.sql.includes("set_config('app.refresh_token_hash'")));
  assert.ok(statements.some(x => x.sql.includes('UPDATE auth_sessions SET revoked_at=now()')));
  assert.ok(statements.some(x => x.sql.includes("set_config('app.tenant_id', $1, true)")));
  assert.ok(statements.some(x => x.sql.includes('INSERT INTO auth_sessions')));
  assert.ok(statements.some(x => x.sql === 'COMMIT'));
});

test('refresh rejects a missing or already-revoked session and rolls back', async () => {
  const { auth, statements } = service({ sessionRows: [] });
  await assert.rejects(() => auth.refresh('x'.repeat(64)), UnauthorizedException);
  assert.ok(statements.some(x => x.sql === 'ROLLBACK'));
  assert.ok(!statements.some(x => x.sql.includes('INSERT INTO auth_sessions')));
});

test('refresh rejects a session whose membership or account is no longer active', async () => {
  const { auth, statements } = service({ membershipRows: [{ membership_status: 'suspended', user_status: 'active', tenant_status: 'active', role: 'owner' }] });
  await assert.rejects(() => auth.refresh('z'.repeat(64)), UnauthorizedException);
  assert.ok(statements.some(x => x.sql === 'ROLLBACK'));
  assert.ok(!statements.some(x => x.sql.includes('UPDATE auth_sessions SET revoked_at=now()')));
});

test('logout scopes revocation to the supplied refresh-token hash', async () => {
  const { auth, statements } = service();
  assert.deepEqual(await auth.logout('l'.repeat(64)), { success: true });
  assert.ok(statements.some(x => x.sql.includes("set_config('app.refresh_token_hash'")));
  const revoke = statements.find(x => x.sql.includes('UPDATE auth_sessions SET revoked_at=now()'));
  assert.ok(revoke);
  assert.deepEqual(revoke?.values?.length, 1);
  assert.ok(statements.some(x => x.sql === 'COMMIT'));
});