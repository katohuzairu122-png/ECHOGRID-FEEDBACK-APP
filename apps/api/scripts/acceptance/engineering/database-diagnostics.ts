import { Client } from 'pg';
import journal from '../../../drizzle/meta/_journal.json';

export type DatabaseEnv = {
  TECC_DATABASE_DIAGNOSTICS_ENABLED?: string;
  TECC_DIAGNOSTICS_HYPERDRIVE?: { connectionString: string };
  TECC_EXPECTED_DATABASE?: string;
  TECC_EXPECTED_BRANCH?: string;
  TECC_EXPECTED_DIAGNOSTICS_ROLE?: string;
};
type Query = (sql: string) => Promise<{ rows: unknown[] }>;
type Status = 'observed' | 'not-configured' | 'identity-mismatch' | 'unavailable';
const empty = (status: Status) => ({
  status, identity: 'unverified' as const, publicTableCount: null as number | null,
  appliedMigrations: null as number | null, expectedMigrations: journal.entries.length,
  missingMigrations: null as number | null, unexpectedMigrations: null as number | null,
  duplicateMigrationEntries: null as number | null, recoveryReadiness: 'unverified' as const,
});
const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const validName = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,63}$/.test(v);
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const validBranch = (v: unknown): v is string => typeof v === 'string' && /^br-[a-z0-9-]{3,80}$/.test(v);
export const IDENTITY_SQL = "SELECT current_database() AS db, current_user AS role, current_setting('neon.branch_id', true) AS branch, current_setting('transaction_read_only') AS readonly, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolbypassrls, r.rolreplication, pg_has_role(current_user, 'pg_read_all_data', 'MEMBER') AS broadread, pg_has_role(current_user, 'pg_write_all_data', 'MEMBER') AS broadwrite FROM pg_catalog.pg_roles r WHERE r.rolname = current_user";
export const TABLE_COUNT_SQL = "SELECT count(*)::int AS count FROM pg_catalog.pg_tables WHERE schemaname = 'public'";
export const LEDGER_SQL = "SELECT created_at::text AS stamp FROM drizzle.__drizzle_migrations ORDER BY created_at LIMIT 4097";
export async function inspectDatabase(env: DatabaseEnv, query: Query) {
  if (env.TECC_DATABASE_DIAGNOSTICS_ENABLED !== 'true' || !validName(env.TECC_EXPECTED_DATABASE) || !validName(env.TECC_EXPECTED_DIAGNOSTICS_ROLE) || !validBranch(env.TECC_EXPECTED_BRANCH)) return empty('not-configured');
  let began = false;
  try {
    await query('BEGIN READ ONLY');
    began = true;
    await query("SET LOCAL statement_timeout = '3000ms'");
    await query("SET LOCAL lock_timeout = '1000ms'");
    const identity = (await query(IDENTITY_SQL)).rows[0];
    if (!obj(identity) || identity.db !== env.TECC_EXPECTED_DATABASE || identity.role !== env.TECC_EXPECTED_DIAGNOSTICS_ROLE || identity.branch !== env.TECC_EXPECTED_BRANCH || identity.readonly !== 'on' || ['rolsuper','rolcreatedb','rolcreaterole','rolbypassrls','rolreplication','broadread','broadwrite'].some((flag) => identity[flag] !== false)) return empty('identity-mismatch');
    const table = (await query(TABLE_COUNT_SQL)).rows[0];
    const rows = (await query(LEDGER_SQL)).rows;
    if (!obj(table) || !count(table.count) || rows.length > 4096) return empty('unavailable');
    const applied = new Set<number>();
    for (const row of rows) {
      if (!obj(row) || typeof row.stamp !== 'string' || !/^\d{1,16}$/.test(row.stamp) || !Number.isSafeInteger(Number(row.stamp))) return empty('unavailable');
      applied.add(Number(row.stamp));
    }
    const expected = new Set(journal.entries.map((entry) => entry.when));
    return {
      status: 'observed' as const, identity: 'matched' as const,
      publicTableCount: table.count, appliedMigrations: rows.length, expectedMigrations: expected.size,
      missingMigrations: [...expected].filter((stamp) => !applied.has(stamp)).length,
      unexpectedMigrations: [...applied].filter((stamp) => !expected.has(stamp)).length,
      duplicateMigrationEntries: rows.length - applied.size, recoveryReadiness: 'unverified' as const,
    };
  } catch {
    return empty('unavailable');
  } finally {
    if (began) await query('ROLLBACK').catch(() => undefined);
  }
}

/** Separate, narrowly scoped Hyperdrive binding only; never fall back to runtime DB credentials. */
export async function readDatabase(env: DatabaseEnv) {
  if (env.TECC_DATABASE_DIAGNOSTICS_ENABLED !== 'true' || !env.TECC_DIAGNOSTICS_HYPERDRIVE?.connectionString || !validName(env.TECC_EXPECTED_DATABASE) || !validName(env.TECC_EXPECTED_DIAGNOSTICS_ROLE) || !validBranch(env.TECC_EXPECTED_BRANCH)) return empty('not-configured');
  const client = new Client({ connectionString: env.TECC_DIAGNOSTICS_HYPERDRIVE.connectionString, connectionTimeoutMillis: 4000, query_timeout: 4000 });
  try {
    await client.connect();
    return await inspectDatabase(env, (sql) => client.query(sql));
  } catch {
    return empty('unavailable');
  } finally {
    await client.end().catch(() => undefined);
  }
}
