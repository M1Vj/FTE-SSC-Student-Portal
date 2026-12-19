import "server-only";
import { ClearanceAccessError } from "./access";
import {
  bindExistingSessionScopedRpc,
  bindExistingSessionRecoveryRpc,
  type ExistingClearanceSession,
  type ClearanceSessionAssertion,
} from "./session-rpc-binding";

/** An existing, explicitly authorized server-side pool. This module neither
 * creates a connection nor provisions credentials, membership or RPC grants. */
export type ClearanceReadConnection = {
  query(sql: string, values?: readonly unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  /** Must destroy, never recycle, the connection when discard is true. */
  release(discard: boolean): void;
};
export type ClearanceReadPool = { connect(): Promise<ClearanceReadConnection> };

/** Inactive direct-SQL alternative to issuing per-officer JWTs. Only returned
 * session-bound read capabilities are exposed; callers cannot supply claims,
 * arbitrary SQL or mutation RPC names. No route installs this transport.
 * Each checkout must be exclusive and idle, as for a normal database pool. */
export function createTransactionClearanceReads(
  subject: string,
  readSession: () => Promise<ExistingClearanceSession | null>,
  pool: ClearanceReadPool,
) {
  async function read(
    sql: string,
    values: readonly unknown[],
    assertion: ClearanceSessionAssertion,
  ): Promise<unknown> {
    let connection: ClearanceReadConnection | undefined;
    let transactionOpen = false;
    let discard = false;
    let failed = false;
    let output: unknown;
    try {
      connection = await pool.connect();
      // Role reduction is mandatory: never execute the SECURITY DEFINER RPC as
      // a privileged connection owner to evade its deliberately revoked grants.
      await connection.query("BEGIN READ ONLY");
      transactionOpen = true;
      await connection.query("SET LOCAL ROLE authenticated");
      await connection.query("SET LOCAL statement_timeout = '5s'");
      await connection.query("SET LOCAL lock_timeout = '1s'");
      await connection.query("SELECT set_config('request.jwt.claims', $1, true)", [
        JSON.stringify(assertion),
      ]);
      const result = await connection.query(sql, values);
      if (
        result.rows.length !== 1 ||
        !Object.hasOwn(result.rows[0], "result") ||
        result.rows[0].result === undefined ||
        result.rows[0].result === null
      )
        throw new Error("Invalid clearance response");
      // Snapshot results before returning the connection to its pool.
      output = structuredClone(result.rows[0].result);
      await connection.query("COMMIT");
      transactionOpen = false;
    } catch {
      // A failed BEGIN can leave connection state unknown too. Destroy unless a
      // known open transaction was successfully rolled back.
      discard = !transactionOpen;
      if (connection && transactionOpen) {
        try {
          await connection.query("ROLLBACK");
        } catch {
          discard = true;
        }
      }
      // Never expose SQL, connection errors, claims or source data to callers.
      failed = true;
    }
    {
      try {
        connection?.release(discard);
      } catch {
        failed = true;
      }
    }
    if (failed) throw new ClearanceAccessError(503);
    return output;
  }
  return {
    source: bindExistingSessionScopedRpc(subject, {
      readSession,
      execute: (request, assertion) =>
        read(
          "SELECT public.clearance_read_scoped_source($1::uuid,$2::text,$3::text,$4::text,$5::uuid) AS result",
          [
            request.p_case,
            request.p_actor,
            request.p_term,
            request.p_requirement,
            request.p_source,
          ],
          assertion,
        ),
    }),
    recovery: bindExistingSessionRecoveryRpc(subject, {
      readSession,
      execute: (request, assertion) =>
        read(
          "SELECT public.clearance_recover_request($1::uuid,$2::text,$3::text,$4::text,$5::bigint) AS result",
          [
            request.p_case,
            request.p_actor,
            request.p_request,
            request.p_digest,
            request.p_expected_version,
          ],
          assertion,
        ),
    }),
  };
}
