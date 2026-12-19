import { projectClearancePrint } from "./print-projection";
import "server-only";
import { createHash } from "node:crypto";
import { ClearanceAccessError, resolveClearanceAccess } from "./access";
import {
  applyClearanceCommand,
  ClearanceCommandError,
  type ClearanceCommand,
} from "../../domain/clearance-commands";
import { loadClearanceSnapshot, type ClearanceSnapshotReader } from "./snapshot";
import { loadMappedClearanceEvidence, type ClearanceSourceReaders } from "./evidence-loader";
import { executeClearanceCommand, type ClearanceExecutionDependencies } from "./execute";
import {
  canonicalClearanceCaseId,
  clearanceCommandDigest,
  clearanceCommandToWire,
} from "./command-binding";
import {
  inspectClearanceFence,
  prepareClearanceFence,
  type ClearanceFenceRpc,
} from "./durable-fence";
import { recoverClearanceRequest, type ClearanceRecoveryRpc } from "./request-recovery";
import {
  cancelPendingRequest,
  inspectPendingResolution,
  validatePendingCancellation,
  type ClearanceResolutionRpc,
} from "./request-resolution";
import type { CancelPendingClearanceRequest } from "../../domain/clearance-request-resolution";
import type { ExistingClearanceSession } from "./session-rpc-binding";
import { clearanceSessionEpoch } from "./operator-principal";
import { recordedSignoffs } from "./print-projection";
import type { ConfiguredClearanceTemplate } from "./source-plan";
import {
  acceptManualVerificationReceipt,
  acceptSignoffReceipt,
  acceptRevokeSignoffReceipt,
  type RevokeSignoffRequest,
  type RevokeSignoffReceipt,
  type ClearanceCase,
  type ManualVerificationRequest,
  type ManualVerificationReceipt,
  type SignoffRequest,
  type SignoffReceipt,
} from "../../domain/clearance-workspace";

export type OfficerApplicationScope = {
  termId: string;
  templateId: string;
  templateRevision: number;
  termLabel: string;
  templateLabel: string;
  role?: string | null;
};
type Student = Pick<ClearanceCase, "studentId" | "name" | "program" | "year">;
type DeskRequest = SignoffRequest | ManualVerificationRequest | RevokeSignoffRequest;
export type OfficerApplicationDependencies = {
  /** Existing verified cookie/session reader. No browser assertion or service-role identity. */
  readSession(): Promise<ExistingClearanceSession | null>;
  /** Uncached authorized IDs for exactly this scope. Pagination belongs in the trusted adapter. */
  listCaseIds(subject: string, scope: Readonly<OfficerApplicationScope>): Promise<string[]>;
  readStudent(caseId: string, subject: string): Promise<Student>;
  snapshot: Omit<ClearanceSnapshotReader, "evidence">;
  sources: ClearanceSourceReaders;
  /** Optional trusted SQL display boundary. Values may be reused only while the
   * same connection retains authorization/source/case locks, never for writes. */
  withDisplaySnapshot?<T>(caseIds: readonly string[], work: () => Promise<T>): Promise<T>;
  withDisplayCase?<T>(caseId: string, work: () => Promise<T>): Promise<T>;
  /** Atomic source/grant/case CAS + audit + durable fence consumption. No live adapter installed. */
  transaction: ClearanceExecutionDependencies["transaction"];
  assertMutationRequest(): Promise<void>;
  now(): string;
  fence: ClearanceFenceRpc;
  recovery: ClearanceRecoveryRpc;
  resolution?: ClearanceResolutionRpc;
};
function sessionKey(session: ExistingClearanceSession | null): string {
  if (!session) throw new ClearanceAccessError(401);
  return JSON.stringify([session.subject, clearanceSessionEpoch(session) ?? null]);
}
function commandFor(input: DeskRequest): ClearanceCommand {
  const request = structuredClone(input);
  if (!request || typeof request !== "object" || Array.isArray(request))
    throw new ClearanceAccessError(403);
  const isAction = "action" in request;
  const fields =
    isAction && request.action === "revoke"
      ? [
          "caseId",
          "action",
          "role",
          "reason",
          "confirmed",
          "expectedVersion",
          "expectedEvaluationToken",
          "requestId",
        ]
      : isAction
        ? [
            "caseId",
            "action",
            "requirementId",
            "reason",
            "evidenceDescription",
            "expectedVersion",
            "expectedEvaluationToken",
            "requestId",
          ]
        : ["caseId", "expectedRevision", "evaluationToken", "role", "requestId"];
  if (
    (isAction && request.action !== "verify_manual" && request.action !== "revoke") ||
    (isAction && request.action === "revoke" && request.confirmed !== true) ||
    Object.keys(request).sort().join(",") !== fields.sort().join(",")
  )
    throw new ClearanceAccessError(403);
  if ("action" in request && request.action === "revoke") {
    return {
      action: "revoke",
      role: request.role,
      reason: request.reason,
      expectedVersion: request.expectedVersion,
      expectedEvaluationToken: request.expectedEvaluationToken,
      requestId: request.requestId,
    };
  }
  return "action" in request
    ? {
        action: "verify_manual",
        requirementId: request.requirementId,
        reason: request.reason,
        evidenceDescription: request.evidenceDescription,
        expectedVersion: request.expectedVersion,
        expectedEvaluationToken: request.expectedEvaluationToken,
        requestId: request.requestId,
      }
    : {
        action: "sign",
        role: request.role,
        expectedVersion: request.expectedRevision,
        expectedEvaluationToken: request.evaluationToken,
        requestId: request.requestId,
      };
}

/** Inactive composition root. No route, credentials, grants, pool or deployment is installed.
 * Host HTTP/server-action adapters must retain session/origin/rate checks and must NOT
 * serialize this closure or dependencies into client props. The client view consumes
 * only projections and explicitly reviewed action adapters. Tests use synthetic stores. */
export async function openOfficerApplication(
  input: OfficerApplicationScope,
  deps: OfficerApplicationDependencies,
  options: { loadInitialCases?: boolean } = {},
) {
  const scope = Object.freeze(structuredClone(input));
  if (
    ![scope.termId, scope.templateId, scope.termLabel, scope.templateLabel].every(
      (v) =>
        typeof v === "string" &&
        v.trim() === v &&
        v.length > 0 &&
        v.length <= 200 &&
        !/[\p{Cc}\p{Cf}]/u.test(v),
    ) ||
    !Number.isSafeInteger(scope.templateRevision) ||
    scope.templateRevision < 1 ||
    (scope.role !== undefined &&
      scope.role !== null &&
      (typeof scope.role !== "string" || !scope.role.trim() || scope.role.length > 200))
  )
    throw new ClearanceAccessError(403);
  const session = await deps.readSession();
  const identity = sessionKey(session);
  const actor = session!.subject;
  const assertSession = async () => {
    if (sessionKey(await deps.readSession()) !== identity) throw new ClearanceAccessError(401);
  };
  const bound = async <T>(work: () => Promise<T>): Promise<T> => {
    await assertSession();
    const result = await work();
    await assertSession();
    return result;
  };
  const ids = await bound(() => deps.listCaseIds(actor, scope));
  if (
    !Array.isArray(ids) ||
    ids.length > 1000 ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => canonicalClearanceCaseId(id) !== id)
  )
    throw new ClearanceAccessError(503);
  const allowed = new Set(ids);
  const demandCase = (id: string) => {
    if (!allowed.has(id)) throw new ClearanceAccessError(403);
  };
  const load = async (id: string) => {
    demandCase(id);
    const loaded = await loadClearanceSnapshot(id, actor, {
      ...deps.snapshot,
      evidence: async (record, template, token) =>
        (
          await loadMappedClearanceEvidence(
            record,
            template as ConfiguredClearanceTemplate,
            token,
            deps.sources,
            Date.parse(deps.now()),
          )
        ).evidence,
    });
    if (
      loaded.record.scope.termId !== scope.termId ||
      loaded.template.id !== scope.templateId ||
      loaded.template.revision !== scope.templateRevision
    )
      throw new ClearanceAccessError(403);
    return loaded;
  };
  const projectLoaded = async (
    id: string,
    loaded: Awaited<ReturnType<typeof load>>,
  ): Promise<ClearanceCase> => {
    const student = await deps.readStudent(id, actor);
    if (
      !student ||
      student.studentId !== loaded.record.scope.studentId ||
      ![student.name, student.program, student.year].every(
        (v) => typeof v === "string" && v.length <= 200 && !/[\p{Cc}\p{Cf}]/u.test(v),
      )
    )
      throw new ClearanceAccessError(503);
    const authorizedRoles = loaded.template.signoffRoles.filter(
      (role) =>
        (scope.role === undefined || role === scope.role) &&
        (loaded.access.canSignOff || loaded.access.signoffRoles.includes(role)),
    );
    const revocableRoles = loaded.record.signoffs
      .filter(
        (signature) =>
          loaded.access.canRevoke || (loaded.access.canSignOff && signature.actor === actor),
      )
      .map((signature) => signature.role);
    return {
      id,
      revision: loaded.record.version,
      studentId: student.studentId,
      name: student.name,
      program: student.program,
      year: student.year,
      evaluation: loaded.evaluation,
      canVerifyManual: loaded.access.canVerifyManual,
      ...(loaded.access.canRevoke || revocableRoles.length
        ? { canRevoke: true, revocableRoles }
        : {}),
      ...(loaded.access.canResolveRequests === true ? { canResolveRequests: true } : {}),
      authorizedRole: authorizedRoles[0] ?? null,
      ...(scope.role === undefined
        ? {
            authorizedRoles,
            multipleSignoffs: loaded.template.signoffRoles.length > 1,
            recordedSignoffs: recordedSignoffs(loaded),
          }
        : {}),
    };
  };
  const projectCase = async (id: string) => projectLoaded(id, await load(id));
  const project = (id: string) =>
    deps.withDisplayCase ? deps.withDisplayCase(id, () => projectCase(id)) : projectCase(id);
  const display = <T>(caseIds: readonly string[], work: () => Promise<T>) =>
    deps.withDisplaySnapshot ? deps.withDisplaySnapshot(caseIds, work) : work();
  const refresh = (id: string) => bound(() => display([id], () => project(id)));
  const trustedDisplay = Boolean(deps.withDisplaySnapshot && deps.withDisplayCase);
  const caseDisplay = <T>(id: string, work: () => Promise<T>) =>
    trustedDisplay ? display([id], () => deps.withDisplayCase!(id, work)) : work();
  const authorizeResolution = async (id: string) => {
    demandCase(id);
    const loaded = await deps.snapshot.case(id);
    if (
      !loaded ||
      loaded.record.scope.termId !== scope.termId ||
      loaded.record.scope.templateId !== scope.templateId ||
      loaded.record.scope.templateRevision !== scope.templateRevision ||
      !resolveClearanceAccess(actor, scope.termId, await deps.snapshot.grants(actor, scope.termId))
        .canResolveRequests
    )
      throw new ClearanceAccessError(403);
    if (!deps.resolution) throw new ClearanceAccessError(503);
    return deps.resolution;
  };
  const initialCases: ClearanceCase[] = [];
  let unavailableCaseCount = 0;
  if (options.loadInitialCases !== false && ids.length) {
    // Five-case transactions keep the existing broad SQL source locks short;
    // the HTTP page stays at 25. Each chunk rechecks the current session.
    for (let offset = 0; offset < ids.length; offset += 5) {
      const chunk = ids.slice(offset, offset + 5);
      await bound(() =>
        display(chunk, async () => {
          for (const id of chunk) {
            try {
              initialCases.push(await (deps.withDisplaySnapshot ? project(id) : refresh(id)));
            } catch (error) {
              // Isolate unavailable cases, but never release former-account data.
              await assertSession();
              if (
                error instanceof ClearanceAccessError &&
                (error.status === 401 || error.status === 403)
              )
                throw error;
              unavailableCaseCount++;
            }
          }
        }),
      );
    }
    if (deps.withDisplaySnapshot) {
      // Lost read access, an inactive configuration or changed page membership
      // between chunks must discard earlier cases too. Action grants are still
      // rechecked by the authoritative mutation transaction.
      await bound(async () => {
        const current = await deps.listCaseIds(actor, scope);
        if (JSON.stringify(current) !== JSON.stringify(ids)) throw new ClearanceAccessError(503);
      });
    }
  }
  // Ephemeral admission handles only reduce duplicate local dispatch. The durable
  // backend fence is mandatory and remains authoritative across instances/restarts.
  const admitted = new Set<string>();
  // Correlation only: the atomic command transaction independently validates
  // current scope, evidence, grants, version and the original command digest.
  const admissionBefore = new Map<string, ClearanceCase>();
  const key = (request: DeskRequest) =>
    clearanceCommandDigest(request.caseId, actor, clearanceCommandToWire(commandFor(request)));
  const validate = async (request: DeskRequest) => {
    demandCase(request.caseId);
    const loaded = await load(request.caseId);
    const command = commandFor(request);
    clearanceCommandToWire(command); // strict bounded wire validation before admission
    if (command.action === "sign" && scope.role !== undefined && command.role !== scope.role)
      throw new ClearanceAccessError(403);
    try {
      applyClearanceCommand(
        loaded.record,
        loaded.template,
        loaded.evidence,
        loaded.access,
        command,
        deps.now(),
      );
    } catch (error) {
      if (error instanceof ClearanceCommandError && error.status === 403)
        throw new ClearanceAccessError(403);
      throw error;
    }
    return { command, loaded };
  };
  const onAdmit = (input: DeskRequest) => {
    const request = structuredClone(input);
    return bound(async () => {
      await deps.assertMutationRequest();
      const { command, before } = await caseDisplay(request.caseId, async () => {
        const { command, loaded } = await validate(request);
        return {
          command,
          before: trustedDisplay ? await projectLoaded(request.caseId, loaded) : undefined,
        };
      });
      const digest = key(request);
      if (admitted.has(digest)) return false;
      const ok = await prepareClearanceFence(
        request.caseId,
        actor,
        clearanceCommandToWire(command),
        deps.fence,
      );
      await assertSession();
      if (ok) {
        admitted.add(digest);
        if (before) admissionBefore.set(digest, structuredClone(before));
      }
      return ok;
    });
  };
  const save = async (request: DeskRequest): Promise<ClearanceCase> =>
    bound(async () => {
      demandCase(request.caseId);
      const digest = key(request);
      if (!admitted.delete(digest)) throw new ClearanceAccessError(403);
      const command = trustedDisplay ? commandFor(request) : (await validate(request)).command;
      if (command.action === "sign" && scope.role !== undefined && command.role !== scope.role)
        throw new ClearanceAccessError(403);
      await executeClearanceCommand(request.caseId, command, {
        authenticatedSubject: async () => {
          await assertSession();
          return actor;
        },
        assertMutationRequest: deps.assertMutationRequest,
        now: deps.now,
        transaction: async (work) => {
          await assertSession();
          return deps.transaction((tx) =>
            work({
              ...tx,
              readCase: async (id) => {
                const loaded = await tx.readCase(id);
                if (
                  !loaded ||
                  loaded.record.scope.termId !== scope.termId ||
                  loaded.record.scope.templateId !== scope.templateId ||
                  loaded.record.scope.templateRevision !== scope.templateRevision ||
                  loaded.template.id !== scope.templateId ||
                  loaded.template.revision !== scope.templateRevision
                )
                  throw new ClearanceAccessError(403);
                return loaded;
              },
              commit: async (value) => {
                // Prevent dispatch after session loss during transactional reads.
                // Real SQL must ALSO bind/check epoch atomically with the commit.
                await assertSession();
                return tx.commit(value);
              },
            }),
          );
        },
      });
      // No queue advance until an authorized fresh projection confirms the saved result.
      return trustedDisplay ? refresh(request.caseId) : project(request.caseId);
    });
  return {
    sessionKey: createHash("sha256")
      .update(
        JSON.stringify([
          identity,
          scope.termId,
          scope.templateId,
          scope.templateRevision,
          scope.role,
        ]),
      )
      .digest("hex"),
    termLabel: scope.termLabel,
    templateLabel: scope.templateLabel,
    initialCases,
    unavailableCaseCount,
    onRefresh: refresh,
    onPrint: (id: string) =>
      bound(async () => {
        demandCase(id);
        const before = await inspectClearanceFence(id, actor, deps.fence);
        if (before.status !== "clear") throw new ClearanceAccessError(503);
        const { loaded, student, tokens } = await caseDisplay(id, async () => {
          const loaded = await load(id);
          const student = await deps.readStudent(id, actor);
          if (!student) throw new ClearanceAccessError(503);
          // Include canonical identity and the final source proof in this same
          // locked read. No display proof authorizes issuance or later mutation.
          const tokens = await deps.snapshot.tokens(id, actor);
          return { loaded, student, tokens };
        });
        const after = await inspectClearanceFence(id, actor, deps.fence);
        if (
          tokens.transactionToken !== loaded.sourceRevision ||
          after.status !== "clear" ||
          before.observedVersion !== loaded.record.version ||
          after.observedVersion !== loaded.record.version
        )
          throw new ClearanceAccessError(503);
        return projectClearancePrint(id, scope.termLabel, loaded, student, deps.now());
      }),
    onInspectResolution: (id: string) =>
      bound(async () => inspectPendingResolution(id, actor, await authorizeResolution(id))),
    onCancelPending: (input: CancelPendingClearanceRequest) => {
      const request = validatePendingCancellation(input);
      return bound(async () => {
        await deps.assertMutationRequest();
        return cancelPendingRequest(request, actor, await authorizeResolution(request.caseId));
      });
    },
    onInspectFence: (id: string) =>
      bound(async () => {
        demandCase(id);
        // Fence status does not make a clearance decision. Retain the atomic
        // case's policy/catalog proof and approved roster/template/read grants,
        // without fetching and evaluating every payable/attendance source again.
        // The first token read acquires the display adapter's authorization and
        // source locks before its approved-input reader can reuse this snapshot.
        if (!deps.withDisplaySnapshot || !deps.withDisplayCase) {
          // Injectable adapters without the trusted SQL locking boundary retain
          // the original full mixed-snapshot validation.
          await load(id);
        } else
          await display([id], () => {
            const authorize = async () => {
              const tokens = await deps.snapshot.tokens(id, actor);
              const loaded = await deps.snapshot.case(id);
              const access = resolveClearanceAccess(
                actor,
                scope.termId,
                await deps.snapshot.grants(actor, scope.termId),
              );
              if (
                !tokens ||
                !/^[a-f0-9]{64}$/.test(tokens.evidenceToken) ||
                !/^[a-f0-9]{64}$/.test(tokens.transactionToken) ||
                !loaded ||
                !access.canView ||
                loaded.record.scope.termId !== scope.termId ||
                loaded.record.scope.templateId !== scope.templateId ||
                loaded.record.scope.templateRevision !== scope.templateRevision ||
                loaded.template.id !== scope.templateId ||
                loaded.template.revision !== scope.templateRevision
              )
                throw new ClearanceAccessError(403);
            };
            return deps.withDisplayCase ? deps.withDisplayCase(id, authorize) : authorize();
          });
        // The durable observer re-authorizes independently. Never cache it or
        // run fence/recovery/cancellation capabilities inside display reuse.
        return inspectClearanceFence(id, actor, deps.fence);
      }),
    onAdmit,
    onSign: async (input: SignoffRequest): Promise<SignoffReceipt> => {
      if (commandFor(input).action !== "sign") throw new ClearanceAccessError(403);
      const request = structuredClone(input);
      const before = admissionBefore.get(key(request)) ?? (await refresh(request.caseId));
      admissionBefore.delete(key(request));
      const item = await save(request);
      const receipt = {
        requestId: request.requestId,
        previousRevision: request.expectedRevision,
        signedEvaluationToken: request.evaluationToken,
        signedRole: request.role,
        item,
      };
      acceptSignoffReceipt(before, request, receipt);
      return receipt;
    },
    onVerifyManual: async (
      input: ManualVerificationRequest,
    ): Promise<ManualVerificationReceipt> => {
      const request = structuredClone(input);
      const before = admissionBefore.get(key(request)) ?? (await refresh(request.caseId));
      admissionBefore.delete(key(request));
      const item = await save(request);
      const receipt = {
        requestId: request.requestId,
        previousVersion: request.expectedVersion,
        previousEvaluationToken: request.expectedEvaluationToken,
        requirementId: request.requirementId,
        item,
      };
      acceptManualVerificationReceipt(before, request, receipt);
      return receipt;
    },
    onRevoke: async (input: RevokeSignoffRequest): Promise<RevokeSignoffReceipt> => {
      if (commandFor(input).action !== "revoke") throw new ClearanceAccessError(403);
      const request = structuredClone(input);
      const before = admissionBefore.get(key(request)) ?? (await refresh(request.caseId));
      admissionBefore.delete(key(request));
      const item = await save(request);
      const receipt = {
        requestId: request.requestId,
        previousVersion: request.expectedVersion,
        previousEvaluationToken: request.expectedEvaluationToken,
        revokedRole: request.role,
        item,
      };
      acceptRevokeSignoffReceipt(before, request, receipt);
      return receipt;
    },
    onRecover: (input: DeskRequest) => {
      const request = structuredClone(input);
      return bound(async () => {
        const loaded = await caseDisplay(request.caseId, () => load(request.caseId));
        const command = commandFor(request);
        if (command.action === "sign" && !loaded.template.signoffRoles.includes(command.role))
          throw new ClearanceAccessError(403);
        return recoverClearanceRequest(
          request.caseId,
          actor,
          clearanceCommandToWire(command),
          deps.recovery,
        );
      });
    },
  };
}
