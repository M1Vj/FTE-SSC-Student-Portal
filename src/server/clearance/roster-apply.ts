import "server-only";
import { enterClearanceOperatorRole } from "./operator-transaction";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import type { RosterPlanPool } from "./roster-plan-store";
import { ClearanceAccessError } from "./access";
export type RosterApplyRequest = {
  termId: string;
  requestId: string;
  planId: string;
  digest: string;
};
export type RosterApplyReceipt = {
  status: "applied";
  requestId: string;
  planId: string;
  digest: string;
  revision: number;
  insertedIdentities: number;
  insertedMemberships: number;
  historicalReceipt: true;
};
const text = (s: unknown, n: number): s is string =>
  typeof s === "string" &&
  s.length > 0 &&
  s.length <= n &&
  s === s.trim() &&
  !/[\p{Cc}\p{Cf}]/u.test(s);
function checkSession(s: ExistingClearanceSession | null, actor: string) {
  if (
    !s ||
    !text(actor, 200) ||
    !/^(env|officer):[^\s]{1,190}$/.test(actor) ||
    s.subject !== actor ||
    (actor.startsWith("officer:")
      ? !Number.isSafeInteger(s.officerEpoch) || s.officerEpoch! < 1
      : s.officerEpoch !== undefined)
  )
    throw new ClearanceAccessError(401);
  return { subject: s.subject, officerEpoch: s.officerEpoch };
}
/** Inactive transport. Requires authorized pool plus a separately reviewed explicit
 * officer confirmation route. No caller grants, pool setup, HTTP mount or retry supplied. */
export function createRosterApplyTransport(
  actor: string,
  readSession: () => Promise<ExistingClearanceSession | null>,
  pool: RosterPlanPool,
) {
  async function run(
    original: RosterApplyRequest,
    recovery: boolean,
  ): Promise<RosterApplyReceipt | { status: "unknown"; automaticRetryAllowed: false }> {
    const request = structuredClone(original);
    if (
      !request ||
      Object.keys(request).sort().join(",") !== "digest,planId,requestId,termId" ||
      !text(request.termId, 200) ||
      !text(request.requestId, 128) ||
      typeof request.planId !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(request.planId) ||
      typeof request.digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(request.digest)
    )
      throw new ClearanceAccessError(403);
    const before = checkSession(await readSession(), actor);
    let connection;
    let open = false;
    let commitAttempted = false;
    let discard = false;
    try {
      connection = await pool.connect();
      await connection.query("BEGIN");
      open = true;
      await enterClearanceOperatorRole(connection);
      await connection.query("SET LOCAL statement_timeout = '5s'");
      await connection.query("SET LOCAL lock_timeout = '1s'");
      await connection.query("SELECT set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({
          role: "authenticated",
          sub: actor,
          clearance_subject: actor,
          ...(before.officerEpoch === undefined
            ? {}
            : { clearance_session_epoch: String(before.officerEpoch) }),
        }),
      ]);
      const sql = recovery
        ? "SELECT public.clearance_recover_roster_import($1::text,$2::text,$3::text,$4::uuid,$5::text) AS result"
        : "SELECT public.clearance_apply_roster_plan($1::text,$2::text,$3::text,$4::uuid,$5::text) AS result";
      const response = await connection.query(sql, [
        actor,
        request.termId,
        request.requestId,
        request.planId,
        request.digest,
      ]);
      if (response.rows.length !== 1) throw new Error("Invalid result");
      const result = response.rows[0]?.result as Record<string, unknown>;
      if (!result || typeof result !== "object" || Array.isArray(result))
        throw new Error("Invalid result");
      let output: RosterApplyReceipt | { status: "unknown"; automaticRetryAllowed: false };
      if (recovery && result.status === "unknown" && result.automaticRetryAllowed === false)
        output = { status: "unknown", automaticRetryAllowed: false };
      else {
        if (
          result.status !== "applied" ||
          result.requestId !== request.requestId ||
          result.planId !== request.planId ||
          result.digest !== request.digest ||
          result.historicalReceipt !== true ||
          !Number.isSafeInteger(result.revision) ||
          Number(result.revision) < 1 ||
          !Number.isSafeInteger(result.insertedIdentities) ||
          Number(result.insertedIdentities) < 0 ||
          Number(result.insertedIdentities) > 5000 ||
          !Number.isSafeInteger(result.insertedMemberships) ||
          Number(result.insertedMemberships) < 0 ||
          Number(result.insertedMemberships) > 5000 ||
          Number(result.insertedIdentities) > Number(result.insertedMemberships)
        )
          throw new Error("Mismatched receipt");
        output = {
          status: "applied",
          requestId: request.requestId,
          planId: request.planId,
          digest: request.digest,
          revision: Number(result.revision),
          insertedIdentities: Number(result.insertedIdentities),
          insertedMemberships: Number(result.insertedMemberships),
          historicalReceipt: true,
        };
      }
      const after = checkSession(await readSession(), actor);
      if (after.officerEpoch !== before.officerEpoch) throw new ClearanceAccessError(401);
      commitAttempted = true;
      await connection.query("COMMIT");
      open = false;
      return output;
    } catch {
      discard = commitAttempted || !open;
      if (connection && open) {
        try {
          await connection.query("ROLLBACK");
        } catch {
          discard = true;
        }
      }
      throw new ClearanceAccessError(503);
    } finally {
      if (connection) {
        try {
          connection.release(discard);
        } catch {
          /* No automatic mutation replay. */
        }
      }
    }
  }
  return {
    apply: (request: RosterApplyRequest) => run(request, false),
    recover: (request: RosterApplyRequest) => run(request, true),
  };
}
