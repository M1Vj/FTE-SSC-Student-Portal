import "server-only";
import { clearanceSessionEpoch, operatorSessionClaims } from "./operator-principal";
import { ClearanceAccessError } from "./access";
import { enterClearanceRuntimeRole } from "./runtime-acl";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import type { ClearanceReadConnection, ClearanceReadPool } from "./transaction-read-transport";

export const displayCaseSql =
  "SELECT public.clearance_read_atomic_case($1::uuid,$2::text) AS result";
export const displayContextSql =
  "SELECT public.clearance_read_officer_context($1::text,$2::text,$3::text,$4::bigint,$5::text,$6::uuid,$7::uuid) AS result";
export const displaySourceSql =
  "SELECT public.clearance_read_scoped_source($1::uuid,$2::text,$3::text,$4::text,$5::uuid) AS result";

/** One bounded display operation, not a request/process cache or mutation capability.
 * read_atomic_case verifies the epoch/grant and holds account, grant, approved
 * configuration, roster and source locks plus the case row until COMMIT. Only
 * after that RPC succeeds may repeated reads reuse its locked values/session.
 * READ COMMITTED by itself would NOT make this reuse safe. */
export function createClearanceDisplaySnapshot(
  scope: { termId: string; templateId: string; templateRevision: number },
  pool: ClearanceReadPool,
  freshIdentity: () => Promise<ExistingClearanceSession>,
) {
  let active:
    | {
        connection: ClearanceReadConnection;
        session: ExistingClearanceSession;
        ids: Set<string>;
        caseId?: string;
        locked: boolean;
        failed: boolean;
        deadline: number;
        results: Map<string, unknown>;
      }
    | undefined;
  const demand = () => {
    if (!active || active.failed || Date.now() >= active.deadline)
      throw new ClearanceAccessError(503);
    return active;
  };
  const read = async (sql: string, values: readonly unknown[], actor?: string) => {
    const state = demand();
    if (!state.caseId || actor !== state.session.subject) throw new ClearanceAccessError(403);
    // Only these fixed read RPCs may participate. Fence prepare, resolution,
    // recovery and commit never share this transaction or its retained values.
    if (sql === displayCaseSql) {
      if (values[0] !== state.caseId || values[1] !== actor) throw new ClearanceAccessError(403);
    } else if (sql === displayContextSql) {
      if (
        !state.locked ||
        values[0] !== actor ||
        values[1] !== scope.termId ||
        values[2] !== scope.templateId ||
        values[3] !== scope.templateRevision ||
        !["inputs", "student", "grants"].includes(String(values[4])) ||
        values[5] !== (values[4] === "grants" ? null : state.caseId) ||
        values[6] !== null
      )
        throw new ClearanceAccessError(403);
    } else if (sql === displaySourceSql) {
      if (
        !state.locked ||
        values[0] !== state.caseId ||
        values[1] !== actor ||
        values[2] !== scope.termId
      )
        throw new ClearanceAccessError(403);
    } else throw new ClearanceAccessError(403);
    const key = JSON.stringify([sql, values]);
    if (state.results.has(key)) return structuredClone(state.results.get(key));
    // The evidence loader intentionally represents failed sources as unknown.
    // Isolate their SQL failures without releasing the preceding case locks.
    const source = sql === displaySourceSql;
    let savepoint = false;
    try {
      if (source) {
        await state.connection.query("SAVEPOINT clearance_display_source");
        savepoint = true;
      }
      const result = await state.connection.query(sql, values);
      if (result.rows.length !== 1 || result.rows[0].result == null)
        throw new ClearanceAccessError(503);
      const output = structuredClone(result.rows[0].result);
      if (source) {
        await state.connection.query("RELEASE SAVEPOINT clearance_display_source");
        savepoint = false;
      }
      if (sql === displayCaseSql) state.locked = true;
      // Source payloads can contain many rows and are consumed once. Retain
      // only the bounded case/context envelopes needed by repeated checks.
      if (!source) state.results.set(key, output);
      return source ? output : structuredClone(output);
    } catch (error) {
      state.results.clear();
      if (source) {
        if (savepoint) {
          try {
            await state.connection.query("ROLLBACK TO SAVEPOINT clearance_display_source");
            await state.connection.query("RELEASE SAVEPOINT clearance_display_source");
          } catch {
            state.failed = true;
          }
        } else state.failed = true;
      }
      throw error instanceof ClearanceAccessError ? error : new ClearanceAccessError(503);
    }
  };
  return {
    isActive: () => active !== undefined,
    currentCaseId: () => demand().caseId,
    lockedSession: () => {
      if (!active?.locked) return undefined;
      return structuredClone(demand().session);
    },
    read,
    withDisplayCase: async <T>(caseId: string, work: () => Promise<T>): Promise<T> => {
      if (!active) return work();
      const state = demand();
      if (state.caseId || state.ids.values().next().value !== caseId)
        throw new ClearanceAccessError(403);
      state.ids.delete(caseId);
      const wasLocked = state.locked;
      state.caseId = caseId;
      state.results.clear();
      let savepoint = false;
      try {
        await state.connection.query("SAVEPOINT clearance_display_case");
        savepoint = true;
        const result = await work();
        demand();
        await state.connection.query("RELEASE SAVEPOINT clearance_display_case");
        savepoint = false;
        return result;
      } catch (error) {
        state.results.clear();
        if (savepoint && !state.failed) {
          try {
            await state.connection.query("ROLLBACK TO SAVEPOINT clearance_display_case");
            await state.connection.query("RELEASE SAVEPOINT clearance_display_case");
            state.locked = wasLocked;
          } catch {
            state.failed = true;
          }
        } else state.failed = true;
        throw error instanceof ClearanceAccessError ? error : new ClearanceAccessError(503);
      } finally {
        state.results.clear();
        state.caseId = undefined;
      }
    },
    withDisplaySnapshot: async <T>(ids: readonly string[], work: () => Promise<T>): Promise<T> => {
      if (
        active ||
        !Array.isArray(ids) ||
        !ids.length ||
        ids.length > 5 ||
        ids.some(
          (id, index) =>
            !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id) ||
            (index > 0 && id <= ids[index - 1]),
        )
      )
        throw new ClearanceAccessError(403);
      const session = await freshIdentity();
      const checkIdentity = async () => {
        const current = await freshIdentity();
        if (
          current.subject !== session.subject ||
          clearanceSessionEpoch(current) !== clearanceSessionEpoch(session)
        )
          throw new ClearanceAccessError(401);
      };
      let connection: ClearanceReadConnection | undefined;
      let begun = false,
        commitAttempted = false,
        discard = false;
      let output: T | undefined;
      let failure: unknown;
      try {
        connection = await pool.connect();
        await connection.query("BEGIN");
        begun = true;
        await enterClearanceRuntimeRole(connection);
        await connection.query("SET LOCAL statement_timeout = '5s'");
        await connection.query("SET LOCAL lock_timeout = '1s'");
        await connection.query("SELECT set_config('request.jwt.claims', $1, true)", [
          JSON.stringify(operatorSessionClaims(session, scope.termId)),
        ]);
        active = {
          connection,
          session,
          ids: new Set(ids),
          locked: false,
          failed: false,
          deadline: Date.now() + 5000,
          results: new Map(),
        };
        output = await work();
        demand();
        // Never use the pinned session for either boundary. SQL locks prevent a
        // committed revocation during the work; the post-COMMIT read catches one
        // that wins immediately after lock release before data is returned.
        await checkIdentity();
        demand();
        active = undefined;
        commitAttempted = true;
        await connection.query("COMMIT");
        begun = false;
        await checkIdentity();
      } catch (error) {
        discard = !begun || commitAttempted;
        if (connection && begun && !commitAttempted) {
          try {
            await connection.query("ROLLBACK");
          } catch {
            discard = true;
          }
        }
        failure = error instanceof ClearanceAccessError ? error : new ClearanceAccessError(503);
      } finally {
        active?.results.clear();
        active = undefined;
        try {
          connection?.release(discard);
        } catch {
          failure = new ClearanceAccessError(503);
        }
      }
      if (failure) throw failure;
      return output as T;
    },
  };
}
