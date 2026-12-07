/**
 * Versioned migrations: db/migrations/NNN_name.sql, applied in order, each in
 * its own transaction, recorded in schema_migrations. Never "add the column
 * if it's missing" (lesson from our earlier POS). Also creates the database and the
 * tilli_app role the API connects as.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../config.js';

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '../../db/migrations');

function dbNameOf(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
}

function withDb(url: string, db: string): string {
  const u = new URL(url);
  u.pathname = `/${db}`;
  return u.toString();
}

export async function migrate(opts: { adminUrl?: string; database?: string; appPassword?: string; log?: (m: string) => void } = {}) {
  const adminUrl = opts.adminUrl ?? config.adminUrl;
  const database = opts.database ?? dbNameOf(config.databaseUrl);
  const log = opts.log ?? ((m: string) => console.log(m));
  const appPassword = opts.appPassword ?? config.appDbPassword;
  if (!/^[a-z0-9_]+$/.test(database)) throw new Error(`Unsafe database name: ${database}`);

  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    const role = await admin.query(`SELECT 1 FROM pg_roles WHERE rolname = 'tilli_app'`);
    if (!role.rowCount) {
      await admin.query(`CREATE ROLE tilli_app LOGIN PASSWORD ${pg.escapeLiteral(appPassword)} NOSUPERUSER NOBYPASSRLS`);
      log('created role tilli_app');
    }
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (!exists.rowCount) {
      await admin.query(`CREATE DATABASE ${database}`);
      log(`created database ${database}`);
    }
  } finally {
    await admin.end();
  }

  const db = new pg.Client({ connectionString: withDb(adminUrl, database) });
  await db.connect();
  try {
    await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    await db.query(`GRANT CONNECT ON DATABASE ${database} TO tilli_app; GRANT USAGE ON SCHEMA public TO tilli_app`);
    const done = new Set((await db.query('SELECT version FROM schema_migrations')).rows.map((r) => r.version as string));
    const files = readdirSync(MIGRATIONS).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
    for (const f of files) {
      if (done.has(f)) continue;
      await db.query('BEGIN');
      try {
        await db.query(readFileSync(join(MIGRATIONS, f), 'utf8'));
        await db.query('INSERT INTO schema_migrations (version) VALUES ($1)', [f]);
        await db.query('COMMIT');
        log(`applied ${f}`);
      } catch (e) {
        await db.query('ROLLBACK');
        throw new Error(`Migration ${f} failed: ${(e as Error).message}`);
      }
    }
  } finally {
    await db.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  migrate().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
}
