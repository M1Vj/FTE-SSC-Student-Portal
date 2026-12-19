"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import "../../../../styles/admin-clearance-setup.css";
import { createOperatorClient, OperatorRequestError } from "../clearance/operator-client";
import { ButtonLink } from "@/components/admin/ui/buttons";
import { CsvImportGuide } from "../shared/csv-import-guide";
import { PageTitle } from "@/components/admin/ui/page-title";
import { MAX_ROSTER_PREVIEW_ROWS } from "@/domain/student-roster-import";
import {
  MAX_ROSTER_BATCH_ROWS,
  MAX_ROSTER_FILE_BYTES,
  buildRosterCsvTemplate,
  columnIndexToLetters,
  detectRosterColumns,
  mapRosterSheetRows,
  parseRosterFileBytes,
  RosterFileParseError,
  type ParsedRosterWorkbook,
  type RosterColumnMapping,
} from "@/domain/roster-file-parser";

type Row = {
  id: string;
  name: string;
  studentId: string;
  correction: string;
  exclude: boolean;
  reason: string;
  evidence: string;
};

type PreviewReviewedRow = {
  row: number;
  input: { studentId?: string; name?: string };
  normalizedId: string | null;
  status: "needs_review" | "existing_id_candidate" | "new_id_candidate";
  problems: string[];
};

type Preview = {
  sourceDigest: string;
  unresolvedCount: number;
  candidateCount: number;
  reviewed?: PreviewReviewedRow[];
  excludedRows?: number[];
};

type RosterIdentity = { studentId: string; name: string };
type RosterMembership = { termId: string; studentId: string };

type RosterBootstrapResult = {
  termId: string;
  templateId: string;
  termLabel: string;
  roster: {
    revision: number;
    identities: RosterIdentity[];
    memberships: RosterMembership[];
  };
  pendingHandles?: string[];
};

type RosterBootstrap = RosterBootstrapResult & { sessionKey: string };

type RosterView = {
  handle: string;
  status: string;
  digest?: string;
  rows?: { sourceRow: number; studentId: string; name: string }[];
  confirmationAllowed?: boolean;
  newIdentities?: number;
  newMemberships?: number;
  receipt?: {
    status?: string;
    requestId?: string;
    planId?: string;
    digest?: string;
    revision?: number;
    insertedIdentities?: number;
    insertedMemberships?: number;
    historicalReceipt?: boolean;
  };
};

export type RosterSetupRecovery = {
  rosterHandle?: string;
  pending?: "roster";
  dismissedHandles?: string[];
};

const MAX_DISMISSED_HANDLES = 50;
const PAGE_SIZE = 50;
const PAGINATION_THRESHOLD = 25;
const SAVED_LIST_PAGE_SIZE = 50;
const DEFAULT_EVIDENCE_FALLBACK = "Manual roster entry";

function fileBatchLabel(index: number, rowCount: number) {
  const start = index * MAX_ROSTER_BATCH_ROWS + 1;
  const end = Math.min((index + 1) * MAX_ROSTER_BATCH_ROWS, rowCount);
  const range =
    start === end
      ? `row ${start.toLocaleString()}`
      : `rows ${start.toLocaleString()}–${end.toLocaleString()}`;
  return `Batch ${index + 1} (${range})`;
}

const validId = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);

class RecoveryStorageError extends Error {
  constructor() {
    super("Recovery storage unavailable.");
    this.name = "RecoveryStorageError";
  }
}

export function readRosterSetupRecovery(
  storage: Pick<Storage, "getItem">,
  key: string,
): RosterSetupRecovery {
  const raw = storage.getItem(key);
  if (raw === null) return {};
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw Error("Invalid recovery record.");
  }
  const v = value as RosterSetupRecovery;
  if (
    Object.keys(v).some((k) => !["rosterHandle", "pending", "dismissedHandles"].includes(k)) ||
    (v.rosterHandle !== undefined && !validId(v.rosterHandle)) ||
    (v.pending !== undefined && v.pending !== "roster") ||
    (v.pending === "roster" && !v.rosterHandle) ||
    (v.dismissedHandles !== undefined &&
      (!Array.isArray(v.dismissedHandles) ||
        v.dismissedHandles.length > MAX_DISMISSED_HANDLES ||
        new Set(v.dismissedHandles).size !== v.dismissedHandles.length ||
        v.dismissedHandles.some((h) => !validId(h))))
  ) {
    throw Error("Invalid recovery record.");
  }
  return v;
}

export function writeRosterSetupRecovery(
  storage: Pick<Storage, "getItem" | "setItem">,
  key: string,
  value: RosterSetupRecovery,
) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw Error("Invalid recovery record.");
  }
  if (
    Object.keys(value).some((k) => !["rosterHandle", "pending", "dismissedHandles"].includes(k)) ||
    (value.rosterHandle !== undefined && !validId(value.rosterHandle)) ||
    (value.pending !== undefined && value.pending !== "roster") ||
    (value.pending === "roster" && !value.rosterHandle) ||
    (value.dismissedHandles !== undefined &&
      (!Array.isArray(value.dismissedHandles) || value.dismissedHandles.some((h) => !validId(h))))
  ) {
    throw Error("Invalid recovery record.");
  }
  const normalized: RosterSetupRecovery = {
    ...(value.rosterHandle !== undefined ? { rosterHandle: value.rosterHandle } : {}),
    ...(value.pending !== undefined ? { pending: value.pending } : {}),
    ...(value.dismissedHandles !== undefined
      ? {
          dismissedHandles: [...new Set(value.dismissedHandles)].slice(-MAX_DISMISSED_HANDLES),
        }
      : {}),
  };
  const raw = JSON.stringify(normalized);
  try {
    storage.setItem(key, raw);
    if (storage.getItem(key) !== raw) throw new RecoveryStorageError();
  } catch {
    throw new RecoveryStorageError();
  }
}

export function migrateLegacyClearanceRosterRecovery(
  storage: Pick<Storage, "getItem" | "setItem"> & Partial<Pick<Storage, "removeItem">>,
  sessionKey: string,
): RosterSetupRecovery {
  const rosterKey = `fte-roster-setup:${sessionKey}`;
  const current = readRosterSetupRecovery(storage, rosterKey);
  const legacyKey = `fte-clearance-setup:${sessionKey}`;
  const legacyRaw = storage.getItem(legacyKey);
  if (legacyRaw === null) return current;

  let parsed: unknown;
  try {
    parsed = JSON.parse(legacyRaw);
  } catch {
    throw new RecoveryStorageError();
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new RecoveryStorageError();
  }
  const legacyRecord = parsed as Record<string, unknown>;
  if (
    Object.keys(legacyRecord).some((k) => !["rosterHandle", "initId", "pending"].includes(k)) ||
    (legacyRecord.rosterHandle !== undefined && !validId(legacyRecord.rosterHandle)) ||
    (legacyRecord.initId !== undefined && !validId(legacyRecord.initId)) ||
    (legacyRecord.pending !== undefined &&
      (typeof legacyRecord.pending !== "string" ||
        !["roster", "initialization", "configuration"].includes(legacyRecord.pending))) ||
    (legacyRecord.pending === "roster" && !validId(legacyRecord.rosterHandle)) ||
    (legacyRecord.pending === "initialization" && !validId(legacyRecord.initId))
  ) {
    throw new RecoveryStorageError();
  }

  if (current.rosterHandle) return current;
  if (!validId(legacyRecord.rosterHandle)) return current;

  const migrated: RosterSetupRecovery = {
    ...(current.dismissedHandles?.length ? { dismissedHandles: current.dismissedHandles } : {}),
    rosterHandle: legacyRecord.rosterHandle,
    pending: "roster",
  };
  writeRosterSetupRecovery(storage, rosterKey, migrated);

  const nextLegacy: Record<string, unknown> = { ...legacyRecord };
  delete nextLegacy.rosterHandle;
  if (nextLegacy.pending === "roster") {
    delete nextLegacy.pending;
  }
  try {
    if (Object.keys(nextLegacy).length === 0 && typeof storage.removeItem === "function") {
      storage.removeItem(legacyKey);
      if (storage.getItem(legacyKey) !== null) throw new RecoveryStorageError();
    } else {
      const nextRaw = JSON.stringify(nextLegacy);
      storage.setItem(legacyKey, nextRaw);
      if (storage.getItem(legacyKey) !== nextRaw) throw new RecoveryStorageError();
    }
  } catch {
    throw new RecoveryStorageError();
  }

  return migrated;
}

export function rosterRecoveryResolved(
  value: Pick<RosterView, "status" | "confirmationAllowed"> & { handle?: string },
) {
  return (
    value.status === "applied" || (value.status === "review" && value.confirmationAllowed === true)
  );
}

function recoveryWithDismissed(
  base: RosterSetupRecovery,
  extra?: Partial<RosterSetupRecovery>,
): RosterSetupRecovery {
  const dismissed = base.dismissedHandles?.length
    ? { dismissedHandles: base.dismissedHandles }
    : {};
  return { ...dismissed, ...extra };
}

const PREVIEW_STATUS_LABELS: Record<string, string> = {
  needs_review: "Needs review",
  existing_id_candidate: "Matches existing student",
  new_id_candidate: "Will be added after confirmation",
};

const PREVIEW_PROBLEM_LABELS: Record<string, string> = {
  missing_id: "Missing student ID",
  invalid_id: "Invalid student ID format",
  payment_id_incompatible: "Use only letters, numbers, or dashes (max 40 characters)",
  missing_name: "Missing student name",
  invalid_name: "Invalid student name",
  duplicate_import_id: "Duplicate student ID in this list",
  ambiguous_reference_id: "Matches multiple saved records",
  name_conflict: "Name differs from the saved student record",
  unverified_directory_match: "Does not match a saved record",
};

const describePreviewStatus = (status: string) =>
  PREVIEW_STATUS_LABELS[status] ?? status.replaceAll("_", " ");

const describePreviewProblem = (problem: string) =>
  PREVIEW_PROBLEM_LABELS[problem] ?? problem.replaceAll("_", " ");

const makeRow = (id: string, init?: Partial<Omit<Row, "id">>): Row => ({
  id,
  name: init?.name ?? "",
  studentId: init?.studentId ?? "",
  correction: init?.correction ?? "",
  exclude: init?.exclude ?? false,
  reason: init?.reason ?? "",
  evidence: init?.evidence ?? "",
});

const STORAGE_UNAVAILABLE_MSG =
  "Browser storage is unavailable. Reload or use a standard browser window to import.";

const cleanNote = (value: string) =>
  value
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

/** Manages verified term student IDs and memberships in Settings with Excel/CSV import and durable recovery. */
export function StudentRosterSection({
  connected = true,
  operatorAuthorized = true,
  canAccessSettings = true,
  clearanceFallbackHref = "/admin/clearance/setup",
  endpoint = "/api/admin/settings/roster",
  embedded = false,
}: {
  connected?: boolean;
  operatorAuthorized?: boolean;
  canAccessSettings?: boolean;
  clearanceFallbackHref?: "/admin/clearance" | "/admin/clearance/setup";
  endpoint?: string;
  embedded?: boolean;
}) {
  const parent = canAccessSettings
    ? { label: "Settings", href: "/admin/settings" }
    : clearanceFallbackHref === "/admin/clearance"
      ? { label: "Clearance", href: "/admin/clearance" }
      : { label: "Clearance setup", href: "/admin/clearance/setup" };
  return (
    <>
      {!embedded && <PageTitle title="Student roster" parent={parent} />}
      <StudentRosterSectionInner
        key={`${connected}:${operatorAuthorized}:${endpoint}`}
        connected={connected}
        operatorAuthorized={operatorAuthorized}
        canAccessSettings={canAccessSettings}
        clearanceFallbackHref={clearanceFallbackHref}
        endpoint={endpoint}
      />
    </>
  );
}

function StudentRosterSectionInner({
  connected,
  operatorAuthorized,
  canAccessSettings,
  clearanceFallbackHref,
  endpoint,
}: {
  connected: boolean;
  operatorAuthorized: boolean;
  canAccessSettings: boolean;
  clearanceFallbackHref: "/admin/clearance" | "/admin/clearance/setup";
  endpoint: string;
}) {
  const nextRowId = useRef(1);
  const createRow = (init?: Partial<Omit<Row, "id">>) =>
    makeRow(`row-${++nextRowId.current}`, init);

  const [boot, setBoot] = useState<RosterBootstrap | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [rows, setRows] = useState<Row[]>(() => [makeRow("row-1")]);
  const [sourceNote, setSourceNote] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewDirty, setPreviewDirty] = useState(false);
  const [roster, setRoster] = useState<RosterView | null>(null);
  const [appliedReceipt, setAppliedReceipt] = useState<
    (RosterView & { fileBatch?: string }) | null
  >(null);
  const [confirmRoster, setConfirmRoster] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [storageReady, setStorageReady] = useState(false);

  // Excel/CSV import state
  const [parsedFile, setParsedFile] = useState<ParsedRosterWorkbook | null>(null);
  const [columnMapping, setColumnMapping] = useState<RosterColumnMapping | null>(null);
  const [fileBatch, setFileBatch] = useState(0);
  const [loadedBatch, setLoadedBatch] = useState<string | null>(null);
  const [fileSourceNote, setFileSourceNote] = useState("");
  const [fileMode, setFileMode] = useState<"replace" | "append">("replace");
  const [fileError, setFileError] = useState("");
  const [parsingFile, setParsingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Large-list search, filter, and pagination state
  const [rowSearch, setRowSearch] = useState("");
  const [rowFilter, setRowFilter] = useState<"all" | "needs_review" | "excluded">("all");
  const [rowPage, setRowPage] = useState(1);
  const [savedSearch, setSavedSearch] = useState("");
  const [savedPage, setSavedPage] = useState(1);
  const [stagedSearch, setStagedSearch] = useState("");
  const [stagedPage, setStagedPage] = useState(1);

  const recovery = useRef<RosterSetupRecovery>({});
  const stagedBatch = useRef<{ handle: string; label: string } | null>(null);
  const recoveryKey = useRef("");
  const lock = useRef(false);
  const mountEpoch = useRef(0);

  const id = useId();
  const previewHintId = `${id}-preview-hint`;
  const stageHintId = `${id}-stage-hint`;

  const verifyHeadingRef = useRef<HTMLHeadingElement>(null);
  const rosterHeadingRef = useRef<HTMLHeadingElement>(null);
  const receiptHeadingRef = useRef<HTMLHeadingElement>(null);
  const pendingVerifyFocusRef = useRef(false);
  const pendingReceiptCloseFocusRef = useRef(false);
  const prevBootRef = useRef<RosterBootstrap | null>(null);
  const prevRosterHandleRef = useRef<string | null>(null);
  const prevReceiptOpenRef = useRef(false);

  const api = createOperatorClient(endpoint);

  useEffect(() => {
    const epochRef = mountEpoch;
    const epoch = ++epochRef.current;
    lock.current = false;

    if (!connected || !operatorAuthorized) {
      return () => {
        if (epochRef.current === epoch) epochRef.current = epoch + 1;
      };
    }

    void api("bootstrap")
      .then((v) => {
        if (epochRef.current !== epoch) return;
        const result = v.result as RosterBootstrapResult;
        const key = `fte-roster-setup:${v.sessionKey}`;
        recoveryKey.current = key;
        try {
          let saved = migrateLegacyClearanceRosterRecovery(sessionStorage, v.sessionKey);
          if (saved.rosterHandle && !saved.pending) {
            saved = { ...saved, pending: "roster" };
          }
          const dismissedSet = new Set(saved.dismissedHandles ?? []);
          const activePending = Array.isArray(result.pendingHandles)
            ? result.pendingHandles.find((h) => validId(h) && !dismissedSet.has(h))
            : undefined;
          if (!saved.rosterHandle && activePending) {
            saved = recoveryWithDismissed(saved, {
              rosterHandle: activePending,
              pending: "roster",
            });
          }
          writeRosterSetupRecovery(sessionStorage, key, saved);
          recovery.current = saved;
          if (saved.rosterHandle) {
            setRoster({ handle: saved.rosterHandle, status: "unconfirmed" });
          }
          setUncertain(Boolean(saved.pending || saved.rosterHandle));
          setStorageReady(true);
        } catch {
          setStorageReady(false);
          setUncertain(true);
          setError(STORAGE_UNAVAILABLE_MSG);
        }
        setBoot({ ...result, sessionKey: v.sessionKey });
      })
      .catch(() => {
        if (epochRef.current !== epoch) return;
        setError("Student roster is unavailable or this account lacks permission.");
      });

    return () => {
      if (epochRef.current === epoch) epochRef.current = epoch + 1;
    };
  }, [connected, operatorAuthorized, endpoint]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasNonEmptyRows = useMemo(
    () =>
      rows.some((r) =>
        Boolean(
          r.name.trim() ||
            r.studentId.trim() ||
            r.correction.trim() ||
            r.exclude ||
            r.reason.trim() ||
            r.evidence.trim(),
        ),
      ),
    [rows],
  );

  const hasUnsavedImportWork =
    connected &&
    operatorAuthorized &&
    Boolean(boot) &&
    !roster &&
    (preview !== null || parsedFile !== null || rows.length > 1 || hasNonEmptyRows);

  useEffect(() => {
    if (!hasUnsavedImportWork) return;
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedImportWork]);

  useEffect(() => {
    const hadBoot = prevBootRef.current !== null;
    const prevHandle = prevRosterHandleRef.current;
    const prevReceipt = prevReceiptOpenRef.current;
    prevBootRef.current = boot;
    prevRosterHandleRef.current = roster?.handle ?? null;
    prevReceiptOpenRef.current = Boolean(appliedReceipt);

    if (!boot || !hadBoot) return;

    const shouldRestoreVerifyFocus = pendingVerifyFocusRef.current;
    pendingVerifyFocusRef.current = false;
    const shouldRestoreReceiptFocus = pendingReceiptCloseFocusRef.current;
    pendingReceiptCloseFocusRef.current = false;

    if (!prevReceipt && appliedReceipt) {
      receiptHeadingRef.current?.focus();
    } else if (roster && roster.handle !== prevHandle) {
      rosterHeadingRef.current?.focus();
    } else if (prevReceipt && !appliedReceipt && (roster || shouldRestoreReceiptFocus)) {
      if (roster) rosterHeadingRef.current?.focus();
      else verifyHeadingRef.current?.focus();
    } else if (prevHandle && !roster && !appliedReceipt) {
      verifyHeadingRef.current?.focus();
    } else if (shouldRestoreVerifyFocus) {
      verifyHeadingRef.current?.focus();
    }
  }, [boot, roster, appliedReceipt, preview, rows.length]);

  function saveRecovery(next: RosterSetupRecovery) {
    try {
      writeRosterSetupRecovery(sessionStorage, recoveryKey.current, next);
      recovery.current = next;
    } catch (e) {
      setStorageReady(false);
      setUncertain(true);
      setError("Browser storage is unavailable. Check the original result before trying again.");
      throw e;
    }
  }

  function resolveRecovery(kind: RosterSetupRecovery["pending"]) {
    const next = { ...recovery.current };
    if (next.pending === kind) delete next.pending;
    saveRecovery(next);
    setUncertain(Boolean(next.pending));
  }

  async function finishAppliedRoster(next: RosterView, epoch: number) {
    if (recovery.current.rosterHandle || recovery.current.pending) {
      saveRecovery(recoveryWithDismissed(recovery.current));
    }
    setUncertain(false);
    setRoster(null);
    setPreview(null);
    setPreviewDirty(false);
    setRows([createRow()]);
    setLoadedBatch(null);
    setSourceNote("");
    setFileError("");
    setRowSearch("");
    setRowFilter("all");
    setRowPage(1);
    setConfirmRoster(false);
    const batch = stagedBatch.current;
    stagedBatch.current = null;
    setAppliedReceipt(batch?.handle === next.handle ? { ...next, fileBatch: batch.label } : next);
    try {
      const refreshed = await api("reload", boot!.sessionKey);
      if (mountEpoch.current !== epoch) return;
      const nextBoot = refreshed.result as RosterBootstrapResult;
      setBoot({ ...nextBoot, sessionKey: boot!.sessionKey });
      const dismissedSet = new Set(recovery.current.dismissedHandles ?? []);
      const nextPending = Array.isArray(nextBoot.pendingHandles)
        ? nextBoot.pendingHandles.find((h) => validId(h) && !dismissedSet.has(h))
        : undefined;
      if (nextPending) {
        const recovered = recoveryWithDismissed(recovery.current, {
          rosterHandle: nextPending,
          pending: "roster",
        });
        saveRecovery(recovered);
        setRoster({ handle: nextPending, status: "unconfirmed" });
        setUncertain(true);
        setMessage(
          "Roster imported, and another pending import was found. Check its result below before starting a new import.",
        );
        return;
      }
      setMessage("Student roster imported for this term.");
    } catch (e) {
      if (mountEpoch.current === epoch && !(e instanceof RecoveryStorageError)) {
        setError("Roster imported, but the list could not refresh. Click Check saved roster.");
      }
    }
  }

  async function call(action: string, payload: Record<string, unknown> = {}, mutation = false) {
    if (lock.current || !boot) throw Error("Wait for the current operation.");
    if (mutation && (!storageReady || uncertain)) {
      throw Error("Resolve the pending import first.");
    }
    const epoch = mountEpoch.current;
    lock.current = true;
    setBusy(true);
    if (storageReady) setError("");
    setMessage("");
    try {
      if (mutation) {
        saveRecovery(
          recoveryWithDismissed(recovery.current, {
            pending: "roster",
            rosterHandle: payload.handle as string,
          }),
        );
        if (action === "stage_roster") {
          setRoster({ handle: payload.handle as string, status: "pending" });
        }
      }
      const v = await api(action, boot.sessionKey, payload);
      if (mountEpoch.current !== epoch) throw Error("Page closed.");
      if (mutation) {
        const rosterResult = v.result as RosterView;
        if (action === "stage_roster") {
          if (rosterRecoveryResolved(rosterResult)) resolveRecovery("roster");
          else setUncertain(true);
        } else {
          resolveRecovery(recovery.current.pending);
        }
      }
      return v.result;
    } catch (e) {
      if (mountEpoch.current === epoch && !(e instanceof RecoveryStorageError)) {
        if (
          action === "stage_roster" &&
          e instanceof OperatorRequestError &&
          (e.status === 400 || e.status === 409)
        ) {
          saveRecovery(recoveryWithDismissed(recovery.current));
          stagedBatch.current = null;
          setUncertain(false);
          setRoster(null);
          setConfirmRoster(false);
          if (e.status === 409) {
            setPreview(null);
            setPreviewDirty(false);
            setRowSearch("");
            setRowFilter("all");
            setRowPage(1);
            setRows((old) =>
              old.map((r) => ({ ...r, correction: "", exclude: false, reason: "" })),
            );
          }
          setError(e.message);
        } else if (
          action === "preview_roster" &&
          e instanceof OperatorRequestError &&
          (e.status === 400 || e.status === 409)
        ) {
          if (e.status === 409) {
            setPreview(null);
            setPreviewDirty(false);
            setRowSearch("");
            setRowFilter("all");
            setRowPage(1);
            setRows((old) =>
              old.map((r) => ({ ...r, correction: "", exclude: false, reason: "" })),
            );
          }
          setError(e.message);
        } else {
          setError(
            mutation || roster !== null
              ? "This request could not be confirmed. Check the original operation below; do not submit it again."
              : "Request could not be completed. Check your connection and try again.",
          );
          if (mutation) setUncertain(true);
        }
      }
      throw e;
    } finally {
      lock.current = false;
      if (mountEpoch.current === epoch) setBusy(false);
    }
  }

  async function inspectOriginalRoster() {
    if (lock.current || !boot || !roster) return;
    const targetHandle = roster.handle;
    const epoch = mountEpoch.current;
    lock.current = true;
    setBusy(true);
    if (storageReady) setError("");
    setMessage("");
    try {
      const v = await api("inspect_roster", boot.sessionKey, { handle: targetHandle });
      if (mountEpoch.current !== epoch) return;
      const next = { ...(v.result as RosterView), handle: targetHandle };
      if (next.status === "applied") {
        await finishAppliedRoster(next, epoch);
      } else {
        if (rosterRecoveryResolved(next)) {
          resolveRecovery("roster");
          setConfirmRoster(false);
        }
        setRoster(next);
        setStagedSearch("");
        setStagedPage(1);
        if (next.status === "review" && next.confirmationAllowed) {
          setMessage("Staged list is ready. Review and confirm import below.");
        } else if (next.status === "expired") {
          setMessage("This draft expired and was not imported. Dismiss it to start a new import.");
        } else if (next.status === "unknown") {
          setMessage("This draft was not saved on the server. Dismiss it to start a new import.");
        } else {
          setMessage("This import is still pending. Do not submit a duplicate.");
        }
      }
    } catch (e) {
      if (mountEpoch.current === epoch && !(e instanceof RecoveryStorageError)) {
        setError(
          "This request could not be confirmed. Check the original operation below; do not submit it again.",
        );
      }
    } finally {
      lock.current = false;
      if (mountEpoch.current === epoch) setBusy(false);
    }
  }

  async function confirmRosterImport() {
    if (lock.current || !boot || !roster || !storageReady || uncertain) return;
    const targetHandle = roster.handle;
    const targetDigest = roster.digest;
    const epoch = mountEpoch.current;
    lock.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      saveRecovery(
        recoveryWithDismissed(recovery.current, {
          pending: "roster",
          rosterHandle: targetHandle,
        }),
      );
      const v = await api("confirm_roster", boot.sessionKey, {
        handle: targetHandle,
        digest: targetDigest,
        reviewedExactIds: true,
        confirmedImport: true,
      });
      if (mountEpoch.current !== epoch) return;
      const next = { ...(v.result as RosterView), handle: targetHandle };
      setConfirmRoster(false);
      if (next.status === "applied") {
        await finishAppliedRoster(next, epoch);
      } else {
        if (rosterRecoveryResolved(next)) {
          resolveRecovery("roster");
        } else {
          setUncertain(true);
        }
        setRoster(next);
        if (next.status === "expired") {
          setMessage("This draft expired and was not imported. Dismiss it to start a new import.");
        } else if (next.status === "pending") {
          setMessage(
            "Import is still processing. Click Check original roster result before retrying.",
          );
        } else if (next.status === "unknown") {
          setMessage("This draft was not found on the server. Dismiss it to start a new import.");
        } else {
          setMessage("Import did not complete. Check the status below.");
        }
      }
    } catch (e) {
      if (mountEpoch.current === epoch && !(e instanceof RecoveryStorageError)) {
        setError(
          "This request could not be confirmed. Check the original operation below; do not submit it again.",
        );
        setUncertain(true);
      }
    } finally {
      lock.current = false;
      if (mountEpoch.current === epoch) setBusy(false);
    }
  }

  async function reload() {
    try {
      const v = (await call("reload")) as RosterBootstrapResult;
      setBoot({ ...v, sessionKey: boot!.sessionKey });
      if (!storageReady) {
        setError(STORAGE_UNAVAILABLE_MSG);
        setMessage("Saved roster loaded (read-only).");
        return;
      }
      const dismissedSet = new Set(recovery.current.dismissedHandles ?? []);
      const activePending = Array.isArray(v.pendingHandles)
        ? v.pendingHandles.find((h) => validId(h) && !dismissedSet.has(h))
        : undefined;
      if (!recovery.current.rosterHandle && activePending) {
        const recovered = recoveryWithDismissed(recovery.current, {
          rosterHandle: activePending,
          pending: "roster",
        });
        saveRecovery(recovered);
        setRoster({ handle: activePending, status: "unconfirmed" });
        setUncertain(true);
        setMessage(
          "Saved roster loaded. Check the pending import below before starting a new one.",
        );
        return;
      }
      setMessage("Saved roster refreshed.");
    } catch {
      // Request boundary handles errors.
    }
  }

  function dismissCurrentHandle(noticeText: string) {
    if (
      busy ||
      !storageReady ||
      !roster ||
      (roster.status !== "expired" && roster.status !== "unknown")
    )
      return;
    const nextDismissed = [
      ...(recovery.current.dismissedHandles ?? []).filter((h) => h !== roster.handle),
      roster.handle,
    ].slice(-MAX_DISMISSED_HANDLES);
    const dismissedSet = new Set(nextDismissed);
    const nextPending = Array.isArray(boot?.pendingHandles)
      ? boot.pendingHandles.find((h) => validId(h) && !dismissedSet.has(h))
      : undefined;
    try {
      if (nextPending) {
        saveRecovery({
          dismissedHandles: nextDismissed,
          rosterHandle: nextPending,
          pending: "roster",
        });
        setRoster({ handle: nextPending, status: "unconfirmed" });
        setUncertain(true);
        setConfirmRoster(false);
        setMessage(`${noticeText} Another pending import was found; check its result below.`);
      } else {
        saveRecovery({
          dismissedHandles: nextDismissed,
        });
        setUncertain(false);
        setRoster(null);
        setConfirmRoster(false);
        setMessage(noticeText);
      }
    } catch {
      // Recovery storage failure updates error state.
    }
  }

  async function handleFileSelect(file: File | null) {
    setFileError("");
    if (!file) return;
    setParsingFile(true);
    try {
      if (file.size > MAX_ROSTER_FILE_BYTES) {
        throw new RosterFileParseError("This file is larger than 10 MB. Split it and try again.");
      }
      const buffer = await file.arrayBuffer();
      const workbook = await parseRosterFileBytes(new Uint8Array(buffer), file.name);
      setParsedFile(workbook);
      setColumnMapping(workbook.suggestedMapping);
      setFileBatch(0);
      const defaultNote = cleanNote(file.name) || DEFAULT_EVIDENCE_FALLBACK;
      setFileSourceNote(defaultNote);
      setFileMode(hasNonEmptyRows ? "append" : "replace");
    } catch (err) {
      setParsedFile(null);
      setColumnMapping(null);
      setFileError(
        err instanceof RosterFileParseError
          ? err.message
          : "Could not read that file. Upload an Excel (.xlsx) or CSV (.csv) file.",
      );
    } finally {
      setParsingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const activeSheet = useMemo(() => {
    if (!parsedFile || !columnMapping) return null;
    return parsedFile.sheets[columnMapping.sheetIndex] ?? parsedFile.sheets[0] ?? null;
  }, [parsedFile, columnMapping]);

  const mappedFile = useMemo(() => {
    if (!activeSheet || !columnMapping) return null;
    return mapRosterSheetRows(activeSheet, columnMapping, fileSourceNote);
  }, [activeSheet, columnMapping, fileSourceNote]);

  const fileRowCount = mappedFile?.rows.length ?? 0;
  const batchCount = Math.ceil(fileRowCount / MAX_ROSTER_BATCH_ROWS);
  const batchIndex = fileBatch < batchCount ? fileBatch : 0;
  const batchStart = batchIndex * MAX_ROSTER_BATCH_ROWS;
  const batchRows = mappedFile?.rows.slice(batchStart, batchStart + MAX_ROSTER_BATCH_ROWS) ?? [];
  const oversizedFileRow = batchRows.some(
    (row) => row.studentId.length > 200 || row.name.length > 200,
  );
  const mappedColumns = columnMapping
    ? [
        columnMapping.studentIdColumn,
        ...(columnMapping.nameMode === "full"
          ? [columnMapping.fullNameColumn]
          : [
              columnMapping.lastNameColumn,
              columnMapping.firstNameColumn,
              columnMapping.middleNameColumn,
              columnMapping.suffixColumn,
            ]),
      ].filter((column) => column >= 0)
    : [];
  const overlappingColumns = new Set(mappedColumns).size !== mappedColumns.length;

  const columnOptions = useMemo(() => {
    if (!activeSheet || !columnMapping) return [];
    const headerRow = columnMapping.hasHeader
      ? (activeSheet.rows[columnMapping.headerRowIndex] ?? [])
      : [];
    return Array.from({ length: activeSheet.columnCount }, (_, i) => {
      const letter = columnIndexToLetters(i);
      const label = (headerRow[i] ?? "").trim();
      return {
        index: i,
        label: label ? `${letter}: ${label}` : `Column ${letter}`,
      };
    });
  }, [activeSheet, columnMapping]);

  function loadImportedRows() {
    if (
      !parsedFile ||
      !mappedFile ||
      batchRows.length === 0 ||
      mappedFile.exceedsLimit ||
      overlappingColumns ||
      oversizedFileRow
    ) {
      return;
    }
    const existing = fileMode === "append" && hasNonEmptyRows ? rows : [];
    const combinedCount = existing.length + batchRows.length;
    if (combinedCount > MAX_ROSTER_BATCH_ROWS) {
      setFileError(
        `Combined list has ${combinedCount.toLocaleString()} students. Use Replace current list to load this batch within the ${MAX_ROSTER_BATCH_ROWS.toLocaleString()}-student limit.`,
      );
      return;
    }
    const effectiveNote = cleanNote(fileSourceNote) || cleanNote(parsedFile.fileName);
    const loadedRows = batchRows.map((entry) =>
      createRow({
        studentId: entry.studentId,
        name: entry.name,
        evidence: entry.evidence || effectiveNote,
      }),
    );
    const loaded =
      existing.length === 0
        ? `${fileBatchLabel(batchIndex, fileRowCount)} from ${parsedFile.fileName}`
        : null;
    setRows([...existing, ...loadedRows]);
    setLoadedBatch(loaded);
    setPreview(null);
    setPreviewDirty(false);
    setConfirmRoster(false);
    setAppliedReceipt(null);
    setRowSearch("");
    setRowFilter("all");
    setRowPage(1);
    if (batchCount <= 1) {
      setParsedFile(null);
      setColumnMapping(null);
    }
    setFileError("");
    setMessage(
      loaded
        ? "Click Preview roster to check the list."
        : `Loaded ${loadedRows.length.toLocaleString()} ${loadedRows.length === 1 ? "student" : "students"} from ${parsedFile.fileName}. Click Preview roster to check the list.`,
    );
  }

  const effectiveEvidenceForRow = (row: Row) =>
    cleanNote(row.evidence) || cleanNote(sourceNote) || DEFAULT_EVIDENCE_FALLBACK;

  const rosterInput = () => ({
    termId: boot!.termId,
    rows: rows.map((r) => ({ name: r.name, studentId: r.studentId })),
    resolutions: preview
      ? rows.flatMap<
          | { row: number; action: "exclude"; reason: string; evidenceReference: string }
          | {
              row: number;
              action: "correct_id";
              studentId: string;
              reason: string;
              evidenceReference: string;
            }
        >((r, i) =>
          r.exclude
            ? [
                {
                  row: i + 1,
                  action: "exclude",
                  reason: r.reason.trim(),
                  evidenceReference: effectiveEvidenceForRow(r),
                },
              ]
            : r.correction.trim()
              ? [
                  {
                    row: i + 1,
                    action: "correct_id",
                    studentId: r.correction.trim(),
                    reason: r.reason.trim(),
                    evidenceReference: effectiveEvidenceForRow(r),
                  },
                ]
              : [],
        )
      : [],
    ...(preview ? { expectedSourceDigest: preview.sourceDigest } : {}),
  });

  const updateRow = (rowId: string, change: Partial<Row>) => {
    if (
      change.name !== undefined ||
      change.studentId !== undefined ||
      change.correction !== undefined ||
      change.exclude !== undefined
    ) {
      setLoadedBatch(null);
    }
    setRows((old) =>
      old.map((r) =>
        r.id === rowId
          ? {
              ...r,
              ...change,
              ...(change.exclude === true ? { correction: "" } : {}),
            }
          : r,
      ),
    );
    if (
      preview !== null &&
      (change.correction !== undefined ||
        change.exclude !== undefined ||
        change.reason !== undefined ||
        change.evidence !== undefined)
    ) {
      setPreviewDirty(true);
    }
    setConfirmRoster(false);
    setAppliedReceipt(null);
  };

  const excludedRowSet = useMemo(
    () => new Set(preview?.excludedRows ?? []),
    [preview?.excludedRows],
  );
  const reviewedRowMap = useMemo(() => {
    const map = new Map<number, PreviewReviewedRow>();
    for (const item of preview?.reviewed ?? []) map.set(item.row, item);
    return map;
  }, [preview?.reviewed]);

  const missingDecisionReason = useMemo(
    () => rows.some((r) => (r.exclude || Boolean(r.correction.trim())) && !r.reason.trim()),
    [rows],
  );
  const previewValidationHint =
    preview && missingDecisionReason
      ? "Enter a reason for each corrected or excluded row before previewing again."
      : "";
  const stageValidationReasons: string[] = [];
  if (preview) {
    if (previewDirty) {
      stageValidationReasons.push("Click Preview roster corrections to apply your edits.");
    }
    if (missingDecisionReason) {
      stageValidationReasons.push("Add a reason for every corrected or excluded row.");
    }
    if (preview.candidateCount < 1) {
      stageValidationReasons.push("At least 1 student is required.");
    }
    if (preview.unresolvedCount > 0) {
      stageValidationReasons.push(
        `Fix or exclude the ${preview.unresolvedCount} flagged ${preview.unresolvedCount === 1 ? "row" : "rows"} and preview again.`,
      );
    }
  }
  const canPreviewCorrections =
    !busy && !uncertain && storageReady && !roster && (!preview || !missingDecisionReason);
  const canStageRoster =
    Boolean(preview) &&
    !busy &&
    !uncertain &&
    storageReady &&
    !roster &&
    !previewDirty &&
    !missingDecisionReason &&
    (preview?.candidateCount ?? 0) >= 1 &&
    (preview?.unresolvedCount ?? 0) === 0;

  const indexedRows = useMemo(() => rows.map((row, index) => ({ row, rowNum: index + 1 })), [rows]);

  const filteredRows = useMemo(() => {
    const query = rowSearch.trim().toLowerCase();
    return indexedRows.filter(({ row, rowNum }) => {
      if (preview && rowFilter === "needs_review") {
        const rev = reviewedRowMap.get(rowNum);
        if (!rev || rev.status !== "needs_review" || excludedRowSet.has(rowNum)) return false;
      } else if (preview && rowFilter === "excluded") {
        if (!excludedRowSet.has(rowNum)) return false;
      }
      if (!query) return true;
      return (
        row.name.toLowerCase().includes(query) ||
        row.studentId.toLowerCase().includes(query) ||
        row.correction.toLowerCase().includes(query) ||
        String(rowNum) === query
      );
    });
  }, [indexedRows, preview, rowFilter, rowSearch, reviewedRowMap, excludedRowSet]);

  const showRowControls = rows.length > PAGINATION_THRESHOLD;
  const totalRowPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safeRowPage = Math.min(rowPage, totalRowPages);
  const visibleRows = showRowControls
    ? filteredRows.slice((safeRowPage - 1) * PAGE_SIZE, safeRowPage * PAGE_SIZE)
    : indexedRows;

  const filteredSavedIdentities = useMemo(() => {
    const all = boot?.roster.identities ?? [];
    const q = savedSearch.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (s) => s.studentId.toLowerCase().includes(q) || s.name.toLowerCase().includes(q),
    );
  }, [boot?.roster.identities, savedSearch]);

  const totalSavedPages = Math.max(
    1,
    Math.ceil(filteredSavedIdentities.length / SAVED_LIST_PAGE_SIZE),
  );
  const safeSavedPage = Math.min(savedPage, totalSavedPages);
  const visibleSavedIdentities =
    (boot?.roster.identities.length ?? 0) > SAVED_LIST_PAGE_SIZE
      ? filteredSavedIdentities.slice(
          (safeSavedPage - 1) * SAVED_LIST_PAGE_SIZE,
          safeSavedPage * SAVED_LIST_PAGE_SIZE,
        )
      : filteredSavedIdentities;

  const filteredStagedRows = useMemo(() => {
    const all = roster?.rows ?? [];
    const q = stagedSearch.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (s) => s.studentId.toLowerCase().includes(q) || s.name.toLowerCase().includes(q),
    );
  }, [roster?.rows, stagedSearch]);

  const totalStagedPages = Math.max(1, Math.ceil(filteredStagedRows.length / SAVED_LIST_PAGE_SIZE));
  const safeStagedPage = Math.min(stagedPage, totalStagedPages);
  const visibleStagedRows =
    (roster?.rows?.length ?? 0) > SAVED_LIST_PAGE_SIZE
      ? filteredStagedRows.slice(
          (safeStagedPage - 1) * SAVED_LIST_PAGE_SIZE,
          safeStagedPage * SAVED_LIST_PAGE_SIZE,
        )
      : filteredStagedRows;

  const backHref = canAccessSettings ? "/admin/settings" : clearanceFallbackHref;
  const backLabel = canAccessSettings
    ? "Back to settings"
    : clearanceFallbackHref === "/admin/clearance"
      ? "Back to clearance"
      : "Back to clearance setup";
  const statusText = message || (!boot && !error ? "Loading roster…" : "");

  return (
    <section
      className={
        !connected || !operatorAuthorized
          ? "clearance-operator-setup admin-settings-roster admin-settings-roster--disconnected"
          : "clearance-operator-setup admin-settings-roster"
      }
      aria-label="Student roster"
      aria-busy={busy}
    >
      <h2>Student roster</h2>
      {!connected ? (
        <p role="status">
          Student roster management is not connected yet for this term. Ask your SSC system
          administrator to enable it.
        </p>
      ) : !operatorAuthorized ? (
        <p role="status">
          This account does not have access to manage the student roster for this term.
        </p>
      ) : null}
      {connected && operatorAuthorized && (
        <p className="clearance-operator-setup__hint">
          Upload an Excel (.xlsx) or CSV student list for this term, or enter students below.
        </p>
      )}
      <nav aria-label="Roster navigation" className="clearance-operator-setup__nav">
        <ButtonLink
          variant={!connected || !operatorAuthorized ? "primary" : "secondary"}
          href={backHref}
        >
          {backLabel}
        </ButtonLink>
        {!connected && canAccessSettings && (
          <ButtonLink variant="secondary" href="/admin/settings?tab=accounts">
            Officer accounts
          </ButtonLink>
        )}
        {connected && operatorAuthorized && (
          <ButtonLink href="/admin/clearance/setup">Open clearance setup</ButtonLink>
        )}
      </nav>
      {connected && operatorAuthorized && (
        <>
          {error && <p role="alert">{error}</p>}
          <p role="status" aria-live="polite">
            {statusText}
          </p>
          {!boot && error && <p>No student records loaded.</p>}
          {boot && (
            <>
              <p>
                Term: <strong>{boot.termLabel}</strong> · Roster revision: {boot.roster.revision} ·
                Verified students: {boot.roster.identities.length.toLocaleString()}
              </p>
              <button
                className="admin-ui-button admin-ui-button--secondary"
                type="button"
                disabled={busy}
                onClick={() => void reload()}
              >
                Check saved roster
              </button>
              {boot.roster.identities.length > 0 ? (
                <details>
                  <summary>
                    Verified students ({boot.roster.identities.length.toLocaleString()})
                  </summary>
                  {boot.roster.identities.length > SAVED_LIST_PAGE_SIZE && (
                    <div className="roster-toolbar">
                      <label className="admin-ui-field roster-toolbar__search">
                        Search saved students
                        <input
                          type="search"
                          placeholder="Search by ID or name"
                          value={savedSearch}
                          onChange={(e) => {
                            setSavedSearch(e.target.value);
                            setSavedPage(1);
                          }}
                        />
                      </label>
                    </div>
                  )}
                  <ul className="roster-list-scroll">
                    {visibleSavedIdentities.map((student) => (
                      <li key={student.studentId}>
                        {student.studentId} · {student.name}
                      </li>
                    ))}
                  </ul>
                  {boot.roster.identities.length > SAVED_LIST_PAGE_SIZE && (
                    <div className="roster-pagination">
                      <span>
                        Page {safeSavedPage} of {totalSavedPages} (
                        {filteredSavedIdentities.length.toLocaleString()} matching)
                      </span>
                      <div className="roster-pagination__buttons">
                        <button
                          className="admin-ui-button admin-ui-button--secondary"
                          type="button"
                          disabled={safeSavedPage <= 1}
                          onClick={() => setSavedPage((p) => Math.max(1, p - 1))}
                        >
                          Previous
                        </button>
                        <button
                          className="admin-ui-button admin-ui-button--secondary"
                          type="button"
                          disabled={safeSavedPage >= totalSavedPages}
                          onClick={() => setSavedPage((p) => Math.min(totalSavedPages, p + 1))}
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </details>
              ) : (
                <p className="clearance-operator-setup__hint">
                  No students imported for this term yet.
                </p>
              )}
              {uncertain && storageReady && (
                <p className="clearance-operator-setup__notice">
                  A roster change has an unconfirmed result. Mutation controls are locked. Check the
                  original operation below before importing again.
                </p>
              )}
              <h2 ref={verifyHeadingRef} tabIndex={-1}>
                Verify and import students
              </h2>
              <fieldset disabled={busy || uncertain || !storageReady || !!roster || parsingFile}>
                <legend>Student rows</legend>
                <div aria-live="polite" aria-atomic="true">
                  {loadedBatch && <p>Loaded batch: {loadedBatch}</p>}
                </div>

                {!preview && (
                  <div className="roster-import-card" aria-label="Import from Excel or CSV">
                    <div className="roster-import-card__actions">
                      <label className="admin-ui-field roster-import-card__file">
                        Import Excel (.xlsx) or CSV file
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".xlsx,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                          disabled={busy || uncertain || !storageReady || !!roster || parsingFile}
                          onChange={(e) => void handleFileSelect(e.target.files?.[0] ?? null)}
                        />
                      </label>
                    </div>
                    <CsvImportGuide
                      csv={buildRosterCsvTemplate()}
                      filename="student-roster-template.csv"
                      instructions={`Start a CSV file with the header below. Student ID and name are required. The source note is optional. Up to ${MAX_ROSTER_BATCH_ROWS.toLocaleString()} students per batch and ${MAX_ROSTER_PREVIEW_ROWS.toLocaleString()} per term.`}
                    />
                    {fileError && <p role="alert">{fileError}</p>}
                    {parsedFile && columnMapping && activeSheet && mappedFile && (
                      <>
                        <p>
                          <strong>{parsedFile.fileName}</strong>:{" "}
                          {mappedFile.exceedsLimit
                            ? `Over ${MAX_ROSTER_PREVIEW_ROWS.toLocaleString()} rows found. Use a file with ${MAX_ROSTER_PREVIEW_ROWS.toLocaleString()} or fewer students.`
                            : `${mappedFile.rows.length.toLocaleString()} ${mappedFile.rows.length === 1 ? "student" : "students"} ready to load.`}
                        </p>
                        {batchCount > 1 && !mappedFile.exceedsLimit && (
                          <div className="roster-import-card__actions">
                            <label className="admin-ui-field">
                              Import batch
                              <select
                                value={batchIndex}
                                onChange={(e) => {
                                  setFileBatch(Number(e.target.value));
                                  setFileError("");
                                }}
                              >
                                {Array.from({ length: batchCount }, (_, index) => (
                                  <option key={index} value={index}>
                                    {fileBatchLabel(index, fileRowCount)}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>
                        )}
                        {batchRows.length > 0 && (
                          <div className="roster-import-preview">
                            <table>
                              <thead>
                                <tr>
                                  <th>Student ID</th>
                                  <th>Name</th>
                                </tr>
                              </thead>
                              <tbody>
                                {batchRows.slice(0, 5).map((sample) => (
                                  <tr key={sample.sourceLine}>
                                    <td>{sample.studentId || "—"}</td>
                                    <td>{sample.name || "—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                        <label className="admin-ui-field">
                          File source note (optional)
                          <input
                            value={fileSourceNote}
                            maxLength={200}
                            placeholder="e.g. Registrar Enrollment List AY 2026-2027"
                            onChange={(e) => setFileSourceNote(e.target.value)}
                          />
                        </label>
                        {hasNonEmptyRows && (
                          <div
                            className="roster-toolbar__filters"
                            role="group"
                            aria-label="Import mode"
                          >
                            <button
                              type="button"
                              className="roster-filter-chip"
                              aria-pressed={fileMode === "replace"}
                              onClick={() => setFileMode("replace")}
                            >
                              Replace current list
                            </button>
                            <button
                              type="button"
                              className="roster-filter-chip"
                              aria-pressed={fileMode === "append"}
                              onClick={() => setFileMode("append")}
                            >
                              Add to current list
                            </button>
                          </div>
                        )}
                        <details>
                          <summary>Adjust sheet or columns</summary>
                          <div className="roster-mapping-grid">
                            {parsedFile.sheets.length > 1 && (
                              <label className="admin-ui-field">
                                Worksheet
                                <select
                                  value={columnMapping.sheetIndex}
                                  onChange={(e) => {
                                    const nextIdx = Number(e.target.value);
                                    const nextSheet = parsedFile.sheets[nextIdx];
                                    if (nextSheet) {
                                      setColumnMapping(detectRosterColumns(nextSheet, nextIdx));
                                      setFileBatch(0);
                                    }
                                  }}
                                >
                                  {parsedFile.sheets.map((s, idx) => (
                                    <option key={s.name} value={idx}>
                                      {s.name} ({s.rows.length.toLocaleString()} rows)
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                            <label className="admin-ui-field">
                              <input
                                type="checkbox"
                                checked={columnMapping.hasHeader}
                                onChange={(e) =>
                                  setColumnMapping({
                                    ...columnMapping,
                                    hasHeader: e.target.checked,
                                  })
                                }
                              />
                              File has a header row
                            </label>
                            {columnMapping.hasHeader && (
                              <label className="admin-ui-field">
                                Header row
                                <select
                                  value={columnMapping.headerRowIndex}
                                  onChange={(e) =>
                                    setColumnMapping({
                                      ...columnMapping,
                                      headerRowIndex: Number(e.target.value),
                                    })
                                  }
                                >
                                  {activeSheet.rows.slice(0, 20).map((_, index) => (
                                    <option key={index} value={index}>
                                      {index + 1}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                            <label className="admin-ui-field">
                              Student ID column
                              <select
                                value={columnMapping.studentIdColumn}
                                onChange={(e) =>
                                  setColumnMapping({
                                    ...columnMapping,
                                    studentIdColumn: Number(e.target.value),
                                  })
                                }
                              >
                                <option value={-1}>None</option>
                                {columnOptions.map((opt) => (
                                  <option key={opt.index} value={opt.index}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="admin-ui-field">
                              Name format
                              <select
                                value={columnMapping.nameMode}
                                onChange={(e) =>
                                  setColumnMapping({
                                    ...columnMapping,
                                    nameMode: e.target.value === "split" ? "split" : "full",
                                  })
                                }
                              >
                                <option value="full">Single full-name column</option>
                                <option value="split">Separate Last + First name columns</option>
                              </select>
                            </label>
                            {columnMapping.nameMode === "full" ? (
                              <label className="admin-ui-field">
                                Full name column
                                <select
                                  value={columnMapping.fullNameColumn}
                                  onChange={(e) =>
                                    setColumnMapping({
                                      ...columnMapping,
                                      fullNameColumn: Number(e.target.value),
                                    })
                                  }
                                >
                                  <option value={-1}>None</option>
                                  {columnOptions.map((opt) => (
                                    <option key={opt.index} value={opt.index}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ) : (
                              <>
                                <label className="admin-ui-field">
                                  Last name column
                                  <select
                                    value={columnMapping.lastNameColumn}
                                    onChange={(e) =>
                                      setColumnMapping({
                                        ...columnMapping,
                                        lastNameColumn: Number(e.target.value),
                                      })
                                    }
                                  >
                                    <option value={-1}>None</option>
                                    {columnOptions.map((opt) => (
                                      <option key={opt.index} value={opt.index}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className="admin-ui-field">
                                  First name column
                                  <select
                                    value={columnMapping.firstNameColumn}
                                    onChange={(e) =>
                                      setColumnMapping({
                                        ...columnMapping,
                                        firstNameColumn: Number(e.target.value),
                                      })
                                    }
                                  >
                                    <option value={-1}>None</option>
                                    {columnOptions.map((opt) => (
                                      <option key={opt.index} value={opt.index}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className="admin-ui-field">
                                  Middle name column (optional)
                                  <select
                                    value={columnMapping.middleNameColumn}
                                    onChange={(e) =>
                                      setColumnMapping({
                                        ...columnMapping,
                                        middleNameColumn: Number(e.target.value),
                                      })
                                    }
                                  >
                                    <option value={-1}>None</option>
                                    {columnOptions.map((opt) => (
                                      <option key={opt.index} value={opt.index}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className="admin-ui-field">
                                  Suffix column (optional)
                                  <select
                                    value={columnMapping.suffixColumn}
                                    onChange={(e) =>
                                      setColumnMapping({
                                        ...columnMapping,
                                        suffixColumn: Number(e.target.value),
                                      })
                                    }
                                  >
                                    <option value={-1}>None</option>
                                    {columnOptions.map((opt) => (
                                      <option key={opt.index} value={opt.index}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              </>
                            )}
                          </div>
                        </details>
                        <div className="roster-import-card__actions">
                          <button
                            className="admin-ui-button admin-ui-button--primary"
                            type="button"
                            disabled={
                              batchRows.length === 0 ||
                              mappedFile.exceedsLimit ||
                              overlappingColumns ||
                              oversizedFileRow
                            }
                            onClick={loadImportedRows}
                          >
                            Load {batchRows.length.toLocaleString()}{" "}
                            {batchRows.length === 1 ? "student" : "students"}
                          </button>
                          <button
                            className="admin-ui-button admin-ui-button--secondary"
                            type="button"
                            onClick={() => {
                              setParsedFile(null);
                              setColumnMapping(null);
                              setFileError("");
                            }}
                          >
                            Cancel file
                          </button>
                        </div>
                        {oversizedFileRow && (
                          <p role="alert">
                            A mapped student ID or name exceeds 200 characters. Fix the file or
                            check the column mapping before loading it.
                          </p>
                        )}
                        {overlappingColumns && (
                          <p role="alert">Choose a different column for each student field.</p>
                        )}
                      </>
                    )}
                  </div>
                )}

                <label className="admin-ui-field">
                  Source note (optional)
                  <input
                    value={sourceNote}
                    maxLength={200}
                    placeholder="Defaults to Manual roster entry"
                    onChange={(e) => {
                      setSourceNote(e.target.value);
                      if (preview !== null) setPreviewDirty(true);
                      setConfirmRoster(false);
                      setAppliedReceipt(null);
                    }}
                  />
                </label>

                {showRowControls && (
                  <div className="roster-toolbar">
                    <label className="admin-ui-field roster-toolbar__search">
                      Search loaded rows
                      <input
                        type="search"
                        placeholder="Search by student ID, name, or row #"
                        value={rowSearch}
                        onChange={(e) => {
                          setRowSearch(e.target.value);
                          setRowPage(1);
                        }}
                      />
                    </label>
                    {preview && (
                      <div
                        className="roster-toolbar__filters"
                        role="group"
                        aria-label="Filter rows"
                      >
                        <button
                          type="button"
                          className="roster-filter-chip"
                          aria-pressed={rowFilter === "all"}
                          onClick={() => {
                            setRowFilter("all");
                            setRowPage(1);
                          }}
                        >
                          All ({rows.length.toLocaleString()})
                        </button>
                        <button
                          type="button"
                          className="roster-filter-chip"
                          aria-pressed={rowFilter === "needs_review"}
                          onClick={() => {
                            setRowFilter("needs_review");
                            setRowPage(1);
                          }}
                        >
                          Needs review ({preview.unresolvedCount.toLocaleString()})
                        </button>
                        {excludedRowSet.size > 0 && (
                          <button
                            type="button"
                            className="roster-filter-chip"
                            aria-pressed={rowFilter === "excluded"}
                            onClick={() => {
                              setRowFilter("excluded");
                              setRowPage(1);
                            }}
                          >
                            Excluded ({excludedRowSet.size.toLocaleString()})
                          </button>
                        )}
                      </div>
                    )}
                    {!preview && (
                      <button
                        className="admin-ui-button admin-ui-button--secondary"
                        type="button"
                        onClick={() => {
                          setRows([createRow()]);
                          setLoadedBatch(null);
                          setRowSearch("");
                          setRowFilter("all");
                          setRowPage(1);
                          setConfirmRoster(false);
                          setAppliedReceipt(null);
                          setMessage("Cleared loaded rows.");
                        }}
                      >
                        Clear all rows
                      </button>
                    )}
                  </div>
                )}

                {visibleRows.length === 0 ? (
                  <p className="clearance-operator-setup__hint">
                    No rows match the current filter.
                  </p>
                ) : (
                  visibleRows.map(({ row: r, rowNum }) => {
                    const isExcluded = excludedRowSet.has(rowNum);
                    const reviewedRow = reviewedRowMap.get(rowNum);
                    return (
                      <fieldset
                        className="clearance-operator-setup__grid roster-row-fieldset"
                        key={r.id}
                      >
                        <legend>Source row {rowNum}</legend>
                        <label className="admin-ui-field">
                          Name
                          <input
                            value={r.name}
                            disabled={!!preview}
                            maxLength={160}
                            onChange={(e) => updateRow(r.id, { name: e.target.value })}
                          />
                        </label>
                        <label className="admin-ui-field">
                          Student ID
                          <input
                            value={r.studentId}
                            disabled={!!preview}
                            maxLength={40}
                            onChange={(e) => updateRow(r.id, { studentId: e.target.value })}
                          />
                        </label>
                        {preview && (isExcluded || reviewedRow) && (
                          <div className="clearance-operator-setup__review-note">
                            {isExcluded ? (
                              <p>
                                Status: <strong>Excluded from import</strong>
                              </p>
                            ) : (
                              reviewedRow && (
                                <>
                                  <p>
                                    Status:{" "}
                                    <strong>{describePreviewStatus(reviewedRow.status)}</strong>
                                    {reviewedRow.normalizedId
                                      ? ` · ID: ${reviewedRow.normalizedId}`
                                      : ""}
                                  </p>
                                  {reviewedRow.problems.length > 0 && (
                                    <ul>
                                      {reviewedRow.problems.map((problem) => (
                                        <li key={problem}>{describePreviewProblem(problem)}</li>
                                      ))}
                                    </ul>
                                  )}
                                </>
                              )
                            )}
                          </div>
                        )}
                        {preview && (
                          <>
                            <label className="admin-ui-field">
                              Corrected student ID
                              <input
                                value={r.correction}
                                disabled={r.exclude}
                                maxLength={40}
                                onChange={(e) => updateRow(r.id, { correction: e.target.value })}
                              />
                            </label>
                            <label className="admin-ui-field">
                              Reason (for correction or exclusion)
                              <input
                                value={r.reason}
                                maxLength={200}
                                onChange={(e) => updateRow(r.id, { reason: e.target.value })}
                              />
                            </label>
                            <label className="admin-ui-field">
                              <input
                                type="checkbox"
                                checked={r.exclude}
                                onChange={(e) => updateRow(r.id, { exclude: e.target.checked })}
                              />
                              Exclude this row
                            </label>
                          </>
                        )}
                        {!preview && rows.length > 1 && (
                          <button
                            className="admin-ui-button admin-ui-button--secondary"
                            type="button"
                            onClick={() => {
                              pendingVerifyFocusRef.current = true;
                              setRows((old) => old.filter((item) => item.id !== r.id));
                              setLoadedBatch(null);
                              setConfirmRoster(false);
                              setAppliedReceipt(null);
                            }}
                          >
                            Remove row
                          </button>
                        )}
                      </fieldset>
                    );
                  })
                )}

                {showRowControls && (
                  <div className="roster-pagination">
                    <span>
                      Page {safeRowPage} of {totalRowPages} (showing{" "}
                      {filteredRows.length === 0
                        ? 0
                        : ((safeRowPage - 1) * PAGE_SIZE + 1).toLocaleString()}
                      –{Math.min(safeRowPage * PAGE_SIZE, filteredRows.length).toLocaleString()} of{" "}
                      {filteredRows.length.toLocaleString()})
                    </span>
                    <div className="roster-pagination__buttons">
                      <button
                        className="admin-ui-button admin-ui-button--secondary"
                        type="button"
                        disabled={safeRowPage <= 1}
                        onClick={() => setRowPage((p) => Math.max(1, p - 1))}
                      >
                        Previous page
                      </button>
                      <button
                        className="admin-ui-button admin-ui-button--secondary"
                        type="button"
                        disabled={safeRowPage >= totalRowPages}
                        onClick={() => setRowPage((p) => Math.min(totalRowPages, p + 1))}
                      >
                        Next page
                      </button>
                    </div>
                  </div>
                )}

                <div className="roster-import-card__actions">
                  {!preview && (
                    <button
                      className="admin-ui-button admin-ui-button--secondary"
                      type="button"
                      disabled={
                        busy ||
                        uncertain ||
                        !storageReady ||
                        !!roster ||
                        rows.length >= MAX_ROSTER_BATCH_ROWS
                      }
                      onClick={() => {
                        setAppliedReceipt(null);
                        setLoadedBatch(null);
                        setRows((old) =>
                          old.length >= MAX_ROSTER_BATCH_ROWS ? old : [...old, createRow()],
                        );
                      }}
                    >
                      Add student row
                    </button>
                  )}
                  <button
                    className="admin-ui-button admin-ui-button--secondary"
                    type="button"
                    disabled={!canPreviewCorrections}
                    aria-describedby={previewValidationHint ? previewHintId : undefined}
                    onClick={() => {
                      setAppliedReceipt(null);
                      void call("preview_roster", { input: rosterInput() })
                        .then((v) => {
                          const nextPreview = v as Preview;
                          setPreview(nextPreview);
                          setPreviewDirty(false);
                          if (
                            nextPreview.unresolvedCount > 0 &&
                            rows.length > PAGINATION_THRESHOLD
                          ) {
                            setRowSearch("");
                            setRowFilter("needs_review");
                            setRowPage(1);
                          } else if (rowFilter === "needs_review") {
                            setRowFilter("all");
                            setRowPage(1);
                          }
                          setMessage(
                            nextPreview.unresolvedCount > 0
                              ? `Preview ready: ${nextPreview.unresolvedCount} ${nextPreview.unresolvedCount === 1 ? "row needs" : "rows need"} fixing.`
                              : `Preview ready: ${nextPreview.candidateCount.toLocaleString()} ${nextPreview.candidateCount === 1 ? "student" : "students"} passed checks.`,
                          );
                        })
                        .catch(() => {});
                    }}
                  >
                    Preview roster{preview ? " corrections" : ""}
                  </button>
                  {preview && (
                    <button
                      className="admin-ui-button admin-ui-button--secondary"
                      type="button"
                      disabled={busy || uncertain || !storageReady || !!roster}
                      onClick={() => {
                        pendingVerifyFocusRef.current = true;
                        setRows((old) =>
                          old.map((r) => ({ ...r, correction: "", exclude: false, reason: "" })),
                        );
                        setPreview(null);
                        setPreviewDirty(false);
                        setRowSearch("");
                        setRowFilter("all");
                        setRowPage(1);
                        setConfirmRoster(false);
                        setMessage("Source rows unlocked. Preview again before staging.");
                      }}
                    >
                      Edit source rows
                    </button>
                  )}
                </div>

                {previewValidationHint && (
                  <p id={previewHintId} className="clearance-operator-setup__hint">
                    {previewValidationHint}
                  </p>
                )}
                {preview && (
                  <>
                    <p>
                      {preview.candidateCount.toLocaleString()}{" "}
                      {preview.candidateCount === 1 ? "student ready" : "students ready"};{" "}
                      {preview.unresolvedCount.toLocaleString()} needing review.
                    </p>
                    <button
                      className="admin-ui-button admin-ui-button--primary"
                      type="button"
                      disabled={!canStageRoster}
                      aria-describedby={stageValidationReasons.length > 0 ? stageHintId : undefined}
                      onClick={() => {
                        if (lock.current) return;
                        const handle = crypto.randomUUID();
                        stagedBatch.current = loadedBatch ? { handle, label: loadedBatch } : null;
                        setAppliedReceipt(null);
                        void call(
                          "stage_roster",
                          {
                            handle,
                            input: rosterInput(),
                            attestations: rows.flatMap((r, i) =>
                              r.exclude
                                ? []
                                : [
                                    {
                                      row: i + 1,
                                      studentId: (
                                        r.correction.trim() || r.studentId.trim()
                                      ).toUpperCase(),
                                      evidenceReference: effectiveEvidenceForRow(r),
                                    },
                                  ],
                            ),
                          },
                          true,
                        )
                          .then((v) => {
                            setRoster({ ...(v as RosterView), handle });
                            setStagedSearch("");
                            setStagedPage(1);
                            setMessage("List staged. Confirm below to save students.");
                          })
                          .catch(() => {});
                      }}
                    >
                      Stage roster for review
                    </button>
                    {stageValidationReasons.length > 0 && (
                      <p id={stageHintId} className="clearance-operator-setup__hint">
                        {stageValidationReasons.join(" ")}
                      </p>
                    )}
                  </>
                )}
              </fieldset>
              {roster && (
                <section aria-label="Roster confirmation">
                  <h3 ref={rosterHeadingRef} tabIndex={-1}>
                    Original roster operation
                  </h3>
                  <p>Status: {roster.status}</p>
                  {roster.newIdentities !== undefined && (
                    <p>
                      New student identities: {(roster.newIdentities ?? 0).toLocaleString()} · New
                      term memberships: {(roster.newMemberships ?? 0).toLocaleString()}
                    </p>
                  )}
                  {roster.newIdentities === undefined && roster.newMemberships !== undefined && (
                    <p>New term memberships: {roster.newMemberships.toLocaleString()}</p>
                  )}
                  {roster.rows && (
                    <>
                      {roster.rows.length > SAVED_LIST_PAGE_SIZE && (
                        <div className="roster-toolbar">
                          <label className="admin-ui-field roster-toolbar__search">
                            Search staged rows
                            <input
                              type="search"
                              placeholder="Search by student ID or name"
                              value={stagedSearch}
                              onChange={(e) => {
                                setStagedSearch(e.target.value);
                                setStagedPage(1);
                              }}
                            />
                          </label>
                        </div>
                      )}
                      <ul className="roster-list-scroll">
                        {visibleStagedRows.map((r) => (
                          <li key={r.sourceRow}>
                            Row {r.sourceRow}: {r.name} · {r.studentId}
                          </li>
                        ))}
                      </ul>
                      {roster.rows.length > SAVED_LIST_PAGE_SIZE && (
                        <div className="roster-pagination">
                          <span>
                            Page {safeStagedPage} of {totalStagedPages} (
                            {filteredStagedRows.length.toLocaleString()} matching)
                          </span>
                          <div className="roster-pagination__buttons">
                            <button
                              className="admin-ui-button admin-ui-button--secondary"
                              type="button"
                              disabled={safeStagedPage <= 1}
                              onClick={() => setStagedPage((p) => Math.max(1, p - 1))}
                            >
                              Previous
                            </button>
                            <button
                              className="admin-ui-button admin-ui-button--secondary"
                              type="button"
                              disabled={safeStagedPage >= totalStagedPages}
                              onClick={() =>
                                setStagedPage((p) => Math.min(totalStagedPages, p + 1))
                              }
                            >
                              Next
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                  <button
                    className="admin-ui-button admin-ui-button--secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => void inspectOriginalRoster()}
                  >
                    Check original roster result
                  </button>
                  {roster.status === "expired" && (
                    <button
                      className="admin-ui-button admin-ui-button--secondary"
                      type="button"
                      disabled={busy || !storageReady}
                      onClick={() =>
                        dismissCurrentHandle("Expired draft dismissed. You can start a new import.")
                      }
                    >
                      Dismiss expired draft
                    </button>
                  )}
                  {roster.status === "unknown" && (
                    <button
                      className="admin-ui-button admin-ui-button--secondary"
                      type="button"
                      disabled={busy || !storageReady}
                      onClick={() =>
                        dismissCurrentHandle(
                          "Unrecorded draft dismissed. You can start a new import.",
                        )
                      }
                    >
                      Dismiss unrecorded draft
                    </button>
                  )}
                  {(roster.status === "pending" || roster.status === "unconfirmed") && (
                    <p className="clearance-operator-setup__hint">
                      Still waiting on the server. Click Check original roster result before trying
                      again.
                    </p>
                  )}
                  {roster.confirmationAllowed && (
                    <>
                      <label className="admin-ui-field">
                        <input
                          type="checkbox"
                          disabled={busy || uncertain || !storageReady}
                          checked={confirmRoster}
                          onChange={(e) => setConfirmRoster(e.target.checked)}
                        />
                        I reviewed the student list and confirm importing these rows
                      </label>
                      <button
                        className="admin-ui-button admin-ui-button--primary"
                        type="button"
                        disabled={busy || uncertain || !storageReady || !confirmRoster}
                        onClick={() => void confirmRosterImport()}
                      >
                        Confirm roster import
                      </button>
                    </>
                  )}
                </section>
              )}
              {appliedReceipt && (
                <section aria-label="Applied roster import">
                  <h3 ref={receiptHeadingRef} tabIndex={-1}>
                    Roster import applied
                  </h3>
                  <p>Status: {appliedReceipt.status}</p>
                  {appliedReceipt.fileBatch && <p>File batch: {appliedReceipt.fileBatch}</p>}
                  {appliedReceipt.receipt && (
                    <p>
                      Revision: {appliedReceipt.receipt.revision ?? boot.roster.revision} · Inserted
                      identities:{" "}
                      {(appliedReceipt.receipt.insertedIdentities ?? 0).toLocaleString()} · Inserted
                      memberships:{" "}
                      {(appliedReceipt.receipt.insertedMemberships ?? 0).toLocaleString()}
                    </p>
                  )}
                  <button
                    className="admin-ui-button admin-ui-button--secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      pendingReceiptCloseFocusRef.current = true;
                      setAppliedReceipt(null);
                      if (!recovery.current.rosterHandle) {
                        setRows([createRow()]);
                        setLoadedBatch(null);
                        setSourceNote("");
                        setPreview(null);
                        setPreviewDirty(false);
                        setRoster(null);
                        setConfirmRoster(false);
                        setMessage("");
                      }
                    }}
                  >
                    Start another import
                  </button>
                </section>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
