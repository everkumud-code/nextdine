import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { OnboardingService } from './onboarding.service';

const principal = {
  sub: '10000000-0000-4000-8000-000000000001',
  tenantId: '20000000-0000-4000-8000-000000000002',
  membershipId: '30000000-0000-4000-8000-000000000003',
  role: 'owner',
};

function service(options: { permission?: boolean; membership?: boolean; outlet?: boolean; inserted?: boolean } = {}) {
  const statements: string[] = [];
  const client = {
    query: async (sql: string) => {
      statements.push(sql);
      if (sql.includes('SELECT 1 FROM membership_roles')) return { rows: [], rowCount: options.permission === false ? 0 : 1 };
      if (sql.includes('FROM tenant_memberships WHERE')) return { rows: options.membership === false ? [] : [{ id: 'membership' }], rowCount: options.membership === false ? 0 : 1 };
      if (sql.includes('FROM outlets WHERE')) return { rows: options.outlet === false ? [] : [{ id: 'outlet' }], rowCount: options.outlet === false ? 0 : 1 };
      if (sql.includes('INSERT INTO user_outlet_assignments')) return { rows: options.inserted === false ? [] : [{ membership_id: 'membership', outlet_id: 'outlet' }], rowCount: options.inserted === false ? 0 : 1 };
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  };
  const pool = { connect: async () => client } as never;
  return { instance: new OnboardingService(pool), statements };
}

test('assigns a staff member to an active outlet and writes an audit event', async () => {
  const { instance, statements } = service();
  const result = await instance.assignStaffOutlet(principal, '30000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000004');
  assert.equal(result.assigned, true);
  assert.equal(result.changed, true);
  assert.ok(statements.some(sql => sql.includes('INSERT INTO audit_logs')));
});

test('rejects assignment when the actor lacks staff-management permission', async () => {
  const { instance } = service({ permission: false });
  await assert.rejects(
    () => instance.assignStaffOutlet(principal, '30000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000004'),
    ForbiddenException,
  );
});

test('rejects a membership outside the active tenant', async () => {
  const { instance } = service({ membership: false });
  await assert.rejects(
    () => instance.assignStaffOutlet(principal, '30000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000004'),
    NotFoundException,
  );
});

test('rejects an inactive or foreign outlet', async () => {
  const { instance } = service({ outlet: false });
  await assert.rejects(
    () => instance.assignStaffOutlet(principal, '30000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000004'),
    NotFoundException,
  );
});
