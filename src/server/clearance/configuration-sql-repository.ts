import "server-only";
import { enterClearanceOperatorRole } from "./operator-transaction";
import { canonicalClearanceJson } from "./canonical-json";
import type { ConfigurationRepository, ConfigurationState } from "./configuration-store";
import type { RosterPlanPool } from "./roster-plan-store";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import { ClearanceAccessError } from "./access";
import {
  checkedConfigurationSession,
  clearanceSessionEpoch,
  operatorSessionClaims,
} from "./operator-principal";
/** Inactive fixed-RPC adapter; requires an already authorized dedicated pool.
 * No credentials or grants supplied. Unknown COMMIT outcomes require read recovery.
 * SQL holds account/grant share locks until commit; env session revocation is local only. */
export function createConfigurationSqlRepository(
  actor: string,
  session: () => Promise<ExistingClearanceSession | null>,
  pool: RosterPlanPool,
  prepareContext?: (
    connection: import("./transaction-read-transport").ClearanceReadConnection,
  ) => Promise<void>,
): ConfigurationRepository {
  async function identity() {
    const s = checkedConfigurationSession(await session());
    if (s.subject !== actor) throw new ClearanceAccessError(401);
    return s;
  }
  return {
    async transaction(key, work) {
      const scope = structuredClone(key);
      const before = await identity();
      const connection = await pool.connect();
      let begun = false;
      let commitAttempted = false;
      try {
        await connection.query("BEGIN");
        begun = true;
        await enterClearanceOperatorRole(connection);
        await connection.query("SET LOCAL statement_timeout = '5s'");
        await connection.query("SET LOCAL lock_timeout = '1s'");
        await connection.query("SELECT set_config('request.jwt.claims', $1, true)", [
          JSON.stringify(operatorSessionClaims(before, scope.termId)),
        ]);
        await prepareContext?.(connection);
        const args = [actor, scope.termId, scope.templateId];
        const loaded = await connection.query(
          "SELECT public.clearance_configuration_lock($1::text,$2::text,$3::text) AS result",
          args,
        );
        const record = loaded.rows[0]?.result as
          | { generation: number; state: ConfigurationState }
          | undefined;
        if (
          !record ||
          !Number.isSafeInteger(record.generation) ||
          record.generation < 0 ||
          !record.state ||
          !Array.isArray(record.state.versions) ||
          !Array.isArray(record.state.approvals) ||
          !Array.isArray(record.state.audit)
        )
          throw new Error("Configuration storage response unavailable.");
        const state = structuredClone(record.state);
        const original = JSON.stringify(state);
        const result = await work(state);
        const after = await identity();
        if (clearanceSessionEpoch(after) !== clearanceSessionEpoch(before))
          throw new ClearanceAccessError(401);
        if (JSON.stringify(state) !== original) {
          const action = state.audit.at(-1)?.action;
          const payload =
            action === "stage"
              ? canonicalClearanceJson(state.versions.at(-1)?.draft)
              : action === "approve"
                ? canonicalClearanceJson(state.approvals.at(-1)?.template)
                : null;
          const saved = await connection.query(
            "SELECT public.clearance_configuration_save($1::text,$2::text,$3::text,$4::bigint,$5::jsonb,$6::text) AS result",
            [...args, record.generation, JSON.stringify(state), payload],
          );
          if (Number(saved.rows[0]?.result) !== record.generation + 1)
            throw new Error("Configuration storage acknowledgement unavailable.");
        }
        const final = await identity();
        if (clearanceSessionEpoch(final) !== clearanceSessionEpoch(before))
          throw new ClearanceAccessError(401);
        commitAttempted = true;
        await connection.query("COMMIT");
        begun = false;
        return structuredClone(result);
      } catch (error) {
        if (begun && !commitAttempted) {
          try {
            await connection.query("ROLLBACK");
          } catch {
            /* destroy uncertain connection below */
          }
        }
        if (commitAttempted)
          throw new Error(
            "Configuration commit outcome unknown; read current version before any retry.",
          );
        throw error;
      } finally {
        connection.release(true);
      }
    },
  };
}
