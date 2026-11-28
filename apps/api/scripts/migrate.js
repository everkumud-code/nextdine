const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

async function main() {
  const connectionString = process.env.MIGRATOR_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) throw new Error('Set MIGRATOR_DATABASE_URL or DATABASE_URL');
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const dir = path.resolve(__dirname, '../../../../infra/postgres/migrations');
    const files = fs.readdirSync(dir).filter(name => /^\\d+.*\\.sql$/.test(name)).sort();
    for (const filename of files) {
      const done = await client.query('SELECT 1 FROM schema_migrations WHERE filename=$1', [filename]);
      if (done.rowCount) continue;
      await client.query('BEGIN');
      try {
        await client.query(fs.readFileSync(path.join(dir, filename), 'utf8'));
        await client.query('INSERT INTO schema_migrations(filename) VALUES($1)', [filename]);
        await client.query('COMMIT');
        process.stdout.write('Applied ' + filename + '\\n');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    await client.end();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
