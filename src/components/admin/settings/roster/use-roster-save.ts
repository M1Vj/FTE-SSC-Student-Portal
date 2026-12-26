import { useState, useEffect, useRef } from "react";
import { createOperatorClient, OperatorRequestError } from "../../clearance/operator-client";
import type { RosterBootstrap, RosterBootstrapResult, RosterView, Preview } from "./request";
import {
  type RosterSetupRecovery,
  MAX_DISMISSED_HANDLES,
  validId,
  migrateLegacyClearanceRosterRecovery,
  writeRosterSetupRecovery,
  rosterRecoveryResolved,
  recoveryWithDismissed,
  RecoveryStorageError,
} from "./recovery";
const STORAGE_UNAVAILABLE_MSG =
  "Browser storage is unavailable. Reload or use a standard browser window to save changes.";

export function useRosterSave({
  connected,
  operatorAuthorized,
  endpoint,
  client,
  resetDraft,
  hideReview,
  recoverRows,
  resetReview,
  rowCount,
}: {
  connected: boolean;
  operatorAuthorized: boolean;
  endpoint: string;
  client?: ReturnType<typeof createOperatorClient>;
  resetDraft: () => number;
  hideReview: () => void;
  recoverRows: (rows: NonNullable<RosterView["rows"]>, roster: RosterBootstrap["roster"]) => void;
  resetReview: () => void;
  rowCount: number;
}) {
  const [boot, setBoot] = useState<RosterBootstrap | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [sourceNote, setSourceNote] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewDirty, setPreviewDirty] = useState(false);
  const [roster, setRoster] = useState<RosterView | null>(null);
  const [appliedReceipt, setAppliedReceipt] = useState<
    (RosterView & { fileBatch?: string; excludedCount?: number }) | null
  >(null);
  const [confirmRoster, setConfirmRoster] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const [storageReady, setStorageReady] = useState(false);
  const [loadedBatch, setLoadedBatch] = useState<string | null>(null);
  const [stagedSearch, setStagedSearch] = useState("");
  const [stagedPage, setStagedPage] = useState(1);

  const recovery = useRef<RosterSetupRecovery>({});
  const [ownDraft, setOwnDraft] = useState<string | null>(null);
  const separateDraft = !!roster && rowCount > 0 && ownDraft !== roster.handle;
  const stagedBatchRef = useRef<{ handle: string; label: string } | null>(null);
  const recoveryKey = useRef("");
  const lock = useRef(false);
  const mountEpoch = useRef(0);

  const verifyHeadingRef = useRef<HTMLHeadingElement>(null);
  const rosterHeadingRef = useRef<HTMLHeadingElement>(null);
  const receiptHeadingRef = useRef<HTMLHeadingElement>(null);
  const pendingVerifyFocusRef = useRef(false);
  const pendingReceiptCloseFocusRef = useRef(false);
  const prevBootRef = useRef<RosterBootstrap | null>(null);
  const prevRosterHandleRef = useRef<string | null>(null);
  const prevReceiptOpenRef = useRef(false);

  const api =
    client ??
    createOperatorClient(endpoint, (url, init) =>
      fetch(url, { ...init, headers: { ...init?.headers, "x-roster-profiles": "1" } }),
    );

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
  }, [connected, operatorAuthorized, endpoint, client]); // eslint-disable-line react-hooks/exhaustive-deps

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
  }, [boot, roster, appliedReceipt, preview, rowCount]);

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

  async function finishAppliedRoster(next: RosterView, epoch: number, draftHandle = ownDraft) {
    if (recovery.current.rosterHandle || recovery.current.pending) {
      saveRecovery(recoveryWithDismissed(recovery.current));
    }
    setUncertain(false);
    setRoster(null);
    setPreview(null);
    setPreviewDirty(false);
    let excludedCount = 0;
    if (draftHandle === next.handle) {
      excludedCount = resetDraft();
      setSourceNote("");
      setLoadedBatch(null);
      setOwnDraft(null);
    }
    setConfirmRoster(false);
    const batch = stagedBatchRef.current;
    stagedBatchRef.current = null;
    setAppliedReceipt({
      ...next,
      excludedCount,
      fileBatch: batch?.handle === next.handle ? batch.label : undefined,
    });
    setRefreshRequired(true);
    try {
      const refreshed = await api("reload", boot!.sessionKey);
      if (mountEpoch.current !== epoch) return;
      const nextBoot = refreshed.result as RosterBootstrapResult;
      setBoot({ ...nextBoot, sessionKey: boot!.sessionKey });
      setRefreshRequired(false);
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
          "Your changes were saved. Another unfinished save was found. Check its result below before editing again.",
        );
        return;
      }
      setMessage("Your changes were saved.");
    } catch (e) {
      if (mountEpoch.current === epoch && !(e instanceof RecoveryStorageError)) {
        setError(
          "Your changes were saved, but the list could not refresh. Open More actions and choose Refresh list.",
        );
      }
    }
  }

  async function call(action: string, payload: Record<string, unknown> = {}, mutation = false) {
    if (lock.current || !boot) throw Error("Wait for the current operation.");
    if (mutation && (!storageReady || uncertain)) {
      throw Error("Check the unfinished save first.");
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
          const handle = payload.handle as string;
          setOwnDraft(handle);
          stagedBatchRef.current = loadedBatch ? { handle, label: loadedBatch } : null;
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
          stagedBatchRef.current = null;
          setOwnDraft(null);
          setUncertain(false);
          setRoster(null);
          setConfirmRoster(false);
          if (e.status === 409) {
            setPreview(null);
            setPreviewDirty(false);
            resetReview();
          }
          setError(
            e.status === 409
              ? e.message + " Open More actions and choose Refresh list, then compare your changes."
              : e.message,
          );
        } else if (
          action === "preview_roster" &&
          e instanceof OperatorRequestError &&
          (e.status === 400 || e.status === 409)
        ) {
          if (e.status === 409) {
            setPreview(null);
            setPreviewDirty(false);
            resetReview();
          }
          setError(
            e.status === 409
              ? e.message + " Open More actions and choose Refresh list, then compare your changes."
              : e.message,
          );
        } else {
          setError(
            mutation || roster !== null
              ? "This request could not be confirmed. Check the unfinished save below; do not submit it again."
              : "Request could not be completed. Check your connection and try again.",
          );
          if (mutation) {
            setUncertain(true);
            hideReview();
          }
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
    setConfirmRoster(false);
    setUncertain(true);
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
        if (
          next.status === "review" &&
          next.confirmationAllowed &&
          next.digest &&
          next.rows?.length
        ) {
          setMessage("Your changes are ready. Check them below, then save them.");
        } else if (next.status === "review") {
          setMessage("The review is incomplete. Check the save result again before continuing.");
        } else if (next.status === "expired") {
          setMessage("This review expired and nothing was saved. Dismiss it to continue.");
        } else if (next.status === "unknown") {
          setMessage("Your changes did not reach the server. Dismiss this to continue.");
        } else {
          setMessage("Your changes are still being saved. Do not send them again.");
        }
      }
    } catch (e) {
      if (mountEpoch.current === epoch && !(e instanceof RecoveryStorageError)) {
        setError(
          "This request could not be confirmed. Check the unfinished save below; do not submit it again.",
        );
      }
    } finally {
      lock.current = false;
      if (mountEpoch.current === epoch) setBusy(false);
    }
  }

  async function confirmRosterImport(staged?: RosterView) {
    const target = staged ?? roster;
    if (
      lock.current ||
      !boot ||
      !target ||
      !storageReady ||
      uncertain ||
      target.status !== "review" ||
      !target.confirmationAllowed ||
      !target.digest ||
      !target.rows?.length
    )
      return;
    const targetHandle = target.handle;
    const targetDigest = target.digest;
    setConfirmRoster(false);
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
        // Immediate confirmation runs in the same callback that staged this draft.
        await finishAppliedRoster(next, epoch, staged?.handle ?? ownDraft);
      } else {
        if (rosterRecoveryResolved(next)) {
          resolveRecovery("roster");
        } else {
          setUncertain(true);
        }
        setRoster(next);
        if (next.status === "expired") {
          setMessage("This review expired and nothing was saved. Dismiss it to continue.");
        } else if (next.status === "pending") {
          setMessage(
            "Your changes are still being saved. Choose Check save result before trying again.",
          );
        } else if (next.status === "unknown") {
          setMessage("Your changes were not found on the server. Dismiss this to continue.");
        } else {
          setMessage("Your changes are not saved yet. Check the status below.");
        }
      }
    } catch (e) {
      if (mountEpoch.current === epoch && !(e instanceof RecoveryStorageError)) {
        setError(
          "This request could not be confirmed. Check the unfinished save below; do not submit it again.",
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
      setRefreshRequired(false);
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
        setMessage("Saved roster loaded. Check the unfinished save below before editing.");
        return;
      }
      if (preview && boot?.roster.revision !== v.roster.revision) {
        setPreview(null);
        setPreviewDirty(false);
        resetReview();
        setMessage("The roster changed. Your changes are still here. Review them again.");
        return;
      }
      setMessage("Saved roster refreshed.");
    } catch {
      // Request boundary handles errors.
    }
  }

  async function editAgain() {
    if (
      separateDraft ||
      !boot ||
      !roster ||
      busy ||
      uncertain ||
      !storageReady ||
      roster.status !== "review" ||
      !roster.confirmationAllowed ||
      !roster.digest ||
      !roster.rows?.length
    )
      return;
    const epoch = mountEpoch.current;
    try {
      if (boot.roster.profiles) {
        const result = (await call(
          "abandon_roster",
          { handle: roster.handle, digest: roster.digest },
          true,
        )) as RosterView;
        if (result.status === "applied") {
          await finishAppliedRoster({ ...result, handle: roster.handle }, epoch);
          return;
        }
        if (result.status !== "expired") {
          setRoster({ ...result, handle: roster.handle });
          setUncertain(true);
          setConfirmRoster(false);
          return;
        }
      }
      if (!rowCount) recoverRows(roster.rows, boot.roster);
      setPreview(null);
      setPreviewDirty(false);
      setOwnDraft(null);
      stagedBatchRef.current = null;
      dismissCurrentHandle(
        boot.roster.profiles
          ? "Review closed. Check your changes before saving again."
          : "Review closed in this tab. Do not confirm the previous review in another tab.",
        true,
      );
    } catch {
      /* Keep the handle locked until another inspection establishes the outcome. */
    }
  }
  function dismissCurrentHandle(noticeText: string, returned = false) {
    if (
      busy ||
      !storageReady ||
      !roster ||
      (roster.status !== "expired" &&
        roster.status !== "unknown" &&
        !(returned && roster.status === "review" && !uncertain))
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
        setMessage(`${noticeText} Another unfinished save was found. Check its result below.`);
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

  function startAgain() {
    pendingReceiptCloseFocusRef.current = true;
    setAppliedReceipt(null);
    if (!recovery.current.rosterHandle && !rowCount) {
      setLoadedBatch(null);
      setSourceNote("");
      setPreview(null);
      setPreviewDirty(false);
      setRoster(null);
      setConfirmRoster(false);
      setMessage("");
    }
  }
  return {
    boot,
    busy,
    error,
    setError,
    message,
    setMessage,
    sourceNote,
    setSourceNote,
    preview,
    setPreview,
    previewDirty,
    setPreviewDirty,
    roster,
    setRoster,
    disownDraft: () => {
      setOwnDraft(null);
      stagedBatchRef.current = null;
    },
    appliedReceipt,
    setAppliedReceipt,
    confirmRoster,
    setConfirmRoster,
    uncertain,
    separateDraft,
    refreshRequired,
    storageReady,
    loadedBatch,
    setLoadedBatch,
    stagedSearch,
    setStagedSearch,
    stagedPage,
    setStagedPage,
    lock,
    verifyHeadingRef,
    rosterHeadingRef,
    receiptHeadingRef,
    pendingVerifyFocusRef,
    call,
    reload,
    inspectOriginalRoster,
    dismissCurrentHandle,
    editAgain,
    confirmRosterImport,
    startAgain,
  };
}
