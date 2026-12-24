"use client";

import { useEffect, useRef, useState } from "react";
import { ClearanceWorkspace, type ClearanceWorkspaceProps } from "./clearance-workspace";
import {
  acceptSignoffReceipt,
  acceptManualVerificationReceipt,
  acceptRevokeSignoffReceipt,
  type RevokeSignoffRequest,
  type ClearanceCase,
  type ManualVerificationRequest,
  type SignoffRequest,
} from "../../../domain/clearance-workspace";
import { matchesRestoredClearanceScope } from "../../../domain/clearance-remount";
import { acceptResolution, acceptCancellation } from "./resolution-response";
import type { ClearanceFenceState } from "../../../server/clearance/durable-fence";

export type ClearanceRecoveryDeskProps = Omit<
  ClearanceWorkspaceProps,
  "blockedCaseIds" | "fenceMessages" | "onRestore" | "onRecover"
> & {
  /** Non-secret identity for the authorized account/session epoch AND term/template.
   * A change remounts and clears all former account data. Not an auth credential. */
  sessionKey: string;
  /** Uncached, existing-session-bound adapter to inspectClearanceFence. */
  onInspectFence: (caseId: string) => Promise<ClearanceFenceState>;
  /** Dispatch gate for one attempt only. A direct server adapter prepares the durable
   * fence here; HTTP adapters may defer durable admission to the combined save
   * request. True is NOT proof of authorization or a reserved durable admission.
   * Every save must independently enforce session, policy and durable admission. */
  onAdmit: (
    request: SignoffRequest | ManualVerificationRequest | RevokeSignoffRequest,
  ) => Promise<boolean>;
};

const checking = "Checking this student's last save before enabling clearance actions.";
const waiting =
  "A previous save is still awaiting confirmation. Please do not submit it again. You can assist another student while an authorized officer reconciles it.";
const unavailable =
  "We could not safely confirm this student's save status. Actions remain locked. Check the original save status to try the read-only check again.";

/** Each authorized identity/scope gets an isolated subtree. No request payload
 * is persisted in browser storage. */
export function ClearanceRecoveryDesk(props: ClearanceRecoveryDeskProps) {
  if (!props.sessionKey.trim()) return <p role="alert">Sign in again before opening clearance.</p>;
  return <RecoverySession key={props.sessionKey} {...props} />;
}

function RecoverySession({ onInspectFence, onAdmit, ...props }: ClearanceRecoveryDeskProps) {
  const [initial] = useState(() => structuredClone(props.initialCases));
  const live = useRef(false);
  const generation = useRef(0);
  const leases = useRef(new Map<string, number>());
  const ready = useRef(new Set<string>());
  const inFlight = useRef(new Set<string>());
  const current = useRef(new Map(initial.map((item) => [item.id, item])));
  const [messages, setMessages] = useState<Record<string, string>>(() =>
    Object.fromEntries(initial.map((item) => [item.id, checking])),
  );
  const [restored, setRestored] = useState<ClearanceCase[]>(initial);
  const [blocked, setBlocked] = useState<string[]>(() => initial.map((item) => item.id));
  // Read failures lock individual cases. Only local operations can pin the page.
  const setFence = (id: string, message: string) => {
    ready.current.delete(id);
    if (!live.current) return;
    setBlocked((ids) => (ids.includes(id) ? ids : [...ids, id]));
    setMessages((previous) => ({ ...previous, [id]: message }));
  };
  const restore = async (id: string) => {
    const epoch = generation.current;
    const before = current.current.get(id);
    if (!live.current || !before || inFlight.current.has(id))
      throw Error("Clearance check unavailable");
    const lease = (leases.current.get(id) ?? 0) + 1;
    leases.current.set(id, lease);
    setFence(id, checking);
    try {
      const fence = await onInspectFence(id);
      if (!live.current || generation.current !== epoch || leases.current.get(id) !== lease)
        throw Error("Session changed");
      if (
        fence.status !== "clear" ||
        !Number.isSafeInteger(fence.observedVersion) ||
        fence.observedVersion < 0
      ) {
        setFence(id, fence.status === "pending" ? waiting : unavailable);
        throw Error("Save remains unconfirmed");
      }
      const after = await props.onRefresh(id);
      if (
        !live.current ||
        generation.current !== epoch ||
        leases.current.get(id) !== lease ||
        !matchesRestoredClearanceScope(before, after, fence.observedVersion)
      )
        throw Error("Clearance changed");
      current.current.set(id, after);
      setRestored((items) => items.map((value) => (value.id === after.id ? after : value)));
      ready.current.add(id);
      setBlocked((ids) => ids.filter((value) => value !== id));
      setMessages((previous) => ({ ...previous, [id]: "" }));
      return after;
    } catch (error) {
      if (live.current && generation.current === epoch && leases.current.get(id) === lease) {
        ready.current.delete(id);
        setBlocked((ids) => (ids.includes(id) ? ids : [...ids, id]));
        setMessages((previous) => ({
          ...previous,
          [id]: previous[id] === waiting ? waiting : unavailable,
        }));
      }
      throw error;
    }
  };
  useEffect(() => {
    generation.current++;
    live.current = true;
    const effectGeneration = generation.current;
    const cleanupGeneration = effectGeneration + 1;
    const activeReady = ready.current;
    const activeLeases = leases.current;
    // Each case remains independently fenced. Failed cases remain visible so the
    // officer can retry a read, while other students can be served.
    for (const item of initial) {
      void Promise.resolve()
        .then(() => {
          if (live.current && generation.current === effectGeneration) return restore(item.id);
        })
        .catch(() => {
          /* The independently fenced case remains visible. */
        });
    }
    return () => {
      live.current = false;
      generation.current = cleanupGeneration;
      activeReady.clear();
      activeLeases.clear();
    };
    // Adapters are bound for this keyed session; changing identity must change key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const execute = async <T,>(
    request: SignoffRequest | ManualVerificationRequest | RevokeSignoffRequest,
    action: (
      request: SignoffRequest | ManualVerificationRequest | RevokeSignoffRequest,
    ) => Promise<T>,
  ): Promise<T> => {
    const epoch = generation.current;
    const id = request.caseId;
    if (!live.current || !ready.current.has(id) || inFlight.current.has(id))
      throw Error("Clearance actions are locked");
    inFlight.current.add(id);
    leases.current.set(id, (leases.current.get(id) ?? 0) + 1);
    setFence(id, "Saving this decision. Wait for confirmation before taking another action.");
    try {
      // Freeze original inputs: callbacks cannot change the command after admission.
      const original = structuredClone(request);
      const admitted = await onAdmit(structuredClone(original));
      if (!live.current || generation.current !== epoch || admitted !== true)
        throw Error("Admission could not be confirmed");
      const receipt = await action(structuredClone(original));
      if (!live.current || generation.current !== epoch) throw Error("Session changed");
      setMessages((previous) => ({
        ...previous,
        [id]: "Save recorded. Check current status before another action for this student.",
      }));
      // Leave the fence closed until a fresh inspection/projection. No automatic
      // replay; the workspace alone validates receipt and optional save-and-next.
      return receipt;
    } catch (error) {
      if (live.current && generation.current === epoch) setFence(id, waiting);
      throw error;
    } finally {
      inFlight.current.delete(id);
    }
  };
  const resolve = async <T,>(id: string, action: () => Promise<T>): Promise<T> => {
    const epoch = generation.current;
    if (
      !live.current ||
      current.current.get(id)?.canResolveRequests !== true ||
      inFlight.current.has(id)
    )
      throw Error("Resolution unavailable");
    inFlight.current.add(id);
    leases.current.set(id, (leases.current.get(id) ?? 0) + 1);
    setFence(id, "Checking the pending request. Clearance actions remain locked.");
    try {
      const result = await action();
      if (!live.current || generation.current !== epoch) throw Error("Session changed");
      setFence(id, "Refresh status before making another decision for this student.");
      return result;
    } catch (error) {
      if (live.current && generation.current === epoch) setFence(id, unavailable);
      throw error;
    } finally {
      inFlight.current.delete(id);
    }
  };
  return (
    <ClearanceWorkspace
      {...props}
      initialCases={initial}
      refreshedCases={restored}
      blockedCaseIds={blocked}
      fenceMessages={messages}
      onInspectResolution={
        props.onInspectResolution
          ? (id) =>
              resolve(id, async () => acceptResolution(await props.onInspectResolution!(id), id))
          : undefined
      }
      onCancelPending={
        props.onCancelPending
          ? (request) =>
              resolve(request.caseId, async () =>
                acceptCancellation(await props.onCancelPending!(structuredClone(request)), request),
              )
          : undefined
      }
      onRestore={restore}
      onRefresh={restore}
      onSign={(request) =>
        execute(request, async (value) => {
          const original = value as SignoffRequest;
          const before = current.current.get(original.caseId)!;
          const receipt = await props.onSign(structuredClone(original));
          const after = acceptSignoffReceipt(before, original, receipt);
          if (live.current) current.current.set(after.id, after);
          return receipt;
        })
      }
      onVerifyManual={
        props.onVerifyManual
          ? (request) =>
              execute(request, async (value) => {
                const original = value as ManualVerificationRequest;
                const before = current.current.get(original.caseId)!;
                const receipt = await props.onVerifyManual!(structuredClone(original));
                const after = acceptManualVerificationReceipt(before, original, receipt);
                if (live.current) current.current.set(after.id, after);
                return receipt;
              })
          : undefined
      }
      onRevoke={
        props.onRevoke
          ? (request) =>
              execute(request, async (value) => {
                const original = value as RevokeSignoffRequest;
                const before = current.current.get(original.caseId)!;
                const receipt = await props.onRevoke!(structuredClone(original));
                const after = acceptRevokeSignoffReceipt(before, original, receipt);
                if (live.current) current.current.set(after.id, after);
                return receipt;
              })
          : undefined
      }
    />
  );
}
