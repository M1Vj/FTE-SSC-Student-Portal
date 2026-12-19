import "server-only";
import { randomUUID } from "node:crypto";
import { ClearanceAccessError } from "./access";
import {
  previewScopedRoster,
  type RosterPreviewDependencies,
  type RosterPreviewInput,
} from "./roster-preview";
import { preparePlan, type Attestation, type Snapshot } from "./roster-import-plan";
import { createRosterPlanStore, type RosterPlanPool } from "./roster-plan-store";
import {
  createRosterApplyTransport,
  type RosterApplyRequest,
  type RosterApplyReceipt,
} from "./roster-apply";
import type { ExistingClearanceSession } from "./session-rpc-binding";

import type { RosterRecoveryJournal, RosterRecoveryRecord } from "./roster-recovery-record";

type State = "staging" | "stage_unknown" | "review" | "applying" | "apply_unknown" | "applied";
type Entry = {
  state: State;
  epoch: number | undefined;
  termId: string;
  stageId: string;
  applicationId: string;
  identities: number;
  memberships: number;
  retained: number;
  excluded: number;
  rows: { sourceRow: number; studentId: string; name: string }[];
  request?: RosterApplyRequest;
  expiresAt?: string;
  receipt?: RosterApplyReceipt;
};
/** Unmounted, session-local coordinator. No route, credentials, grants or live import.
 * A future route needs same-origin/body/rate guards. Keep one instance per verified
 * session; never share it across users. Restart lookup uses the required durable
 * journal and original request IDs. No automatic replay or restored confirmation.
 */
export function createRosterConfirmation(deps: {
  actor: string;
  readSession(): Promise<ExistingClearanceSession | null>;
  preview: Omit<RosterPreviewDependencies, "authenticatedSubject">;
  readSnapshot(actor: string, termId: string): Promise<Snapshot>;
  pool: RosterPlanPool;
  /** Server-derived nonsecret session identifier, stable across restart, not client input. */
  sessionScope: string;
  journal: RosterRecoveryJournal;
}) {
  if (!/^[A-Za-z0-9_-]{8,200}$/.test(deps.sessionScope)) throw new ClearanceAccessError(403);
  const entries = new Map<string, Entry>();
  let preparing = 0;

  async function session(epoch?: number) {
    const value = await deps.readSession();
    if (
      !value ||
      value.subject !== deps.actor ||
      (deps.actor.startsWith("officer:")
        ? !Number.isSafeInteger(value.officerEpoch) || value.officerEpoch! < 1
        : value.officerEpoch !== undefined) ||
      (epoch !== undefined && value.officerEpoch !== epoch)
    )
      throw new ClearanceAccessError(401);
    return value.officerEpoch;
  }
  function boundSession(epoch: number | undefined) {
    return async () => {
      const value = await deps.readSession();
      if (!value || value.subject !== deps.actor || value.officerEpoch !== epoch)
        throw new ClearanceAccessError(401);
      return value;
    };
  }
  function storeFor(e: Entry) {
    return createRosterPlanStore(deps.actor, boundSession(e.epoch), deps.pool);
  }
  function applyFor(e: Entry) {
    return createRosterApplyTransport(deps.actor, boundSession(e.epoch), deps.pool);
  }
  function record(handle: string, e: Entry): RosterRecoveryRecord {
    return {
      handle,
      actor: deps.actor,
      sessionScope: deps.sessionScope,
      epoch: e.epoch ?? null,
      termId: e.termId,
      stageId: e.stageId,
      applicationId: e.applicationId,
      application: null,
    };
  }
  function view(handle: string, e: Entry) {
    return {
      handle,
      state: e.state,
      termId: e.termId,
      stageRequestId: e.stageId,
      applicationRequestId: e.applicationId,
      retainedRows: e.retained,
      excludedRows: e.excluded,
      reviewedRows: structuredClone(e.rows),
      newIdentities: e.identities,
      newMemberships: e.memberships,
      expiresAt: e.expiresAt,
      // Receipt is historical evidence, not a current directory snapshot.
      receipt: e.receipt ? structuredClone(e.receipt) : undefined,
      automaticRetryAllowed: false as const,
    };
  }
  function acceptDraft(e: Entry, result: Record<string, unknown>) {
    if (
      result.mode !== "draft_only" ||
      typeof result.planId !== "string" ||
      typeof result.digest !== "string" ||
      typeof result.expiresAt !== "string"
    )
      throw new ClearanceAccessError(503);
    e.request = {
      termId: e.termId,
      requestId: e.applicationId,
      planId: result.planId,
      digest: result.digest,
    };
    e.expiresAt = result.expiresAt;
    e.state = "review";
  }
  async function entry(handle: string) {
    const e = entries.get(handle);
    if (!e) throw new ClearanceAccessError(403);
    await session(e.epoch);
    return e;
  }
  return {
    async prepare(input: RosterPreviewInput, attestations: Attestation[]) {
      // Take caller-owned data before yielding; source IDs, never names, bind evidence.
      const source = structuredClone(input);
      const evidence = structuredClone(attestations);
      if (entries.size + preparing >= 20) throw new ClearanceAccessError(403);
      preparing++;
      try {
        const epoch = await session();
        const preview = await previewScopedRoster(source, {
          ...deps.preview,
          authenticatedSubject: async () => {
            await session(epoch);
            return deps.actor;
          },
        });
        if (preview.unresolvedCount) throw new ClearanceAccessError(403);
        const snapshot = structuredClone(await deps.readSnapshot(deps.actor, preview.termId));
        await session(epoch);
        const plan = preparePlan(
          deps.actor,
          preview.termId,
          preview.sourceDigest,
          preview.reviewed.map((r) => ({ studentId: r.input.studentId, name: r.input.name })),
          preview.reviewed.map((row, index) => {
            const matches = evidence.filter((proof) => proof.row === row.row);
            if (matches.length !== 1 || evidence.length !== preview.reviewed.length)
              throw new ClearanceAccessError(403);
            return { ...matches[0], row: index + 1 };
          }),
          snapshot,
        );
        const handle = randomUUID();
        const e: Entry = {
          state: "staging",
          epoch,
          termId: preview.termId,
          stageId: randomUUID(),
          applicationId: randomUUID(),
          identities: plan.identities.length,
          memberships: plan.memberships.length,
          retained: plan.retainedRows.length,
          excluded: preview.excludedRows.length,
          rows: preview.reviewed.map((r) => ({
            sourceRow: r.row,
            studentId: r.normalizedId!,
            name: r.input.name!.trim(),
          })),
        };
        await deps.journal.insert(record(handle, e));
        await session(epoch);
        entries.set(handle, e);
        try {
          acceptDraft(e, await storeFor(e).stage(e.stageId, plan, preview));
        } catch {
          e.state = "stage_unknown";
        }
        await session(e.epoch);
        return view(handle, e);
      } finally {
        preparing--;
      }
    },
    async confirm(handle: string, confirmation: { reviewedExactIds: true; confirmedImport: true }) {
      const e = await entry(handle);
      if (
        !confirmation ||
        Object.keys(confirmation).sort().join(",") !== "confirmedImport,reviewedExactIds" ||
        confirmation.reviewedExactIds !== true ||
        confirmation.confirmedImport !== true ||
        e.state !== "review" ||
        !e.request ||
        Date.parse(e.expiresAt!) <= Date.now()
      )
        throw new ClearanceAccessError(403);
      e.state = "applying"; // Synchronous claim before yielding prevents double submission.
      try {
        const claimed = await deps.journal.claimApplication(
          record(handle, e),
          structuredClone(e.request),
        );
        if (!claimed) throw new ClearanceAccessError(503);
        const result = await applyFor(e).apply(e.request);
        if (result.status !== "applied") throw new ClearanceAccessError(503);
        e.receipt = result;
        e.state = "applied";
      } catch {
        e.state = "apply_unknown";
      }
      await session(e.epoch);
      return view(handle, e);
    },
    async recoveryHandles(after?: string) {
      if (after !== undefined && !/^[a-f0-9-]{36}$/.test(after))
        throw new ClearanceAccessError(403);
      const epoch = await session();
      const records = await deps.journal.list(deps.actor, deps.sessionScope, 20, after);
      if (
        !Array.isArray(records) ||
        records.length > 20 ||
        records.some(
          (r) =>
            r.actor !== deps.actor ||
            r.sessionScope !== deps.sessionScope ||
            r.epoch !== (epoch ?? null) ||
            !/^[a-f0-9-]{36}$/.test(r.handle),
        )
      )
        throw new ClearanceAccessError(403);
      await session(epoch);
      return records.map((r) => r.handle);
    },
    /** Read-only restart recovery. Never recreates a confirmable in-memory entry. */
    async recoverDurable(handle: string) {
      const epoch = await session();
      if (!/^[a-f0-9-]{36}$/.test(handle)) throw new ClearanceAccessError(403);
      const saved = await deps.journal.read(deps.actor, deps.sessionScope, handle);
      if (
        !saved ||
        saved.handle !== handle ||
        saved.actor !== deps.actor ||
        saved.sessionScope !== deps.sessionScope ||
        saved.epoch !== (epoch ?? null)
      )
        throw new ClearanceAccessError(403);
      await session(epoch);
      let status: "applied" | "draft_stored" | "unknown" = "unknown";
      let receipt: RosterApplyReceipt | undefined;
      try {
        if (saved.application) {
          if (
            saved.application.termId !== saved.termId ||
            saved.application.requestId !== saved.applicationId
          )
            throw new ClearanceAccessError(403);
          const result = await createRosterApplyTransport(
            deps.actor,
            boundSession(epoch),
            deps.pool,
          ).recover(saved.application);
          if (result.status === "applied") {
            status = "applied";
            receipt = result;
          }
        } else {
          const result = await createRosterPlanStore(
            deps.actor,
            boundSession(epoch),
            deps.pool,
          ).recover(saved.termId, saved.stageId);
          if (result.status === "stored") status = "draft_stored";
        }
      } catch {
        /* Unknown is not permission to replay or manufacture another import. */
      }
      await session(epoch);
      return {
        handle,
        status,
        receipt,
        automaticRetryAllowed: false as const,
        confirmationAllowed: false as const,
      };
    },
    async recover(handle: string) {
      const e = await entry(handle);
      if (e.state === "stage_unknown") {
        e.state = "staging";
        try {
          acceptDraft(e, await storeFor(e).recover(e.termId, e.stageId));
        } catch {
          e.state = "stage_unknown";
        }
      } else if (e.state === "apply_unknown" && e.request) {
        e.state = "applying";
        try {
          const result = await applyFor(e).recover(e.request);
          if (result.status !== "applied") throw new ClearanceAccessError(503);
          e.receipt = result;
          e.state = "applied";
        } catch {
          e.state = "apply_unknown";
        }
      }
      await session(e.epoch);
      return view(handle, e);
    },
  };
}
