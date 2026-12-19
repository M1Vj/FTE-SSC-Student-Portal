import "server-only";
import { enterClearanceOperatorRole } from "./operator-transaction";
import { ClearanceAccessError } from "./access";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import type { RosterPlanPool } from "./roster-plan-store";
import type { RosterRecoveryJournal, RosterRecoveryRecord } from "./roster-recovery-record";
/** Inactive private transactional adapter; caller must supply an authorized pool.
 * No credentials, grants or migration execution. Never retries uncertain commits. */
export function createRosterJournalStore(
  actor: string,
  scope: string,
  readSession: () => Promise<ExistingClearanceSession | null>,
  pool: RosterPlanPool,
): RosterRecoveryJournal {
  async function run(op: "insert" | "claim" | "read" | "list", data: unknown) {
    const frozen = JSON.stringify(data);
    if (Buffer.byteLength(frozen, "utf8") > 8192 || !/^[A-Za-z0-9_-]{8,200}$/.test(scope))
      throw new ClearanceAccessError(403);
    const before = await readSession();
    if (
      !before ||
      before.subject !== actor ||
      !/^(env|officer):[^\s]{1,190}$/.test(actor) ||
      (actor.startsWith("officer:")
        ? !Number.isSafeInteger(before.officerEpoch) || before.officerEpoch! < 1
        : before.officerEpoch !== undefined)
    )
      throw new ClearanceAccessError(401);
    const epoch = before.officerEpoch;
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
          clearance_recovery_scope: scope,
          ...(epoch === undefined ? {} : { clearance_session_epoch: String(epoch) }),
        }),
      ]);
      const response = await connection.query(
        "SELECT public.clearance_roster_journal($1::text,$2::text,$3::bigint,$4::text,$5::jsonb) AS result",
        [actor, scope, epoch ?? null, op, frozen],
      );
      if (response.rows.length !== 1) throw Error("Invalid journal response");
      const result = response.rows[0].result;
      if (
        op === "insert"
          ? result !== true
          : op === "claim"
            ? typeof result !== "boolean"
            : op === "list"
              ? !Array.isArray(result) || result.length > 20
              : result !== null && (typeof result !== "object" || Array.isArray(result))
      )
        throw Error("Invalid journal response");
      if (op === "read" && result !== null) {
        validate(result, epoch);
        if (result.handle !== (JSON.parse(frozen) as { handle: string }).handle)
          throw Error("Mismatched record");
      }
      if (op === "list") {
        const page = JSON.parse(frozen) as { limit: number; after: string | null };
        if ((result as unknown[]).length > page.limit) throw Error("Invalid page");
        let last = page.after;
        for (const row of result as unknown[]) {
          validate(row, epoch);
          if (last !== null && row.handle <= last) throw Error("Invalid cursor order");
          last = row.handle;
        }
      }
      const after = await readSession();
      if (!after || after.subject !== actor || after.officerEpoch !== epoch)
        throw Error("Session changed");
      commitAttempted = true;
      await connection.query("COMMIT");
      open = false;
      return structuredClone(result);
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
          /* Never retry. */
        }
      }
    }
  }
  function validate(
    value: unknown,
    epoch: number | undefined,
  ): asserts value is RosterRecoveryRecord {
    const r = value as RosterRecoveryRecord;
    const uuid = (s: unknown) =>
      typeof s === "string" &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s);
    if (
      !r ||
      Object.keys(r).sort().join(",") !==
        "actor,application,applicationId,epoch,handle,sessionScope,stageId,termId" ||
      r.actor !== actor ||
      r.sessionScope !== scope ||
      r.epoch !== (epoch ?? null) ||
      !uuid(r.handle) ||
      !uuid(r.stageId) ||
      !uuid(r.applicationId) ||
      typeof r.termId !== "string" ||
      !r.termId ||
      r.termId.length > 200
    )
      throw Error("Invalid record");
    if (
      r.application !== null &&
      (!r.application ||
        Object.keys(r.application).sort().join(",") !== "digest,planId,requestId,termId" ||
        r.application.termId !== r.termId ||
        r.application.requestId !== r.applicationId ||
        !uuid(r.application.planId) ||
        !/^[a-f0-9]{64}$/.test(r.application.digest))
    )
      throw Error("Invalid claim");
  }
  return {
    async insert(record) {
      if (record.actor !== actor || record.sessionScope !== scope)
        throw new ClearanceAccessError(403);
      await run("insert", record);
    },
    async claimApplication(record, request) {
      if (record.actor !== actor || record.sessionScope !== scope)
        throw new ClearanceAccessError(403);
      return (await run("claim", { handle: record.handle, record, request })) as boolean;
    },
    async read(who, sessionScope, handle) {
      if (who !== actor || sessionScope !== scope) throw new ClearanceAccessError(403);
      return (await run("read", { handle })) as RosterRecoveryRecord | null;
    },
    async list(who, sessionScope, limit, after) {
      if (
        who !== actor ||
        sessionScope !== scope ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 20
      )
        throw new ClearanceAccessError(403);
      return (await run("list", { limit, after: after ?? null })) as RosterRecoveryRecord[];
    },
  };
}
