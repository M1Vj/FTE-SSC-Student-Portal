import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { ClearanceAccessError } from "./access";
import { checkedOperatorSession, clearanceSessionEpoch } from "./operator-principal";
import {
  previewScopedRoster,
  RosterPreviewError,
  type RosterPreviewDependencies,
  type RosterPreviewInput,
} from "./roster-preview";
import { preparePlan, type Attestation, type Snapshot } from "./roster-import-plan";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import type { ClearanceReadConnection, ClearanceReadPool } from "./transaction-read-transport";
import { withClearanceOperatorTransaction } from "./operator-transaction";
import type { RosterRecoveryRecord } from "./roster-recovery-record";
import type { RosterApplyRequest } from "./roster-apply";

const uuid = (s: unknown): s is string =>
  typeof s === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(s);
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, fields: string[]) =>
  Object.keys(v).sort().join() === fields.sort().join();
type Review = {
  status: "review";
  handle: string;
  digest: string;
  expiresAt: string;
  rows: { sourceRow: number; studentId: string; name: string }[];
  newIdentities: number;
  newMemberships: number;
  journal: RosterRecoveryRecord;
  request: RosterApplyRequest;
};
/** Request-scoped operator service. Confirmation handles are stored in scoped SQL. */
export function createRosterSetup(deps: {
  actor: string;
  termId: string;
  sessionScope: string;
  pool: ClearanceReadPool;
  readSession(): Promise<ExistingClearanceSession | null>;
  preview: Omit<RosterPreviewDependencies, "authenticatedSubject">;
  readSnapshot(actor: string, termId: string, studentIds: readonly string[]): Promise<Snapshot>;
  initialEpoch?: number;
  resolveUnscopedIdentities?: true;
}) {
  let requestEpoch: number | undefined = deps.initialEpoch;
  async function session() {
    const s = checkedOperatorSession(await deps.readSession());
    if (s.subject !== deps.actor) throw new ClearanceAccessError(401);
    const epoch = clearanceSessionEpoch(s);
    if (requestEpoch !== undefined && requestEpoch !== epoch) throw new ClearanceAccessError(401);
    requestEpoch = epoch;
    return s;
  }
  async function transaction<T>(work: (c: ClearanceReadConnection) => Promise<T>) {
    return withClearanceOperatorTransaction(
      deps.pool,
      session,
      { actor: deps.actor, termId: deps.termId, sessionScope: deps.sessionScope },
      work,
    );
  }
  async function queryOn(c: ClearanceReadConnection, sql: string, values: readonly unknown[]) {
    const r = await c.query(sql, values);
    if (r.rows.length !== 1 || !Object.hasOwn(r.rows[0], "result"))
      throw new ClearanceAccessError(503);
    return structuredClone(r.rows[0].result);
  }
  const query = (sql: string, values: readonly unknown[]) =>
    transaction((c) => queryOn(c, sql, values));
  function checked(
    value: unknown,
    handle: string,
    epoch: number,
  ): Review | Record<string, unknown> {
    if (!object(value)) throw new ClearanceAccessError(503);
    if (
      ["unknown", "expired"].includes(String(value.status)) &&
      exact(value, ["status", "automaticRetryAllowed"]) &&
      value.automaticRetryAllowed === false
    )
      return value;
    if (
      ["pending", "applied"].includes(String(value.status)) &&
      exact(value, ["status", "handle", "receipt", "automaticRetryAllowed"]) &&
      value.handle === handle &&
      value.automaticRetryAllowed === false &&
      object(value.receipt)
    ) {
      const r = value.receipt;
      if (
        value.status === "pending" &&
        exact(r, ["status", "automaticRetryAllowed"]) &&
        r.status === "unknown" &&
        r.automaticRetryAllowed === false
      )
        return value;
      if (
        value.status === "applied" &&
        exact(r, [
          "status",
          "requestId",
          "planId",
          "digest",
          "revision",
          "insertedIdentities",
          "insertedMemberships",
          "historicalReceipt",
        ]) &&
        r.status === "applied" &&
        uuid(r.requestId) &&
        uuid(r.planId) &&
        typeof r.digest === "string" &&
        /^[a-f0-9]{64}$/.test(r.digest) &&
        [r.revision, r.insertedIdentities, r.insertedMemberships].every(
          (x) => Number.isSafeInteger(x) && (x as number) >= 0,
        ) &&
        r.historicalReceipt === true
      )
        return value;
    }
    if (
      !exact(value, [
        "status",
        "handle",
        "digest",
        "expiresAt",
        "rows",
        "newIdentities",
        "newMemberships",
        "journal",
        "request",
      ]) ||
      value.status !== "review" ||
      value.handle !== handle ||
      typeof value.digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(value.digest) ||
      typeof value.expiresAt !== "string" ||
      !Number.isFinite(Date.parse(value.expiresAt)) ||
      !Array.isArray(value.rows) ||
      value.rows.length < 1 ||
      value.rows.length > 5000 ||
      ![value.newIdentities, value.newMemberships].every(
        (n) =>
          Number.isSafeInteger(n) &&
          (n as number) >= 0 &&
          (n as number) <= (value.rows as unknown[]).length,
      )
    )
      throw new ClearanceAccessError(503);
    const seen = new Set<string>();
    for (const row of value.rows) {
      if (
        !object(row) ||
        !exact(row, ["sourceRow", "studentId", "name"]) ||
        !Number.isSafeInteger(row.sourceRow) ||
        (row.sourceRow as number) < 1 ||
        typeof row.studentId !== "string" ||
        !/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(row.studentId) ||
        seen.has(row.studentId) ||
        typeof row.name !== "string" ||
        !row.name.trim() ||
        row.name.length > 160 ||
        /[\p{Cc}\p{Cf}]/u.test(row.name)
      )
        throw new ClearanceAccessError(503);
      seen.add(row.studentId);
    }
    const j = value.journal,
      r = value.request;
    if (
      !object(j) ||
      !exact(j, [
        "handle",
        "actor",
        "sessionScope",
        "epoch",
        "termId",
        "stageId",
        "applicationId",
        "application",
      ]) ||
      j.handle !== handle ||
      j.actor !== deps.actor ||
      j.sessionScope !== deps.sessionScope ||
      j.epoch !== epoch ||
      j.application !== null ||
      !uuid(j.stageId) ||
      !uuid(j.applicationId) ||
      typeof j.termId !== "string" ||
      !j.termId ||
      j.termId.length > 200 ||
      j.termId !== deps.termId ||
      !object(r) ||
      !exact(r, ["termId", "requestId", "planId", "digest"]) ||
      r.termId !== j.termId ||
      r.requestId !== j.applicationId ||
      !uuid(r.planId) ||
      r.digest !== value.digest
    )
      throw new ClearanceAccessError(503);
    return value as unknown as Review;
  }
  const publicView = (r: Review | Record<string, unknown>): Record<string, unknown> => {
    const { journal: _j, request: _r, ...view } = r;
    void _j;
    void _r;
    if (deps.resolveUnscopedIdentities && r.status === "review") delete view.newIdentities;
    return { ...view, confirmationAllowed: r.status === "review" };
  };
  async function read(handle: string) {
    if (!uuid(handle)) throw new ClearanceAccessError(403);
    const s = await session();
    return checked(
      await query(
        "SELECT public.clearance_roster_setup_read($1::text,$2::text,$3::bigint,$4::uuid,$5::text) AS result",
        [deps.actor, deps.sessionScope, clearanceSessionEpoch(s), handle, deps.termId],
      ),
      handle,
      clearanceSessionEpoch(s)!,
    );
  }
  async function preview(input: RosterPreviewInput) {
    if (input.termId !== deps.termId) throw new ClearanceAccessError(403);
    return previewScopedRoster(input, {
      ...deps.preview,
      authenticatedSubject: async () => {
        await session();
        return deps.actor;
      },
    });
  }
  return {
    preview,
    async stage(handle: string, input: RosterPreviewInput, attestations: Attestation[]) {
      if (!uuid(handle)) throw new ClearanceAccessError(403);
      input = structuredClone(input);
      attestations = structuredClone(attestations);
      const s = await session(),
        p = await preview(input);
      if (p.unresolvedCount) throw new ClearanceAccessError(403);
      const retainedRows = p.reviewed.map((r) => ({
        ...r,
        input: {
          ...r.input,
          studentId: String(r.input.studentId ?? "").trim(),
        },
      }));
      const ids = retainedRows.map((r) => r.input.studentId.toUpperCase());
      if (ids.length === 0)
        throw new RosterPreviewError("At least one student must remain in the roster.", 400);
      const snapshot = await deps.readSnapshot(deps.actor, p.termId, ids);
      const after = await session();
      if (clearanceSessionEpoch(after) !== clearanceSessionEpoch(s))
        throw new ClearanceAccessError(401);
      let plan: ReturnType<typeof preparePlan>;
      try {
        plan = preparePlan(
          deps.actor,
          p.termId,
          p.sourceDigest,
          retainedRows.map((r) => ({ studentId: r.input.studentId, name: r.input.name })),
          retainedRows.map((r, i) => {
            const proofs = attestations.filter((a) => a.row === r.row);
            if (proofs.length !== 1 || attestations.length !== retainedRows.length)
              throw new ClearanceAccessError(403);
            return { ...proofs[0], row: i + 1 };
          }),
          snapshot,
          deps.resolveUnscopedIdentities,
        );
      } catch (err) {
        if (err instanceof ClearanceAccessError || err instanceof RosterPreviewError) throw err;
        if (err instanceof Error) {
          if (err.message === "Unresolved roster rows") {
            throw new RosterPreviewError("Roster source or directory changed.", 409);
          }
          if (
            err.message === "Explicit exact-ID evidence is required" ||
            err.message === "Every retained row requires evidence" ||
            err.message === "Invalid trusted input"
          ) {
            throw new RosterPreviewError(err.message, 400);
          }
        }
        throw err;
      }
      const payload = JSON.stringify({
        mode: "draft_only",
        actor: deps.actor,
        termId: p.termId,
        requestId: randomUUID(),
        plan,
        sourceAudit: {
          sourceDigest: p.sourceDigest,
          directoryRevision: p.directoryRevision,
          originalRows: p.baseline,
          decisions: p.decisions,
          excludedRows: p.excludedRows,
          retainedRows,
        },
      });
      if (Buffer.byteLength(payload) > 2097152) throw new ClearanceAccessError(403);
      const result = checked(
        await query(
          "SELECT public.clearance_roster_setup_stage($1::text,$2::text,$3::bigint,$4::uuid,$5::text,$6::text) AS result",
          [
            deps.actor,
            deps.sessionScope,
            clearanceSessionEpoch(s),
            handle,
            payload,
            createHash("sha256").update(payload).digest("hex"),
          ],
        ),
        handle,
        clearanceSessionEpoch(s)!,
      );
      return publicView(result);
    },
    async inspect(handle: string) {
      return publicView(await read(handle));
    },
    async confirm(
      handle: string,
      digest: string,
      confirmation: { reviewedExactIds: true; confirmedImport: true },
    ) {
      if (
        !confirmation ||
        !exact(confirmation, ["reviewedExactIds", "confirmedImport"]) ||
        confirmation.reviewedExactIds !== true ||
        confirmation.confirmedImport !== true
      )
        throw new ClearanceAccessError(403);
      const r = await read(handle);
      if (r.status !== "review") return publicView(r);
      const review = r as Review;
      if (digest !== review.digest || Date.parse(review.expiresAt) <= Date.now())
        throw new ClearanceAccessError(403);
      const s = await session();
      type RunQuery = typeof query;
      const claim = (run: RunQuery) =>
        run(
          "SELECT public.clearance_roster_journal($1::text,$2::text,$3::bigint,'claim',$4::jsonb) AS result",
          [
            deps.actor,
            deps.sessionScope,
            clearanceSessionEpoch(s),
            JSON.stringify({ handle, record: review.journal, request: review.request }),
          ],
        );
      const apply = (run: RunQuery) =>
        run(
          "SELECT public.clearance_apply_roster_plan($1::text,$2::text,$3::text,$4::uuid,$5::text) AS result",
          [
            deps.actor,
            review.request.termId,
            review.request.requestId,
            review.request.planId,
            review.request.digest,
          ],
        );
      if (deps.resolveUnscopedIdentities) {
        await transaction(async (c) => {
          const run: RunQuery = (sql, values) => queryOn(c, sql, values);
          if ((await claim(run)) === true) await apply(run);
        });
      } else if ((await claim(query)) === true) {
        await apply(query);
      }
      return publicView(await read(handle));
    },
  };
}
