import 'dotenv/config';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query('CREATE TABLE IF NOT EXISTS app_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    for (const name of readdirSync('migrations').filter((file) => file.endsWith('.sql')).sort()) {
      const exists = await client.query('SELECT 1 FROM app_migrations WHERE name=$1', [name]);
      if (exists.rowCount) continue;
      await client.query('BEGIN');
      try {
        await client.query(readFileSync(join('migrations', name), 'utf8'));
        await client.query('INSERT INTO app_migrations(name) VALUES ($1)', [name]);
        await client.query('COMMIT');
        console.log(`Aplicada: ${name}`);
      } catch (error) { await client.query('ROLLBACK'); throw error; }
    }
  } finally { client.release(); await pool.end(); }
}
main().catch((error) => { console.error(error); process.exit(1); });
