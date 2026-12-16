import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Pool } from 'pg';

/** Aplica db/migrations/*.sql em ordem, uma vez cada, dentro de transação. */
export async function migrate(url: string, dir = process.env.MIGRATIONS_DIR ?? join(process.cwd(), 'db/migrations'), log = console.log) {
  const pool = new Pool({ connectionString: url, max: 1 });
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(727274)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(file)) continue;
      await client.query('BEGIN');
      try {
        await client.query(await Bun.file(join(dir, file)).text());
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        log(`migração aplicada: ${file}`);
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(727274)').catch(() => {});
    client.release();
    await pool.end();
  }
}

if (import.meta.main) {
  await migrate(process.env.DATABASE_URL ?? 'postgresql://bahtech:bahtech@localhost:5432/bahtech');
}
