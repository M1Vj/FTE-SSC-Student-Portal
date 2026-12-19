import "server-only";
import { Pool, type PoolConfig } from "pg";
import type { ClearanceReadPool } from "./transaction-read-transport";

/** Explicit, server-only approved configuration. Never accepts request input.
 * Construction opens no connection; no credential provisioning is performed. */
export function clearancePoolConfig(connectionString: string, ca?: string): PoolConfig {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw Error("Clearance database configuration invalid.");
  }
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !url.password ||
    url.search ||
    url.hash ||
    !/^\/[A-Za-z0-9_-]+$/.test(url.pathname) ||
    (url.port && (!/^\d+$/.test(url.port) || Number(url.port) < 1 || Number(url.port) > 65535))
  )
    throw Error("Clearance database configuration invalid.");
  const user = decodeURIComponent(url.username);
  if (/^(postgres|supabase_admin|service_role)(\.|$)/i.test(user))
    throw Error("Clearance requires a dedicated least-privilege database login.");
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 5432,
    database: url.pathname.slice(1),
    user,
    password: decodeURIComponent(url.password),
    ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    max: 1,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
    maxLifetimeSeconds: 300,
    statement_timeout: 5000,
    lock_timeout: 1000,
    idle_in_transaction_session_timeout: 10000,
    query_timeout: 10000,
    application_name: "fte-clearance",
    options: "-c search_path=pg_catalog,public",
    client_encoding: "UTF8",
    allowExitOnIdle: true,
  };
}
/** Caller must retain this pool per server process and close during shutdown.
 * Named prepared statements are never used, supporting transaction poolers. */
export function createClearancePostgresPool(
  connectionString: string,
  ca?: string,
): ClearanceReadPool & { close(): Promise<void> } {
  const pool = new Pool(clearancePoolConfig(connectionString, ca));
  // Pool idle errors are consumed without exposing connection strings or secrets.
  pool.on("error", () => {});
  return {
    async connect() {
      const client = await pool.connect();
      let released = false;
      return {
        async query(sql, values) {
          if (released) throw Error("Clearance connection unavailable.");
          const result = await client.query(sql, values ? [...values] : undefined);
          return { rows: result.rows as Record<string, unknown>[] };
        },
        release(discard) {
          if (released) return;
          released = true;
          client.release(discard);
        },
      };
    },
    close: () => pool.end(),
  };
}
