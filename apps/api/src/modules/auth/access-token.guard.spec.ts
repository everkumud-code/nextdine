import test from 'node:test';
import assert from 'node:assert/strict';
import { UnauthorizedException } from '@nestjs/common';
import { sign } from 'jsonwebtoken';
import { AccessTokenGuard } from './access-token.guard';

const secret = 'test-only-secret-with-sufficient-length';
const claims = {
  sub: '10000000-0000-4000-8000-000000000001',
  tenantId: '20000000-0000-4000-8000-000000000002',
  membershipId: '30000000-0000-4000-8000-000000000003',
  role: 'stale-role',
};

function context(authorization?: string) {
  const request: { headers: Record<string, string>; user?: unknown } = { headers: {} };
  if (authorization) request.headers.authorization = authorization;
  return {
    request,
    execution: { switchToHttp: () => ({ getRequest: () => request }) } as never,
  };
}

function guardWith(rows: unknown[]) {
  const statements: string[] = [];
  const client = {
    query: async (sql: string) => {
      statements.push(sql);
      if (sql.includes('SELECT r.code AS role')) return { rows, rowCount: rows.length };
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined,
  };
  const pool = { connect: async () => client } as never;
  const config = { getOrThrow: () => secret } as never;
  return { guard: new AccessTokenGuard(config, pool), statements };
}

test('rejects a request without a bearer token', async () => {
  const { guard } = guardWith([]);
  const { execution } = context();
  await assert.rejects(() => guard.canActivate(execution), UnauthorizedException);
});

test('rejects a token signed by an unexpected secret', async () => {
  const { guard } = guardWith([]);
  const token = sign(claims, 'wrong-secret', { algorithm: 'HS256', issuer: 'nextdine-api', audience: 'nextdine-app' });
  const { execution } = context('Bearer ' + token);
  await assert.rejects(() => guard.canActivate(execution), UnauthorizedException);
});

test('rejects a valid token when its account or membership is inactive', async () => {
  const { guard } = guardWith([]);
  const token = sign(claims, secret, { algorithm: 'HS256', issuer: 'nextdine-api', audience: 'nextdine-app', expiresIn: '5m' });
  const { execution } = context('Bearer ' + token);
  await assert.rejects(() => guard.canActivate(execution), UnauthorizedException);
});

test('revalidates membership and replaces the stale role claim with the current role', async () => {
  const { guard, statements } = guardWith([{ role: 'manager' }]);
  const token = sign(claims, secret, { algorithm: 'HS256', issuer: 'nextdine-api', audience: 'nextdine-app', expiresIn: '5m' });
  const { execution, request } = context('Bearer ' + token);
  assert.equal(await guard.canActivate(execution), true);
  assert.equal((request.user as { role: string }).role, 'manager');
  assert.ok(statements.some(sql => sql.includes("set_config('app.user_id'")));
  assert.ok(statements.some(sql => sql.includes("set_config('app.tenant_id'")));
  assert.ok(statements.some(sql => sql === 'COMMIT'));
});
