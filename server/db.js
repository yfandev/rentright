// Database access. PostgreSQL via `pg` when DATABASE_URL is set (production), otherwise an
// embedded PGlite instance running the same SQL (local development and tests).
//
// Every request runs in a transaction that first sets app.user_id, which the row-level
// security policies key on. When the connected role is subject to RLS the database itself
// enforces ownership; the store ALSO filters by user_id on every query, so ownership holds
// even if the role bypasses RLS.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCHEMA = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'db', 'schema.sql'), 'utf8');

const LOCAL_ONLY = `
CREATE TABLE IF NOT EXISTS local_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL,
  pw_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rr_app') THEN CREATE ROLE rr_app NOLOGIN; END IF;
END $$;
GRANT ALL ON ALL TABLES IN SCHEMA public TO rr_app;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO rr_app;
`;

const SET_USER = "SELECT set_config('app.user_id', $1, true)";

export async function createDb(cfg) {
  if (cfg.databaseUrl) {
    const pg = (await import('pg')).default;
    const ssl = cfg.databaseSsl === 'require' ? { rejectUnauthorized: false } : cfg.databaseSsl === 'disable' ? false : undefined;
    const pool = new pg.Pool({ connectionString: cfg.databaseUrl, max: 5, ssl, connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000 });
    const run = async (userId, fn) => {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        if (userId) await c.query(SET_USER, [userId]);
        const r = await fn(c);
        await c.query('COMMIT');
        return r;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    };
    return { kind: 'postgres', withUser: (u, fn) => run(u, fn), system: (fn) => run(null, fn), close: () => pool.end() };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = cfg.pgliteDir; // undefined => in-memory
  if (dir) fs.mkdirSync(dir, { recursive: true });
  const lite = new PGlite(dir);
  await lite.exec(SCHEMA);
  await lite.exec(LOCAL_ONLY);
  return {
    kind: 'pglite',
    // Switch to a non-superuser role so row-level security is really enforced in tests/dev.
    withUser: (userId, fn) => lite.transaction(async (tx) => {
      await tx.query('SET LOCAL ROLE rr_app');
      await tx.query(SET_USER, [userId]);
      return fn(tx);
    }),
    system: (fn) => lite.transaction(fn),
    close: () => lite.close(),
  };
}
