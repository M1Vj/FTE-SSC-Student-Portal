"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useUnsavedChangesGuard } from "../ui/guarded-link";
import {
  acceptSignoffReceipt,
  acceptManualVerificationReceipt,
  acceptRevokeSignoffReceipt,
  type RevokeSignoffRequest,
  type RevokeSignoffReceipt,
  canManuallyVerify,
  type ManualVerificationRequest,
  type ManualVerificationReceipt,
  canSignCase,
  pendingSigningRoles,
  caseStatus,
  filterClearanceQueue,
  type ClearanceCase,
  type ClearanceFilter,
  type SignoffRequest,
  type SignoffReceipt,
} from "../../../domain/clearance-workspace";
import { clearanceSignedDate } from "../../../domain/clearance-print";

import {
  snapshotPendingClearanceOperation,
  reconcileClearanceDeskOperation,
  type PendingClearanceOperation,
  type ClearanceDeskRecoveryResult,
} from "../../../domain/clearance-desk-recovery";

import type {
  PendingClearanceResolution,
  CancelPendingClearanceRequest,
  CancelPendingClearanceResult,
} from "../../../domain/clearance-request-resolution";
import { acceptResolution, acceptCancellation } from "./resolution-response";

const labels = {
  all: "All students",
  ready: "Ready for my sign-off",
  review: "Needs review",
  signed: "All sign-offs complete",
};
const requirementLabels = {
  satisfied: "Verified in system",
  manually_verified: "Manually verified",
  waived: "Waived",
  outstanding: "Outstanding",
  unknown: "Needs verification",
};
const money = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
});

export type ClearanceWorkspaceProps = {
  printHrefForCase?: (caseId: string) => string;
  onInspectResolution?: (caseId: string) => Promise<PendingClearanceResolution>;
  onCancelPending?: (
    request: CancelPendingClearanceRequest,
  ) => Promise<CancelPendingClearanceResult>;
  initialCases: ClearanceCase[];
  termLabel: string;
  templateLabel: string;
  /** Authenticated adapter must re-authorize, re-evaluate and atomically save each request. */
  onSign: (request: SignoffRequest) => Promise<SignoffReceipt>;
  onRefresh: (caseId: string) => Promise<ClearanceCase>;
  /** Read-only, session-bound recovery of the original request. Never replay it. */
  onRecover?: (
    request: PendingClearanceOperation["request"],
  ) => Promise<ClearanceDeskRecoveryResult>;
  onVerifyManual?: (request: ManualVerificationRequest) => Promise<ManualVerificationReceipt>;
  onRevoke?: (request: RevokeSignoffRequest) => Promise<RevokeSignoffReceipt>;
  /** Connect this to the existing admin navigation guard when mounting the workspace. */
  onUnsavedChange?: (dirty: boolean) => void;
  /** Keep local operations with unknown outcomes on this page until reconciled. */
  onRecoveryBlockedChange?: (blocked: boolean) => void;
  preview?: boolean;
  /** Restored from the private server registry, never browser persistence. */
  blockedCaseIds?: readonly string[];
  refreshedCases?: readonly ClearanceCase[];
  fenceMessages?: Readonly<Record<string, string>>;
  onRestore?: (caseId: string) => Promise<ClearanceCase>;
};

function DeskNavigationGuard({ dirty }: { dirty: boolean }) {
  useUnsavedChangesGuard(dirty);
  return null;
}

export function ClearanceWorkspace({
  printHrefForCase,
  initialCases,
  termLabel,
  templateLabel,
  onSign,
  onRefresh,
  onRecover,
  onVerifyManual,
  onRevoke,
  onUnsavedChange,
  onRecoveryBlockedChange,
  preview = false,
  blockedCaseIds = [],
  refreshedCases,
  fenceMessages = {},
  onRestore,
  onInspectResolution,
  onCancelPending,
}: ClearanceWorkspaceProps) {
  const [resolution, setResolution] = useState<PendingClearanceResolution | null>(null);
  const [resolutionDraft, setResolutionDraft] = useState<{
    requestId: string;
    reason: string;
  } | null>(null);
  const resolutionReason =
    resolution?.status === "pending" && resolutionDraft?.requestId === resolution.requestId
      ? resolutionDraft.reason
      : "";
  const [resolutionConfirmed, setResolutionConfirmed] = useState(false);
  const [storedItems, setItems] = useState(initialCases);
  const items = useMemo(
    () =>
      storedItems.map((before) => {
        const after = refreshedCases?.find((item) => item.id === before.id);
        return after &&
          Number.isSafeInteger(after.revision) &&
          after.revision >= before.revision &&
          after.studentId === before.studentId &&
          after.evaluation.scope.studentId === before.studentId &&
          after.evaluation.scope.termId === before.evaluation.scope.termId &&
          after.evaluation.scope.templateId === before.evaluation.scope.templateId &&
          after.evaluation.scope.templateRevision === before.evaluation.scope.templateRevision
          ? after
          : before;
      }),
    [storedItems, refreshedCases],
  );
  const [selectedId, setSelectedId] = useState(initialCases[0]?.id ?? "");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ClearanceFilter>("all");
  const [activity, setActivity] = useState("");
  const busy = Boolean(activity);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [completed, setCompleted] = useState(0);
  const [reviewed, setReviewed] = useState(false);
  const [manualRequirement, setManualRequirement] = useState<string | null>(null);
  const [manualBasis, setManualBasis] = useState("Evidence reviewed");
  const [manualEvidence, setManualEvidence] = useState("");
  const [manualReason, setManualReason] = useState("");
  const [manualConfirmed, setManualConfirmed] = useState(false);
  const [revokeRole, setRevokeRole] = useState("");
  const [revokeReason, setRevokeReason] = useState("");
  const [revokeConfirmed, setRevokeConfirmed] = useState(false);
  const [uncertainIds, setUncertainIds] = useState<Set<string>>(() => new Set());
  const pendingOperations = useRef(new Map<string, PendingClearanceOperation>());
  const manualDirty = Boolean(
    manualEvidence || manualReason || manualConfirmed || manualBasis !== "Evidence reviewed",
  );
  const resolutionDirty = Boolean(resolutionDraft?.reason || resolutionConfirmed);
  const draftDirty = Boolean(
    manualDirty || revokeRole || revokeReason || revokeConfirmed || resolutionDirty,
  );
  const recoveryBlocked = busy || uncertainIds.size > 0;
  const dirty = draftDirty || recoveryBlocked;
  useEffect(() => {
    onUnsavedChange?.(dirty);
    return () => onUnsavedChange?.(false);
  }, [dirty, onUnsavedChange]);
  useEffect(() => {
    onRecoveryBlockedChange?.(recoveryBlocked);
  }, [recoveryBlocked, onRecoveryBlockedChange]);
  const resetApprovals = () => {
    setReviewed(false);
    setManualConfirmed(false);
    setRevokeConfirmed(false);
    setResolutionConfirmed(false);
  };
  const manualSelect = useRef<HTMLSelectElement>(null);
  const manualRow = useRef<HTMLLIElement | null>(null);
  const closeManual = (restoreFocus = true) => {
    manualRow.current = restoreFocus ? (manualSelect.current?.closest("li") ?? null) : null;
    setManualRequirement(null);
    setManualEvidence("");
    setManualReason("");
    setManualConfirmed(false);
    setManualBasis("Evidence reviewed");
  };
  const mustRefresh = uncertainIds.has(selectedId) || blockedCaseIds.includes(selectedId);
  const statusAction = uncertainIds.has(selectedId) ? "Check original save" : "Refresh status";
  const lock = useRef(false);
  const search = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (manualRequirement !== null) {
      manualSelect.current?.focus();
      return;
    }
    const row = manualRow.current;
    manualRow.current = null;
    if (!row || (document.activeElement !== document.body && !row.contains(document.activeElement)))
      return;
    // Cancellation restores the trigger. A saved requirement no longer has one.
    if (row.isConnected) (row.querySelector<HTMLButtonElement>("button:enabled") ?? row).focus();
    else (heading.current ?? search.current)?.focus();
  }, [manualRequirement]);
  useEffect(() => {
    if (
      manualRequirement !== null &&
      !busy &&
      mustRefresh &&
      error &&
      (document.activeElement === document.body ||
        manualSelect.current?.form?.contains(document.activeElement))
    ) {
      refreshButton.current?.focus();
    }
  }, [manualRequirement, busy, mustRefresh, error]);
  const visible = useMemo(() => filterClearanceQueue(items, query, filter), [items, query, filter]);
  const selected = visible.find((item) => item.id === selectedId);
  const fenceMessage = selected && !activity && !notice && fenceMessages[selectedId];
  const select = (id: string, reveal = false) => {
    if (lock.current) return false;
    if (
      id !== selectedId &&
      draftDirty &&
      !window.confirm("Discard unsaved clearance details and switch students?")
    )
      return false;
    if (reveal) {
      setFilter("all");
      setQuery("");
    }
    if (id === selectedId) {
      requestAnimationFrame(() => heading.current?.focus());
      return true;
    }
    closeManual(false);
    setRevokeRole("");
    setRevokeReason("");
    setRevokeConfirmed(false);
    setResolution(null);
    setResolutionDraft(null);
    setResolutionConfirmed(false);
    setSelectedId(id);
    setReviewed(false);
    setError("");
    setNotice("");
    requestAnimationFrame(() => heading.current?.focus());
    return true;
  };
  const resolvePending = async (cancel: boolean) => {
    if (
      lock.current ||
      !selected?.canResolveRequests ||
      !onInspectResolution ||
      !onCancelPending ||
      !mustRefresh
    )
      return;
    const reason = resolutionReason.trim();
    if (
      cancel &&
      (resolution?.status !== "pending" ||
        resolution.caseId !== selected.id ||
        !resolutionConfirmed ||
        !reason ||
        reason.length > 1000)
    )
      return;
    lock.current = true;
    setActivity(cancel ? "Cancelling pending save…" : "Inspecting pending save…");
    resetApprovals();
    setError("");
    setNotice("");
    try {
      if (cancel && resolution?.status === "pending") {
        const request: CancelPendingClearanceRequest = {
          caseId: selected.id,
          requestId: resolution.requestId,
          expectedVersion: resolution.expectedVersion,
          reason,
          confirmed: true,
        };
        // Consume the reviewed inspection before dispatch. Lost responses require a new inspection.
        setResolution(null);
        const result = acceptCancellation(await onCancelPending(request), request);
        setResolutionDraft(null);
        const outcome =
          result.status === "committed"
            ? "The original save already committed."
            : "Pending save cancelled. No clearance was issued or retried.";
        setNotice(`${outcome} Use ${statusAction} and review the case before a new decision.`);
      } else {
        setResolution(null);
        const result = acceptResolution(await onInspectResolution(selected.id), selected.id);
        if (result.status !== "pending" || result.requestId !== resolutionDraft?.requestId)
          setResolutionDraft(null);
        setResolution(result);
        if (result.status === "clear")
          setNotice(
            `No pending save remains. Use ${statusAction} and review the case before a new decision.`,
          );
      }
    } catch {
      setResolution(null);
      if (cancel) setUncertainIds((previous) => new Set(previous).add(selected.id));
      setError(
        "Resolution could not be confirmed. Actions remain locked. Inspect the pending save again to reconcile; do not retry the original decision.",
      );
    } finally {
      lock.current = false;
      setActivity("");
    }
  };
  const sign = async (role: string) => {
    if (
      lock.current ||
      !selected ||
      !canSignCase(selected) ||
      !reviewed ||
      mustRefresh ||
      manualRequirement !== null ||
      !pendingSigningRoles(selected).includes(role)
    )
      return;
    lock.current = true;
    setActivity("Saving sign-off…");
    resetApprovals();
    setError("");
    setNotice("");
    const request: SignoffRequest = {
      caseId: selected.id,
      expectedRevision: selected.revision,
      evaluationToken: selected.evaluation.evaluationToken,
      role,
      requestId: crypto.randomUUID(),
    };
    try {
      pendingOperations.current.set(
        selected.id,
        snapshotPendingClearanceOperation(selected, request),
      );
      const after = acceptSignoffReceipt(selected, request, await onSign(structuredClone(request)));
      pendingOperations.current.delete(selected.id);
      setItems((previous) => previous.map((item) => (item.id === after.id ? after : item)));
      setCompleted((value) => value + 1);
      setReviewed(false);
      setNotice(`${preview ? "Preview only: " : ""}${selected.name}: sign-off saved.`);
    } catch {
      setUncertainIds((previous) => new Set(previous).add(selected.id));
      setError(
        "Save could not be confirmed. Check the original save status before continuing. Do not submit it again. No next student was selected.",
      );
    } finally {
      lock.current = false;
      setActivity("");
    }
  };
  const verifyManual = async () => {
    if (
      lock.current ||
      !selected ||
      !onVerifyManual ||
      !manualRequirement ||
      !canManuallyVerify(selected, manualRequirement) ||
      mustRefresh ||
      !manualConfirmed ||
      !manualEvidence.trim() ||
      !manualReason.trim()
    )
      return;
    lock.current = true;
    setActivity("Saving verification…");
    resetApprovals();
    setError("");
    setNotice("");
    const request: ManualVerificationRequest = {
      caseId: selected.id,
      action: "verify_manual",
      requirementId: manualRequirement,
      reason: manualReason.trim().replace(/\s+/g, " "),
      evidenceDescription: `${manualBasis}: ${manualEvidence.trim().replace(/\s+/g, " ")}`,
      expectedVersion: selected.revision,
      expectedEvaluationToken: selected.evaluation.evaluationToken,
      requestId: crypto.randomUUID(),
    };
    try {
      pendingOperations.current.set(
        selected.id,
        snapshotPendingClearanceOperation(selected, request),
      );
      const after = acceptManualVerificationReceipt(
        selected,
        request,
        await onVerifyManual(structuredClone(request)),
      );
      pendingOperations.current.delete(selected.id);
      setItems((previous) => previous.map((item) => (item.id === after.id ? after : item)));
      setReviewed(false);
      closeManual();
      setNotice(
        "Manual verification saved for this requirement. Original system records are unchanged. Review remaining requirements before signing.",
      );
    } catch {
      setUncertainIds((previous) => new Set(previous).add(selected.id));
      setError(
        "Manual verification could not be confirmed. Your explanation is retained. Check the original save status before continuing. Do not submit it again.",
      );
    } finally {
      lock.current = false;
      setActivity("");
    }
  };
  const revoke = async () => {
    if (
      lock.current ||
      !selected ||
      !onRevoke ||
      selected.canRevoke !== true ||
      !selected.revocableRoles?.includes(revokeRole) ||
      !revokeReason.trim() ||
      !revokeConfirmed ||
      mustRefresh ||
      manualRequirement !== null
    )
      return;
    lock.current = true;
    setActivity("Revoking signature…");
    resetApprovals();
    setError("");
    setNotice("");
    const request: RevokeSignoffRequest = {
      action: "revoke",
      caseId: selected.id,
      role: revokeRole,
      reason: revokeReason.trim().replace(/\s+/g, " "),
      confirmed: true,
      expectedVersion: selected.revision,
      expectedEvaluationToken: selected.evaluation.evaluationToken,
      requestId: crypto.randomUUID(),
    };
    try {
      pendingOperations.current.set(
        selected.id,
        snapshotPendingClearanceOperation(selected, request),
      );
      const after = acceptRevokeSignoffReceipt(
        selected,
        request,
        await onRevoke(structuredClone(request)),
      );
      pendingOperations.current.delete(selected.id);
      setItems((previous) => previous.map((item) => (item.id === after.id ? after : item)));
      setRevokeRole("");
      setRevokeReason("");
      setRevokeConfirmed(false);
      setReviewed(false);
      setNotice(
        "Signature revoked. Its original record and the revocation reason remain in the audit history. Review current status before another action.",
      );
    } catch {
      setUncertainIds((previous) => new Set(previous).add(selected.id));
      setError(
        "Revocation could not be confirmed. Your reason is retained. Check the original save status before continuing. Do not submit it again.",
      );
    } finally {
      lock.current = false;
      setActivity("");
    }
  };
  const refresh = async () => {
    if (lock.current || !selected) return;
    if (
      resolutionDirty &&
      !window.confirm("Discard the unsaved cancellation details if the status refresh succeeds?")
    )
      return;
    lock.current = true;
    setActivity("Checking current status…");
    resetApprovals();
    setResolution(null);
    setNotice("");
    setError("");
    try {
      const pending = pendingOperations.current.get(selected.id);
      if (!onRestore && mustRefresh && (!pending || !onRecover)) {
        throw new Error("Recovery unavailable");
      }
      const recovery =
        !onRestore && pending && onRecover
          ? await onRecover(structuredClone(pending.request))
          : null;
      if (!onRestore && pending && recovery?.status !== "committed")
        throw new Error("Save still uncertain");
      const item = await (onRestore ?? onRefresh)(selected.id);
      if (pending && recovery) reconcileClearanceDeskOperation(pending, recovery, item);
      if (
        item.id !== selected.id ||
        item.studentId !== selected.studentId ||
        item.evaluation.scope.studentId !== selected.studentId ||
        item.evaluation.scope.termId !== selected.evaluation.scope.termId ||
        item.evaluation.scope.templateId !== selected.evaluation.scope.templateId ||
        item.evaluation.scope.templateRevision !== selected.evaluation.scope.templateRevision ||
        !Number.isSafeInteger(item.revision) ||
        item.revision < selected.revision
      )
        throw new Error("Mismatched response");
      setItems((previous) => previous.map((value) => (value.id === item.id ? item : value)));
      pendingOperations.current.delete(selected.id);
      setUncertainIds((previous) => {
        const next = new Set(previous);
        next.delete(selected.id);
        return next;
      });
      setResolutionDraft(null);
      if (manualRequirement && !canManuallyVerify(item, manualRequirement)) closeManual();
      if (
        !item.canRevoke ||
        !item.revocableRoles?.length ||
        (revokeRole && !item.revocableRoles.includes(revokeRole))
      ) {
        setRevokeRole("");
        setRevokeReason("");
      }
      setNotice(
        pending && !onRestore
          ? "The original save was recorded. Current status is refreshed; review it before any further action. No student was advanced automatically."
          : "Current save status checked and refreshed. Review the evidence and sign-offs. If the outcome is unclear, ask a primary admin to check. Do not repeat the decision.",
      );
    } catch {
      const message = uncertainIds.has(selectedId)
        ? "The original save is still unconfirmed. This student remains locked against repeat actions. Ask a primary admin to check it. You can work on another student."
        : "Status could not be refreshed. No new action was submitted. If this continues, ask a primary admin to check.";
      setError(
        resolutionDraft?.reason
          ? message + " Inspect the pending save again to recover your reason for the same request."
          : message,
      );
    } finally {
      lock.current = false;
      setActivity("");
    }
  };
  return (
    <section className="clearance-desk" aria-label="Clearance workspace" aria-busy={busy}>
      <DeskNavigationGuard dirty={dirty} />
      <header className="clearance-desk__header">
        <div>
          <h2>Clearance desk</h2>
          <p>
            {termLabel} · {templateLabel}
          </p>
        </div>
        <div className="clearance-desk__count">
          <strong>{completed}</strong>
          <span>sign-offs on this page</span>
        </div>
      </header>
      {/* A failed read announces its error. Keep the case guidance available without a second alert. */}
      {fenceMessage &&
        (error ? (
          <p className="clearance-desk__banner">{fenceMessage}</p>
        ) : (
          <p role="status" className="clearance-desk__banner">
            {fenceMessage}
          </p>
        ))}
      {preview && (
        <p className="clearance-desk__banner">
          Interactive preview · Fictional students only. No official clearance or saved student
          records.
        </p>
      )}
      <p className="clearance-desk__hint">
        {selected && mustRefresh
          ? "This student needs a status check before a new decision. Select another student to continue."
          : "Find a student, check their requirements, then save your sign-off and move to the next student."}
      </p>
      {uncertainIds.size > 0 && (
        <div className="clearance-desk__recovery" role="group" aria-label="Unconfirmed saves">
          {items
            .filter((item) => uncertainIds.has(item.id))
            .map((item) => (
              <button
                type="button"
                key={item.id}
                disabled={busy}
                onClick={() => select(item.id, true)}
              >
                Review unconfirmed save · {item.studentId}
              </button>
            ))}
        </div>
      )}
      <div role="status" aria-live="polite" className="clearance-desk__notice">
        {activity || notice}
      </div>
      {error && (
        <p role="alert" className="clearance-desk__error">
          {error}
        </p>
      )}
      <div className="clearance-desk__layout">
        <aside className="clearance-desk__queue" aria-label="Student queue">
          <label htmlFor="clearance-search">Find student</label>
          <input
            ref={search}
            id="clearance-search"
            type="search"
            autoComplete="off"
            placeholder="Student ID, name or program"
            value={query}
            disabled={busy}
            onChange={(event) => {
              resetApprovals();
              setQuery(event.target.value);
            }}
          />
          <label htmlFor="clearance-filter">Show</label>
          <select
            id="clearance-filter"
            value={filter}
            disabled={busy}
            onChange={(event) => {
              resetApprovals();
              setFilter(event.target.value as ClearanceFilter);
            }}
          >
            {Object.entries(labels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <p role="status">
            {visible.length} {visible.length === 1 ? "student" : "students"}
          </p>
          <ul>
            {visible.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={busy}
                  aria-current={selectedId === item.id ? "true" : undefined}
                  onClick={() => select(item.id)}
                >
                  <strong>{item.name}</strong>
                  <span>
                    {item.studentId} · {item.program} {item.year}
                  </span>
                  {uncertainIds.has(item.id) || blockedCaseIds.includes(item.id) ? (
                    <span className="clearance-desk__badge clearance-desk__badge--review">
                      {uncertainIds.has(item.id) ? "Check original save" : "Status check required"}
                    </span>
                  ) : (
                    <span
                      className={`clearance-desk__badge clearance-desk__badge--${caseStatus(item)}`}
                    >
                      {labels[caseStatus(item)]}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {!items.length ? (
            <p>No student records are available on this page.</p>
          ) : (
            !visible.length && <p>No matching students. Try a different name, ID or filter.</p>
          )}
        </aside>
        <div className="clearance-desk__detail">
          {selected ? (
            <>
              <header className="clearance-desk__student">
                <div>
                  <h3 ref={heading} tabIndex={-1}>
                    {selected.name}
                  </h3>
                  <p>
                    {selected.studentId} · {selected.program} · Year {selected.year}
                  </p>
                </div>
                <button ref={refreshButton} type="button" disabled={busy} onClick={refresh}>
                  {statusAction}
                </button>
                {printHrefForCase &&
                  !preview &&
                  !busy &&
                  !mustRefresh &&
                  manualRequirement === null && (
                    <a
                      href={printHrefForCase(selected.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open clearance slip <span className="sr-only"> in a new tab</span>
                    </a>
                  )}
              </header>
              {mustRefresh && (
                <p className="clearance-desk__banner">
                  Use {statusAction} to check this student’s current status without submitting a
                  decision. Do not repeat a save to check whether it went through.
                </p>
              )}
              {mustRefresh &&
                selected.canResolveRequests === true &&
                onInspectResolution &&
                onCancelPending && (
                  <section aria-label="Resolve pending save">
                    <h4>Resolve pending save</h4>
                    <p>
                      This dedicated permission can cancel another officer&apos;s pending save. It
                      never issues a clearance or retries a decision.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void resolvePending(false)}
                    >
                      Inspect pending save
                    </button>
                    {resolution?.caseId === selected.id && resolution.status === "pending" && (
                      <>
                        <p>
                          Pending request: {resolution.requestId}. Created: {resolution.createdAt}.
                          Expected version: {resolution.expectedVersion}; current version:{" "}
                          {resolution.observedVersion}.
                        </p>
                        <label>
                          Reason for cancellation
                          <textarea
                            value={resolutionReason}
                            maxLength={1000}
                            disabled={busy}
                            autoComplete="off"
                            onChange={(event) => {
                              setResolutionDraft({
                                requestId: resolution.requestId,
                                reason: event.target.value,
                              });
                              setResolutionConfirmed(false);
                            }}
                          />
                        </label>
                        <p>
                          Use a brief operational reason. Do not include sensitive personal
                          information.
                        </p>
                        <label>
                          <input
                            type="checkbox"
                            checked={resolutionConfirmed}
                            disabled={busy}
                            onChange={(event) => setResolutionConfirmed(event.target.checked)}
                          />
                          I confirm cancellation prevents the original save from executing, does NOT
                          issue a clearance, and does NOT retry it.
                        </label>
                        <button
                          type="button"
                          disabled={
                            busy ||
                            !resolutionConfirmed ||
                            !resolutionReason.trim() ||
                            resolutionReason.trim().length > 1000
                          }
                          onClick={() => void resolvePending(true)}
                        >
                          Cancel pending save
                        </button>
                      </>
                    )}
                  </section>
                )}
              <h4>Requirements</h4>
              <ul className="clearance-desk__requirements">
                {selected.evaluation.requirements.map((requirement) => (
                  <li key={requirement.id} tabIndex={-1}>
                    <div>
                      <strong>{requirement.label}</strong>
                      <span
                        className={`clearance-desk__badge clearance-desk__badge--${requirement.status}`}
                      >
                        {requirementLabels[requirement.status]}
                      </span>
                    </div>
                    {requirement.balanceCents !== null && (
                      <p>System-recorded balance: {money.format(requirement.balanceCents / 100)}</p>
                    )}
                    {requirement.status === "unknown" && (
                      <p>
                        Evidence is missing or not final. Verify the source before making a
                        decision.
                      </p>
                    )}
                    {requirement.override && (
                      <p>
                        {requirement.override.decision === "verify_manual"
                          ? "Manual verification"
                          : requirement.override.decision === "waive"
                            ? "Waiver"
                            : "Hold"}
                        : {requirement.override.reason} · {requirement.override.actor}
                      </p>
                    )}
                    {requirement.override?.decision === "verify_manual" && (
                      <p>
                        Basis: {requirement.override.evidenceDescription}. Original system evidence:{" "}
                        {requirement.evidenceStatus}. This is not a waived requirement.
                      </p>
                    )}
                    {onVerifyManual &&
                      canManuallyVerify(selected, requirement.id) &&
                      manualRequirement !== requirement.id && (
                        <button
                          type="button"
                          disabled={busy || mustRefresh || manualRequirement !== null}
                          aria-label={`Verify off-system: ${requirement.label}`}
                          onClick={() => {
                            setManualRequirement(requirement.id);
                            setReviewed(false);
                          }}
                        >
                          Verify off-system
                        </button>
                      )}
                    {manualRequirement === requirement.id && (
                      <form
                        className="clearance-desk__manual"
                        aria-label={`Verify ${requirement.label} off-system`}
                        onSubmit={(event) => {
                          event.preventDefault();
                          void verifyManual();
                        }}
                      >
                        <h5>Verify off-system completion</h5>
                        <p>
                          Record how you confirmed this requirement was completed. This is not a
                          waiver and does not change payment or attendance records. Existing
                          sign-offs will need renewed review.
                        </p>
                        <label htmlFor="manual-basis">Verification basis</label>
                        <select
                          ref={manualSelect}
                          id="manual-basis"
                          value={manualBasis}
                          disabled={busy || mustRefresh}
                          onChange={(event) => setManualBasis(event.target.value)}
                        >
                          <option>Evidence reviewed</option>
                          <option>Confirmation received</option>
                        </select>
                        <label htmlFor="manual-evidence">Evidence or confirmation reference</label>
                        <input
                          id="manual-evidence"
                          value={manualEvidence}
                          required
                          maxLength={450}
                          disabled={busy || mustRefresh}
                          autoComplete="off"
                          placeholder="Receipt reference or who confirmed the record"
                          onChange={(event) => setManualEvidence(event.target.value)}
                        />
                        <label htmlFor="manual-reason">Why manual verification is needed</label>
                        <textarea
                          id="manual-reason"
                          value={manualReason}
                          required
                          maxLength={500}
                          disabled={busy || mustRefresh}
                          rows={2}
                          placeholder="For example: payment collected offline, not yet recorded"
                          onChange={(event) => setManualReason(event.target.value)}
                        />
                        <label className="clearance-desk__manual-confirm">
                          <input
                            type="checkbox"
                            checked={manualConfirmed}
                            disabled={busy || mustRefresh}
                            onChange={(event) => setManualConfirmed(event.target.checked)}
                          />
                          I confirmed this student completed this specific requirement.
                        </label>
                        <small>
                          Record a brief reference only. Do not include passwords, full bank details
                          or private medical information.
                        </small>
                        <div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              if (
                                !manualDirty ||
                                window.confirm("Discard this unsaved verification?")
                              )
                                closeManual();
                            }}
                          >
                            Cancel verification
                          </button>
                          <button
                            className="clearance-desk__primary"
                            type="submit"
                            disabled={
                              busy ||
                              mustRefresh ||
                              !manualConfirmed ||
                              !manualEvidence.trim() ||
                              !manualReason.trim() ||
                              !canManuallyVerify(selected, requirement.id)
                            }
                          >
                            Save verification
                          </button>
                        </div>
                      </form>
                    )}
                    {requirement.staleOverride && (
                      <p>Previous override needs review because the evidence changed.</p>
                    )}
                  </li>
                ))}
              </ul>
              <section className="clearance-desk__signoffs" aria-label="Sign-off status">
                <h4>Sign-offs</h4>
                {selected.recordedSignoffs?.map(({ role, name, at }) => (
                  <p key={role}>
                    {selected.multipleSignoffs && `${role} · `}
                    Signed by {name} on {clearanceSignedDate(at)}
                    {selected.evaluation.staleSignoffRoles.includes(role) &&
                      " · Needs renewed review"}
                  </p>
                ))}
                {selected.evaluation.missingSignoffRoles
                  .filter((role) => !selected.evaluation.staleSignoffRoles.includes(role))
                  .map((role) => (
                    <p key={role}>{selected.multipleSignoffs && `${role} · `}Pending sign-off</p>
                  ))}
              </section>
              {onRevoke &&
                selected.canRevoke === true &&
                (selected.revocableRoles?.length ?? 0) > 0 && (
                  <section aria-label="Revoke recorded signature">
                    <h4>Revoke recorded signature</h4>
                    <p>
                      This dedicated permission records a revocation and preserves the original
                      signature in audit history.
                    </p>
                    <label>
                      Recorded signature
                      <select
                        aria-label="Recorded signature"
                        value={revokeRole}
                        disabled={busy || mustRefresh}
                        onChange={(event) => {
                          setRevokeRole(event.target.value);
                          setRevokeConfirmed(false);
                        }}
                      >
                        <option value="">Choose a recorded signature</option>
                        {selected.revocableRoles!.map((role) => (
                          <option key={role} value={role}>
                            {selected.multipleSignoffs ? role : "Sign-off"}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Revocation reason
                      <textarea
                        aria-label="Revocation reason"
                        value={revokeReason}
                        maxLength={1000}
                        disabled={busy || mustRefresh}
                        onChange={(event) => {
                          setRevokeReason(event.target.value);
                          setRevokeConfirmed(false);
                        }}
                      />
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={revokeConfirmed}
                        disabled={busy || mustRefresh}
                        onChange={(event) => setRevokeConfirmed(event.target.checked)}
                      />
                      I confirm revoking the selected signature for this student.
                    </label>
                    <button
                      type="button"
                      disabled={
                        busy ||
                        mustRefresh ||
                        !revokeRole ||
                        !revokeReason.trim() ||
                        !revokeConfirmed ||
                        manualRequirement !== null
                      }
                      onClick={() => void revoke()}
                    >
                      Revoke signature
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setRevokeRole("");
                        setRevokeReason("");
                        setRevokeConfirmed(false);
                      }}
                    >
                      Discard revocation details
                    </button>
                  </section>
                )}
              <footer className="clearance-desk__actions">
                <label>
                  <input
                    type="checkbox"
                    checked={reviewed}
                    disabled={
                      busy || !canSignCase(selected) || mustRefresh || manualRequirement !== null
                    }
                    onChange={(event) => setReviewed(event.target.checked)}
                  />
                  I checked this student&apos;s identity and requirements.
                </label>
                {!selected.evaluation.eligibleForSignoff && (
                  <p>Resolve outstanding requirements before signing off.</p>
                )}
                <div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const index = visible.findIndex((item) => item.id === selected.id);
                      const next = visible[index + 1];
                      if (next) select(next.id);
                      else if (select("")) search.current?.focus();
                    }}
                  >
                    Skip for now
                  </button>
                  {pendingSigningRoles(selected).map((role) => (
                    <button
                      key={role}
                      className="clearance-desk__primary"
                      type="button"
                      disabled={
                        busy ||
                        !canSignCase(selected) ||
                        !reviewed ||
                        mustRefresh ||
                        manualRequirement !== null
                      }
                      onClick={() => void sign(role)}
                    >
                      {selected.multipleSignoffs ? `Sign off · ${role}` : "Sign off"}
                    </button>
                  ))}
                </div>
              </footer>
            </>
          ) : !items.length ? (
            <p>
              There are no records to review here. Ask a setup officer to check this term’s roster
              and clearance records.
            </p>
          ) : selectedId ? (
            <div className="clearance-desk__empty">
              <h3>The selected student is outside these results</h3>
              <p>Choose a student from the queue or clear the search and filter to return.</p>
              <button type="button" disabled={busy} onClick={() => select(selectedId, true)}>
                Clear search and filter
              </button>
            </div>
          ) : (
            <div className="clearance-desk__empty">
              <h3>Ready for the next student</h3>
              <p>Search a student ID or choose someone from the queue.</p>
              <button type="button" onClick={() => search.current?.focus()}>
                Find student
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
