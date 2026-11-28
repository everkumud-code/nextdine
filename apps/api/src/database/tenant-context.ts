import { Pool, PoolClient } from 'pg';

/** tenantId must be resolved from authenticated server-side membership. */
export async function withTenantTransaction<T>(
  pool: Pool, tenantId: string, work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!tenantId || !/^[0-9a-f-]{36}$/i.test(tenantId)) throw new Error('Authorized tenant context required');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
