"use client";
import { useEffect, useRef, useState } from "react";
import "../../../../styles/admin-clearance-setup.css";
import { ClearanceConfiguration } from "./clearance-configuration";
import {
  CLEARANCE_SIGNOFF,
  newClearanceConfiguration,
  editableConfigurationDraft,
} from "../../../domain/clearance-configuration";
import type { OperatorBootstrap } from "../../../server/clearance/operator-http";
import type { ClearanceInitializationPlan } from "../../../server/clearance/initialization";
import { createOperatorClient } from "./operator-client";
import { usePageTitle } from "../ui/page-title";
import { Button, ButtonLink } from "../ui/buttons";
import { useUnsavedChangesGuard } from "../ui/guarded-link";
import { SetupProgress, StepHeading, setupSteps, type SetupStep } from "./setup-progress";
import {
  readRosterSetupRecovery,
  rosterRecoveryResolved,
} from "../settings/student-roster-section";

export { rosterRecoveryResolved };

type OperatorBootstrapWithRoster = OperatorBootstrap & {
  rosterSummary?: { revision: number; verifiedStudentCount: number };
};

export type OperatorRecovery = {
  rosterHandle?: string;
  initId?: string;
  pending?: "roster" | "initialization" | "configuration";
};

class RecoveryStorageError extends Error {
  constructor() {
    super("Recovery storage unavailable.");
    this.name = "RecoveryStorageError";
  }
}

const validId = (value: unknown) =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);

export function readOperatorRecovery(
  storage: Pick<Storage, "getItem">,
  key: string,
): OperatorRecovery {
  const raw = storage.getItem(key);
  if (raw === null) return {};
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid recovery record.");
  const v = value as OperatorRecovery;
  if (
    Object.keys(v).some((k) => !["rosterHandle", "initId", "pending"].includes(k)) ||
    (v.rosterHandle !== undefined && !validId(v.rosterHandle)) ||
    (v.initId !== undefined && !validId(v.initId)) ||
    (v.pending !== undefined &&
      !["roster", "initialization", "configuration"].includes(v.pending)) ||
    (v.pending === "roster" && !v.rosterHandle) ||
    (v.pending === "initialization" && !v.initId)
  )
    throw Error("Invalid recovery record.");
  return v;
}

export function writeOperatorRecovery(
  storage: Pick<Storage, "getItem" | "setItem">,
  key: string,
  value: OperatorRecovery,
) {
  const raw = JSON.stringify(value);
  try {
    storage.setItem(key, raw);
    if (storage.getItem(key) !== raw) throw new RecoveryStorageError();
  } catch {
    throw new RecoveryStorageError();
  }
}

const isBlockingRecovery = (value: OperatorRecovery) =>
  Boolean(value.initId || value.pending === "initialization" || value.pending === "configuration");

function hasPendingRosterStorage(sessionKey: string, clearanceSaved: OperatorRecovery): boolean {
  if (clearanceSaved.rosterHandle || clearanceSaved.pending === "roster") return true;
  if (!sessionKey) return false;
  try {
    const rosterSaved = readRosterSetupRecovery(sessionStorage, `fte-roster-setup:${sessionKey}`);
    return Boolean(rosterSaved.rosterHandle || rosterSaved.pending === "roster");
  } catch {
    return false;
  }
}

/** Mounted only by the disabled-by-default operator setup page. No credentials or permissions are created. */
export function ClearanceOperatorSetup({
  endpoint = "/api/admin/clearance/setup",
  deskAvailable = true,
  canManageRoster = true,
  deskHref = null,
}: {
  endpoint?: string;
  deskAvailable?: boolean;
  canManageRoster?: boolean;
  deskHref?: string | null;
}) {
  usePageTitle({
    title: "Clearance setup",
    parent: deskAvailable ? { label: "Clearance", href: "/admin/clearance" } : undefined,
  });
  return (
    <ClearanceOperatorSetupInner
      key={endpoint}
      endpoint={endpoint}
      deskAvailable={deskAvailable}
      canManageRoster={canManageRoster}
      deskHref={deskHref}
    />
  );
}

function ClearanceOperatorSetupInner({
  endpoint,
  deskAvailable,
  canManageRoster,
  deskHref,
}: {
  endpoint: string;
  deskAvailable: boolean;
  canManageRoster: boolean;
  deskHref: string | null;
}) {
  const [boot, setBoot] = useState<OperatorBootstrapWithRoster | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [reviewPolicy, setReviewPolicy] = useState(false),
    [selectPolicy, setSelectPolicy] = useState(false),
    [confirmInit, setConfirmInit] = useState(false);
  const [plan, setPlan] = useState<ClearanceInitializationPlan | null>(null),
    [initId, setInitId] = useState<string | null>(null),
    [initDone, setInitDone] = useState(false),
    [initUnknown, setInitUnknown] = useState(false),
    [confirmClearInit, setConfirmClearInit] = useState(false);
  const [dirty, setDirty] = useState(false),
    [discard, setDiscard] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [pendingRosterNotice, setPendingRosterNotice] = useState(false),
    [storageReady, setStorageReady] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const draftHeadingRef = useRef<HTMLHeadingElement>(null);
  const prevInitIdRef = useRef<string | null>(null);
  const recovery = useRef<OperatorRecovery>({});
  const recoveryKey = useRef("");
  const sessionKeyRef = useRef("");
  const lock = useRef(false);
  const mountEpoch = useRef(0);
  const [accessAttempt, setAccessAttempt] = useState(0);
  const api = createOperatorClient(endpoint);

  useEffect(() => {
    const prevInitId = prevInitIdRef.current;
    prevInitIdRef.current = initId;
    if (prevInitId && !initId) {
      headingRef.current?.focus();
    }
  }, [initId]);

  useUnsavedChangesGuard(dirty || busy);

  useEffect(() => {
    const epochRef = mountEpoch;
    const epoch = ++epochRef.current;
    lock.current = false;

    void api("bootstrap")
      .then((v) => {
        if (epochRef.current !== epoch) return;
        const key = `fte-clearance-setup:${v.sessionKey}`;
        recoveryKey.current = key;
        sessionKeyRef.current = v.sessionKey;
        try {
          const saved = readOperatorRecovery(sessionStorage, key);
          setPendingRosterNotice(hasPendingRosterStorage(v.sessionKey, saved));
          if (!saved.pending && saved.initId) saved.pending = "initialization";
          writeOperatorRecovery(sessionStorage, key, saved);
          recovery.current = saved;
          if (saved.initId) setInitId(saved.initId);
          setUncertain(isBlockingRecovery(saved));
          setStorageReady(true);
        } catch {
          setStorageReady(false);
          setError(
            "Recovery storage is unavailable. Changes are disabled to prevent duplicate operations.",
          );
        }
        setBoot({
          ...(v.result as Omit<OperatorBootstrapWithRoster, "sessionKey">),
          sessionKey: v.sessionKey,
        });
      })
      .catch(() => {
        if (epochRef.current !== epoch) return;
        setError("Setup is unavailable. Ask your SSC system administrator to check access.");
      });
    return () => {
      if (epochRef.current === epoch) epochRef.current = epoch + 1;
    };
  }, [endpoint, accessAttempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const booted = boot !== null;
  useEffect(() => {
    if (!booted) return;
    const target = window.location.hash.slice(1);
    if (!target.startsWith("clearance-step-")) return;
    const frame = requestAnimationFrame(() =>
      document.getElementById(target)?.scrollIntoView({ block: "start" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [booted]);

  function saveRecovery(next: OperatorRecovery) {
    try {
      const stored = readOperatorRecovery(sessionStorage, recoveryKey.current);
      const merged: OperatorRecovery = { ...next };
      if (merged.pending === "roster") delete merged.pending;
      if (!stored.rosterHandle) {
        delete merged.rosterHandle;
      } else {
        merged.rosterHandle = stored.rosterHandle;
      }
      writeOperatorRecovery(sessionStorage, recoveryKey.current, merged);
      recovery.current = merged;
      setPendingRosterNotice(hasPendingRosterStorage(sessionKeyRef.current, merged));
    } catch (e) {
      setStorageReady(false);
      setUncertain(true);
      setError("Recovery storage is unavailable. Changes are disabled; check the original result.");
      throw e;
    }
  }

  function resolveRecovery(kind: OperatorRecovery["pending"]) {
    const next = { ...recovery.current };
    if (next.pending === kind) delete next.pending;
    saveRecovery(next);
    setUncertain(isBlockingRecovery(recovery.current));
  }

  async function call(action: string, payload: Record<string, unknown> = {}, mutation = false) {
    if (lock.current || !boot) throw Error("Wait for the current operation.");
    if (mutation && (!storageReady || uncertain))
      throw Error("Resolve the original operation first.");
    const epoch = mountEpoch.current;
    lock.current = true;
    setBusy(true);
    if (storageReady) setError("");
    setMessage("");
    try {
      if (mutation) {
        const pending = action === "initialize" ? "initialization" : "configuration";
        saveRecovery({
          ...recovery.current,
          pending,
          ...(pending === "initialization" ? { initId: payload.requestId as string } : {}),
        });
        if (action === "initialize") {
          setInitId(payload.requestId as string);
        }
      }
      const v = await api(action, boot.sessionKey, payload);
      if (mountEpoch.current !== epoch) throw Error("Page closed.");
      if (mutation) {
        if (action === "initialize") {
          const next = { ...recovery.current };
          delete next.initId;
          delete next.pending;
          saveRecovery(next);
          setInitId(null);
          setInitUnknown(false);
          setConfirmClearInit(false);
        }
        resolveRecovery(recovery.current.pending);
      }
      return v.result;
    } catch (e) {
      if (mountEpoch.current === epoch && !(e instanceof RecoveryStorageError)) {
        setError(
          mutation || Boolean(initId)
            ? "This request could not be confirmed. Check the original operation below; do not submit it again."
            : "Setup request could not be completed. Check your connection and try again.",
        );
        if (mutation) setUncertain(true);
      }
      throw e;
    } finally {
      lock.current = false;
      if (mountEpoch.current === epoch) setBusy(false);
    }
  }

  async function reload(savedDraft = false) {
    if (dirty && !discard && !savedDraft) {
      setMessage(
        "Saved change confirmed. Your unsaved editor changes are retained; confirm discard before reloading.",
      );
      return;
    }
    try {
      const v = (await call("reload")) as Omit<OperatorBootstrapWithRoster, "sessionKey">;
      const activeChanged =
        (v.configuration.active?.digest ?? null) !== (boot?.configuration.active?.digest ?? null);
      setBoot({ ...v, sessionKey: boot!.sessionKey });
      setDirty(false);
      setDiscard(false);
      setReviewPolicy(false);
      setSelectPolicy(false);
      setPlan(null);
      setConfirmInit(false);
      if (activeChanged) setInitDone(false);
      if (!storageReady) {
        setError(
          "Recovery storage is unavailable. Changes are disabled to prevent duplicate operations.",
        );
        setMessage("Current saved configuration loaded in read-only mode.");
        return;
      }
      resolveRecovery("configuration");
      setMessage("Current saved configuration loaded. Review its revision before another change.");
    } catch {
      // The request boundary retains the original operation and displays its recovery error.
    }
  }

  const latest = boot?.configuration.versions.at(-1),
    approved = boot?.configuration.approvals.find((a) => a.revision === latest?.revision);
  const rosterSummary = boot?.rosterSummary;
  const emptyRoster = rosterSummary?.verifiedStudentCount === 0;
  const draft = latest
    ? editableConfigurationDraft(latest.draft, latest.revision + 1)
    : boot
      ? {
          ...newClearanceConfiguration(),
          termId: boot.termId,
          templateId: boot.templateId,
          revision: 1,
          term: boot.termLabel,
          applicableGroups: ["All verified students imported for this term"],
          signoffRoles: [CLEARANCE_SIGNOFF],
        }
      : null;
  const statusText = message || (!boot && !error ? "Checking setup access…" : "");
  const liveIsLatestApproved = Boolean(
    approved && boot?.configuration.active?.digest === approved.digest,
  );
  const steps = setupSteps({
    verifiedStudents: rosterSummary?.verifiedStudentCount ?? null,
    latestRevision: latest?.revision ?? null,
    approvedRevision: approved?.revision ?? null,
    liveRevision: boot?.configuration.active?.revision ?? null,
    liveIsLatestApproved,
    recordsCreated: initDone,
  });
  const step = (id: SetupStep["id"]) => steps.find((s) => s.id === id)!;
  const rosterLink = (label: string) =>
    canManageRoster ? (
      <>
        {/* Start a fresh document when switching scoped admin workspaces. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/admin/roster">{label}</a>
      </>
    ) : (
      label
    );

  return (
    <section className="clearance-operator-setup" aria-label="Clearance setup" aria-busy={busy}>
      <header className="clearance-setup-intro">
        <h2 ref={headingRef} tabIndex={-1}>
          Set up clearance{boot ? ` for ${boot.termLabel}` : ""}
        </h2>
        <p>
          Work through the steps in order. Each student gets one clearance record, and officers
          review students and sign off from the desk once requirements are met. The student list
          lives in {rosterLink("Student roster")}.
        </p>
      </header>
      {error && (
        <p role="alert" className="clearance-setup-callout" data-tone="danger">
          {error}
        </p>
      )}
      {!boot && error && (
        <nav aria-label="Clearance setup recovery" className="clearance-operator-setup__nav">
          <Button
            onClick={() => {
              setError("");
              setAccessAttempt((attempt) => attempt + 1);
            }}
          >
            Retry setup access
          </Button>
          {canManageRoster && (
            <ButtonLink variant="primary" href="/admin/roster">
              Open student roster
            </ButtonLink>
          )}
          {deskAvailable && (
            <ButtonLink variant={canManageRoster ? "ghost" : "primary"} href="/admin/clearance">
              Back to Clearance
            </ButtonLink>
          )}
          {!(canManageRoster && deskAvailable) && (
            <ButtonLink
              variant={canManageRoster || deskAvailable ? "ghost" : "primary"}
              href="/admin"
            >
              Go to Dashboard
            </ButtonLink>
          )}
        </nav>
      )}
      <p role="status" aria-live="polite" className="clearance-setup-status">
        {statusText}
      </p>
      {boot && (
        <>
          {uncertain && (
            <p
              className="clearance-operator-setup__notice clearance-setup-callout"
              data-tone="warning"
            >
              A change has an unconfirmed result, so editing is locked. Use &ldquo;Check if the last
              create finished&rdquo; in step 4, or reload the saved setup.
            </p>
          )}
          {pendingRosterNotice && (
            <p
              className="clearance-operator-setup__notice clearance-setup-callout"
              data-tone="info"
            >
              A student roster import from an earlier session is still waiting. Review it in{" "}
              {rosterLink("Student roster")}.
            </p>
          )}
          <SetupProgress steps={steps} />
          <div className="clearance-setup-toolbar">
            <button
              className="admin-ui-button admin-ui-button--secondary"
              type="button"
              disabled={busy || (dirty && !discard)}
              onClick={() => void reload()}
            >
              Reload saved setup
            </button>
            {dirty && (
              <label className="admin-ui-field clearance-setup-check">
                <input
                  type="checkbox"
                  checked={discard}
                  onChange={(e) => setDiscard(e.target.checked)}
                />
                Discard my unsaved checklist changes when reloading
              </label>
            )}
            <details className="clearance-setup-technical">
              <summary>Technical details</summary>
              <dl>
                <dt>Term</dt>
                <dd>{boot.termLabel}</dd>
                <dt>Template</dt>
                <dd>{boot.templateId}</dd>
                <dt>Latest checklist version</dt>
                <dd>{latest?.revision ?? "none"}</dd>
                <dt>Live version</dt>
                <dd>{boot.configuration.active?.revision ?? "none"}</dd>
              </dl>
            </details>
          </div>

          <section
            id="clearance-step-roster"
            className="clearance-setup-step"
            data-state={step("roster").state}
            aria-labelledby="clearance-step-roster-title"
          >
            <div id="clearance-step-roster-title">
              <StepHeading step={step("roster")} number={1} />
            </div>
            <p>
              Clearance covers every verified student on this term&apos;s roster.{" "}
              {rosterSummary
                ? `${rosterSummary.verifiedStudentCount} verified ${rosterSummary.verifiedStudentCount === 1 ? "student is" : "students are"} on the roster.`
                : ""}
            </p>
            {emptyRoster && (
              <p
                className="clearance-operator-setup__notice clearance-setup-callout"
                data-tone="warning"
              >
                No verified students are imported for this term yet. Import and confirm the roster
                in {rosterLink("Student roster")} before approving a checklist.
              </p>
            )}
            {canManageRoster ? (
              <>
                {/* Start a fresh document when switching scoped admin workspaces. */}
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a
                  className={`admin-ui-button admin-ui-button--${step("roster").state === "next" ? "primary" : "secondary"} clearance-setup-step__action`}
                  href="/admin/roster"
                >
                  Open student roster
                </a>
              </>
            ) : (
              <p className="clearance-operator-setup__hint">
                Ask a council admin to import the roster.
              </p>
            )}
          </section>

          <section
            id="clearance-step-checklist"
            className="clearance-setup-step"
            data-state={step("checklist").state}
            aria-labelledby="clearance-step-checklist-title"
          >
            <div id="clearance-step-checklist-title">
              <StepHeading step={step("checklist")} number={2} headingRef={draftHeadingRef} />
            </div>
            <p className="clearance-operator-setup__hint">
              List what each student must complete (payments, attendance). Saving keeps a draft;
              nothing goes live yet.
            </p>
            {draft && (
              <ClearanceConfiguration
                key={`${boot.sessionKey}:${latest?.revision ?? 0}`}
                headingLevel={3}
                initialDraft={draft}
                sourceCatalog={boot.sourceCatalog ?? { payments: [], attendance: [] }}
                paymentPolicy={boot.paymentPolicy}
                disabled={busy || uncertain || !storageReady}
                onDirtyChange={() => {
                  setDirty(true);
                  setDiscard(false);
                }}
                onSaveDraft={async (value) => {
                  await call(
                    "stage_configuration",
                    { draft: value, expectedRevision: latest?.revision ?? 0 },
                    true,
                  );
                  setDirty(false);
                  await reload(true);
                  draftHeadingRef.current?.focus();
                }}
              />
            )}
          </section>

          <section
            id="clearance-step-approve"
            className="clearance-setup-step"
            data-state={step("approve").state}
            aria-labelledby="clearance-step-approve-title"
          >
            <div id="clearance-step-approve-title">
              <StepHeading step={step("approve")} number={3} />
            </div>
            <p>
              Approving locks this exact checklist together with the roster in{" "}
              {rosterLink("Student roster")}. Making it live lets you create student records.
            </p>
            {!latest && (
              <p className="clearance-operator-setup__hint">Save a checklist in step 2 first.</p>
            )}
            {latest && (
              <div className="clearance-setup-review">
                <dl>
                  <dt>Version</dt>
                  <dd>
                    {latest.revision} · {latest.draft.planning.termLabel}
                  </dd>
                  <dt>Requirements</dt>
                  <dd>{latest.draft.template.requirements.map((r) => r.label).join(", ")}</dd>
                </dl>
                <label className="admin-ui-field clearance-setup-check">
                  <input
                    type="checkbox"
                    disabled={
                      busy || uncertain || !storageReady || dirty || !!approved || emptyRoster
                    }
                    checked={reviewPolicy}
                    onChange={(e) => setReviewPolicy(e.target.checked)}
                  />
                  I checked this exact checklist and the student roster
                </label>
                <button
                  className="admin-ui-button admin-ui-button--primary"
                  type="button"
                  disabled={
                    busy ||
                    uncertain ||
                    !storageReady ||
                    dirty ||
                    !reviewPolicy ||
                    !!approved ||
                    emptyRoster
                  }
                  onClick={() =>
                    void call(
                      "approve_configuration",
                      { revision: latest.revision, draftDigest: latest.digest, confirmed: true },
                      true,
                    )
                      .then(() => reload())
                      .catch(() => {})
                  }
                >
                  Approve checklist
                </button>
              </div>
            )}
            {approved && (
              <div className="clearance-setup-review">
                <label className="admin-ui-field clearance-setup-check">
                  <input
                    type="checkbox"
                    disabled={
                      busy ||
                      uncertain ||
                      !storageReady ||
                      dirty ||
                      boot.configuration.active?.digest === approved.digest
                    }
                    checked={selectPolicy}
                    onChange={(e) => setSelectPolicy(e.target.checked)}
                  />
                  Use approved version {approved.revision} for this term
                </label>
                <button
                  className="admin-ui-button admin-ui-button--primary"
                  type="button"
                  disabled={
                    busy ||
                    uncertain ||
                    !storageReady ||
                    dirty ||
                    !selectPolicy ||
                    boot.configuration.active?.digest === approved.digest
                  }
                  onClick={() =>
                    void call(
                      "publish_configuration",
                      {
                        revision: approved.revision,
                        approvedDigest: approved.digest,
                        expectedActiveDigest: boot.configuration.active?.digest ?? null,
                        confirmed: true,
                      },
                      true,
                    )
                      .then(() => {
                        setPlan(null);
                        setConfirmInit(false);
                        setInitDone(false);
                        return reload();
                      })
                      .catch(() => {})
                  }
                >
                  Make checklist live
                </button>
              </div>
            )}
          </section>

          <section
            id="clearance-step-records"
            className="clearance-setup-step"
            data-state={step("records").state}
            aria-labelledby="clearance-step-records-title"
          >
            <div id="clearance-step-records-title">
              <StepHeading step={step("records")} number={4} />
            </div>
            <p>
              Creates one empty clearance record per student on the roster. Nothing is marked paid,
              attended or signed, and students who already have a record keep it.
            </p>
            <button
              className="admin-ui-button admin-ui-button--secondary"
              type="button"
              disabled={
                busy || uncertain || !storageReady || !boot.configuration.active || initDone
              }
              onClick={() =>
                void call("plan_initialization")
                  .then((v) => {
                    setPlan(v as ClearanceInitializationPlan);
                    setConfirmInit(false);
                  })
                  .catch(() => {})
              }
            >
              Preview students
            </button>
            {plan && (
              <div className="clearance-setup-review">
                <p>
                  {plan.studentIds.length} verified{" "}
                  {plan.studentIds.length === 1 ? "student" : "students"} will get a record
                  (checklist version {plan.revision}, roster version {plan.rosterRevision}).
                </p>
                <details>
                  <summary>Show student IDs</summary>
                  <ul>
                    {plan.studentIds.map((id) => (
                      <li key={id}>{id}</li>
                    ))}
                  </ul>
                </details>
                <label className="admin-ui-field clearance-setup-check">
                  <input
                    type="checkbox"
                    disabled={busy || uncertain || !storageReady || initDone}
                    checked={confirmInit}
                    onChange={(e) => setConfirmInit(e.target.checked)}
                  />
                  I checked these students and want to create their clearance records
                </label>
                <button
                  className="admin-ui-button admin-ui-button--primary"
                  type="button"
                  disabled={busy || uncertain || !storageReady || !confirmInit || initDone}
                  onClick={() => {
                    if (lock.current) return;
                    const requestId = crypto.randomUUID();
                    void call(
                      "initialize",
                      { requestId, plan, reviewedExactStudents: true, initializeEmptyCases: true },
                      true,
                    )
                      .then(() => {
                        setInitDone(true);
                        setConfirmInit(false);
                        setMessage(
                          "Clearance records created. Officers review students and sign off from the desk once requirements are met.",
                        );
                      })
                      .catch(() => {});
                  }}
                >
                  Create clearance records
                </button>
              </div>
            )}
            {initId && (
              <button
                className="admin-ui-button admin-ui-button--secondary"
                type="button"
                disabled={busy}
                onClick={() =>
                  void call("recover_initialization", { requestId: initId })
                    .then((v) => {
                      const status = (v as { status?: string }).status;
                      if (status === "committed") {
                        setInitDone(true);
                        setConfirmInit(false);
                        const saved = { ...recovery.current };
                        delete saved.initId;
                        if (saved.pending === "initialization") delete saved.pending;
                        saveRecovery(saved);
                        setInitId(null);
                        setInitUnknown(false);
                        setConfirmClearInit(false);
                        resolveRecovery("initialization");
                        setMessage("The last create finished. Clearance records are ready.");
                      } else {
                        setInitUnknown(status === "unknown");
                        setConfirmClearInit(false);
                        setMessage("The last create is still unconfirmed. Do not repeat it.");
                      }
                    })
                    .catch(() => {})
                }
              >
                Check if the last create finished
              </button>
            )}
            {initId && initUnknown && (
              <div className="clearance-setup-review" data-tone="warning">
                <label className="admin-ui-field clearance-setup-check">
                  <input
                    type="checkbox"
                    disabled={busy || !storageReady}
                    checked={confirmClearInit}
                    onChange={(e) => setConfirmClearInit(e.target.checked)}
                  />
                  I checked the existing records and want to clear this unfinished request without
                  repeating it
                </label>
                <button
                  className="admin-ui-button admin-ui-button--secondary"
                  type="button"
                  disabled={busy || !storageReady || !confirmClearInit}
                  onClick={() => {
                    try {
                      const saved = { ...recovery.current };
                      delete saved.initId;
                      if (saved.pending === "initialization") delete saved.pending;
                      saveRecovery(saved);
                      resolveRecovery("initialization");
                      setInitId(null);
                      setInitUnknown(false);
                      setConfirmClearInit(false);
                      setPlan(null);
                      setConfirmInit(false);
                      setMessage(
                        "Unfinished request cleared. Reload the saved setup before continuing.",
                      );
                    } catch {
                      // Recovery storage failure already updates storageReady, uncertain, and error.
                    }
                  }}
                >
                  Clear unfinished request
                </button>
              </div>
            )}
            {initDone && (
              <p className="clearance-setup-callout" data-tone="success">
                Clearance records are ready.{" "}
                {deskHref && (
                  <>
                    {/* Start a fresh document when switching scoped admin workspaces. */}
                    <a href={deskHref}>Open the signing desk</a>.{" "}
                  </>
                )}
                Officers review students and sign off from the desk once requirements are met.
                Settings → Officer accounts controls access.
              </p>
            )}
          </section>
        </>
      )}
    </section>
  );
}
