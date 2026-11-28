import { Pool, PoolClient } from 'pg';

/** Context values must be resolved from a verified access token and active membership. */
export async function withTenantTransaction<T>(
  pool: Pool, tenantId: string, userId: string,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!tenantId || !/^[0-9a-f-]{36}$/i.test(tenantId)) throw new Error('Authorized tenant context required');
  if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) throw new Error('Authorized user context required');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    await client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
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
