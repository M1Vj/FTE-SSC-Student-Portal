import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { testTempPath } from "../fixtures/temporary-directory";

/**
 * Minimal SQL probe for the LOCAL postgres container (lane LIVE).
 *
 * The container name and Docker socket default to this lane's local stack
 * (colima profile fte-ssc) and can be overridden for other machines:
 * LIVE_PG_CONTAINER and DOCKER_HOST. Throws a clear "local postgres
 * unavailable" error instead of a raw ENOENT when the socket is missing.
 */

function container(): string {
  return process.env.LIVE_PG_CONTAINER ?? "supabase_db_fte-ssc-student-portal";
}

function dockerEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    NODE_ENV: process.env.NODE_ENV ?? "test",
  };
  if (process.env.DOCKER_CONFIG) env.DOCKER_CONFIG = process.env.DOCKER_CONFIG;
  else env.DOCKER_CONFIG = testTempPath("fte-orc/docker-cfg");
  if (process.env.DOCKER_HOST) env.DOCKER_HOST = process.env.DOCKER_HOST;
  else env.DOCKER_HOST = `unix://${join(homedir(), ".colima/fte-ssc/docker.sock")}`;
  return env;
}

/** Run SQL against the LOCAL postgres container. Never touches any remote. */
export function psql(query: string): string {
  try {
    const out = execFileSync(
      "docker",
      [
        "exec",
        container(),
        "psql",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
        "-tA",
        "-q",
        "-c",
        query,
      ],
      { env: dockerEnv(), encoding: "utf8", timeout: 30_000 },
    );
    return out.trim();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/ENOENT|no such file|cannot connect|connection refused|not running/i.test(message)) {
      throw new Error(
        `local postgres unavailable (container ${container()} unreachable). ` +
          `Start the lane's local stack first; overriding LIVE_PG_CONTAINER/DOCKER_HOST is supported. Cause: ${message.slice(0, 200)}`,
      );
    }
    throw error;
  }
}

/** Run SQL that must fail; returns the database error text. */
export function psqlFails(query: string): string {
  try {
    psql(query);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error(`expected SQL to fail, but it succeeded: ${query.slice(0, 160)}`);
}

/** SQL string literal quoting. Identifiers are never interpolated. */
export function literal(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}
