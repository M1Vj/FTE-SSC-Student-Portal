import "server-only";
import { enterClearanceOperatorRole } from "./operator-transaction";
import { createHash } from "node:crypto";
/** Already authorized exclusive transaction connection; release(true) must destroy it. */
export type RosterPlanPool = {
  connect(): Promise<{
    query(sql: string, values?: readonly unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
    release(discard: boolean): void;
  }>;
};
import type { ExistingClearanceSession } from "./session-rpc-binding";
import { snapshotIssuedRosterPlan, type ImportPlan } from "./roster-import-plan";
import { ClearanceAccessError } from "./access";
import { snapshotIssuedRosterPreview, type previewScopedRoster } from "./roster-preview";

type Preview = Awaited<ReturnType<typeof previewScopedRoster>>;
const valid = (s: unknown, limit: number): s is string =>
  typeof s === "string" &&
  s.length > 0 &&
  s.length <= limit &&
  s === s.trim() &&
  !/[\p{Cc}\p{Cf}]/u.test(s);
function session(value: ExistingClearanceSession | null, actor: string) {
  if (
    !value ||
    value.subject !== actor ||
    !/^(env|officer):[^\s]{1,190}$/.test(actor) ||
    !valid(actor, 200) ||
    (actor.startsWith("officer:")
      ? !Number.isSafeInteger(value.officerEpoch) || value.officerEpoch! < 1
      : value.officerEpoch !== undefined)
  )
    throw new ClearanceAccessError(401);
  return { subject: value.subject, officerEpoch: value.officerEpoch };
}
/** Inactive draft storage only. An authorized existing exclusive pool is required.
 * No credentials, grants, migration application or student imports are supplied. */
export function createRosterPlanStore(
  actor: string,
  readSession: () => Promise<ExistingClearanceSession | null>,
  pool: RosterPlanPool,
) {
  async function execute(termId: string, requestId: string, payload?: string) {
    if (!valid(termId, 200) || !valid(requestId, 128)) throw new ClearanceAccessError(403);
    const before = session(await readSession(), actor);
    let connection;
    let open = false;
    let commitAttempted = false;
    let discarded = false;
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
      const args = [actor, termId, requestId];
      const sql =
        payload === undefined
          ? "SELECT public.clearance_recover_roster_plan($1::text,$2::text,$3::text) AS result"
          : "SELECT public.clearance_stage_roster_plan($1::text,$2::text,$3::text,$4::text,$5::text) AS result";
      if (payload !== undefined)
        args.push(payload, createHash("sha256").update(payload).digest("hex"));
      const result = await connection.query(sql, args);
      if (
        result.rows.length !== 1 ||
        !result.rows[0]?.result ||
        typeof result.rows[0].result !== "object"
      )
        throw new Error("Invalid response");
      const value = result.rows[0].result as Record<string, unknown>;
      if (Array.isArray(value)) throw new Error("Invalid receipt");
      let output: Record<string, unknown>;
      if (payload === undefined && (value.status === "not_found" || value.status === "expired")) {
        if (value.automaticRetryAllowed !== false) throw new Error("Invalid recovery");
        output = { status: value.status, automaticRetryAllowed: false };
      } else {
        if (
          value.mode !== "draft_only" ||
          typeof value.planId !== "string" ||
          !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value.planId) ||
          typeof value.digest !== "string" ||
          !/^[a-f0-9]{64}$/.test(value.digest) ||
          typeof value.expiresAt !== "string" ||
          !Number.isFinite(Date.parse(value.expiresAt)) ||
          Date.parse(value.expiresAt) <= Date.now()
        )
          throw new Error("Invalid draft receipt");
        output = {
          mode: "draft_only",
          planId: value.planId,
          digest: value.digest,
          expiresAt: value.expiresAt,
        };
        if (payload !== undefined) {
          if (value.digest !== createHash("sha256").update(payload).digest("hex"))
            throw new Error("Mismatched receipt");
        } else {
          if (
            value.status !== "stored" ||
            value.automaticRetryAllowed !== false ||
            typeof value.payloadText !== "string" ||
            Buffer.byteLength(value.payloadText, "utf8") > 2097152 ||
            createHash("sha256").update(value.payloadText).digest("hex") !== value.digest
          )
            throw new Error("Invalid recovery receipt");
          const document = JSON.parse(value.payloadText);
          if (
            document.mode !== "draft_only" ||
            document.actor !== actor ||
            document.termId !== termId ||
            document.requestId !== requestId
          )
            throw new Error("Mismatched recovery scope");
          output = {
            ...output,
            status: "stored",
            payloadText: value.payloadText,
            automaticRetryAllowed: false,
          };
        }
      }
      const after = session(await readSession(), actor);
      if (after.officerEpoch !== before.officerEpoch) throw new ClearanceAccessError(401);
      commitAttempted = true;
      await connection.query("COMMIT");
      open = false;
      return output;
    } catch {
      discarded = commitAttempted || !open;
      if (connection && open) {
        try {
          await connection.query("ROLLBACK");
        } catch {
          discarded = true;
        }
      }
      // Uncertain COMMIT outcomes must be recovered by original request ID; never retry here.
      throw new ClearanceAccessError(503);
    } finally {
      if (connection) {
        try {
          connection.release(discarded);
        } catch {
          /* Connection lifecycle failure must not trigger a second stage call. */
        }
      }
    }
  }
  return {
    async stage(requestId: string, candidate: ImportPlan, preview: Preview) {
      const plan = snapshotIssuedRosterPlan(candidate);
      preview = snapshotIssuedRosterPreview(preview);
      if (
        JSON.stringify(plan.retainedRows) !==
        JSON.stringify(
          preview.reviewed.map((row) => ({ studentId: row.input.studentId, name: row.input.name })),
        )
      )
        throw new ClearanceAccessError(403);
      if (
        plan.actor !== actor ||
        plan.termId !== preview.termId ||
        plan.sourceDigest !== preview.sourceDigest ||
        preview.mode !== "preview_only" ||
        preview.unresolvedCount !== 0 ||
        preview.decisions.some((d) => d.actor !== actor)
      )
        throw new ClearanceAccessError(403);
      const payload = JSON.stringify({
        mode: "draft_only",
        actor,
        termId: plan.termId,
        requestId,
        plan,
        sourceAudit: {
          sourceDigest: preview.sourceDigest,
          directoryRevision: preview.directoryRevision,
          originalRows: preview.baseline,
          decisions: preview.decisions,
          excludedRows: preview.excludedRows,
          retainedRows: preview.reviewed,
        },
      });
      if (Buffer.byteLength(payload, "utf8") > 2097152) throw new ClearanceAccessError(403);
      return execute(plan.termId, requestId, payload);
    },
    recover(termId: string, requestId: string) {
      return execute(termId, requestId);
    },
  };
}
