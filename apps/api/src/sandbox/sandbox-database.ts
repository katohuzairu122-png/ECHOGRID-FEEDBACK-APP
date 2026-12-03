/**
 * CONT-21 — sandbox database isolation guard (pure; no I/O, clock, environment or random).
 *
 * The Owner's CCP-D14 ruling: sandbox work runs on a DISPOSABLE LOCAL database, never on a shared one. This is the single decision point for "may a sandbox run use this
 * connection string?". It is deliberately strict and fails closed:
 *  - the host must be loopback (localhost, 127.0.0.0/8, ::1) or a local unix-socket directory; any other host (managed Postgres, Hyperdrive, a LAN address) is refused;
 *  - the database name must start with `sandbox_` so a shared database that happens to live on localhost is not mistaken for a disposable one;
 *  - a password is never echoed: the result carries host, port and database only.
 */
export class SandboxDatabaseRefusal extends Error {
  constructor(readonly reason: 'unparseable' | 'not_postgres' | 'host_not_loopback' | 'database_not_sandbox_prefixed' | 'database_name_invalid', message: string) {
    super(message);
    this.name = 'SandboxDatabaseRefusal';
  }
}

export const SANDBOX_DB_PREFIX = 'sandbox_';
const DB_NAME = /^sandbox_[a-z0-9_]{1,50}$/;
const LOOPBACK_V4 = /^127(?:\.\d{1,3}){3}$/;

export interface DisposableTarget { readonly host: string; readonly port: number; readonly database: string }

export function assertDisposableDatabaseUrl(url: string): DisposableTarget {
  let u: URL;
  try { u = new URL(url); } catch { throw new SandboxDatabaseRefusal('unparseable', 'The connection string is not a valid URL.'); }
  if (u.protocol !== 'postgres:' && u.protocol !== 'postgresql:') throw new SandboxDatabaseRefusal('not_postgres', 'Only a postgres:// connection string is accepted.');
  const host = decodeURIComponent(u.hostname).replace(/^\[|\]$/g, '').toLowerCase();
  const isUnixSocket = host.startsWith('/');
  if (!(host === 'localhost' || host === '::1' || LOOPBACK_V4.test(host) || isUnixSocket)) {
    throw new SandboxDatabaseRefusal('host_not_loopback', 'A sandbox may only use a local database on this machine; this host is not loopback.');
  }
  const database = decodeURIComponent(u.pathname.replace(/^\//, ''));
  if (!database.startsWith(SANDBOX_DB_PREFIX)) throw new SandboxDatabaseRefusal('database_not_sandbox_prefixed', `A sandbox database name must start with "${SANDBOX_DB_PREFIX}".`);
  if (!DB_NAME.test(database)) throw new SandboxDatabaseRefusal('database_name_invalid', 'A sandbox database name is lowercase letters, digits and underscores only.');
  return { host, port: u.port ? Number(u.port) : 5432, database };
}

/** True when the connection string is an acceptable disposable sandbox target. Never throws. */
export function isDisposableDatabaseUrl(url: string): boolean {
  try { assertDisposableDatabaseUrl(url); return true; } catch { return false; }
}
