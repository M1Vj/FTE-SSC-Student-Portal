"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ADMIN_MOTION,
  dismissTransition,
  prefersReducedMotion,
  resolveExitMs,
  type DismissPhase,
} from "./admin-motion";

export type DismissibleApi = {
  /** Keep rendering while true (stays true through the exit beat). */
  render: boolean;
  /** True only during the exit beat — swap enter class for exit class. */
  closing: boolean;
  /** Start the eased exit, then invoke `after` once unmounted. */
  requestClose: (after?: () => void) => void;
};

/**
 * Keep an admin surface mounted for one eased exit beat before unmounting.
 * Under reduced motion (or SSR) the exit beat is 0ms — content unmounts
 * immediately with no animation, per the reduced-motion contract.
 */
export function useDismissible(open: boolean, activeKey?: string | null): DismissibleApi {
  const [phase, setPhase] = useState<DismissPhase>(open ? "open" : "closed");
  const phaseRef = useRef<DismissPhase>(open ? "open" : "closed");
  const afterRef = useRef<(() => void) | undefined>(undefined);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyRef = useRef<string | null>(activeKey ?? null);

  const setPhaseSync = useCallback((next: DismissPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const finishClosed = useCallback(() => {
    clearTimer();
    setPhaseSync("closed");
    afterRef.current?.();
    afterRef.current = undefined;
  }, [clearTimer, setPhaseSync]);

  const requestClose = useCallback(
    (after?: () => void) => {
      if (phaseRef.current !== "open") {
        after?.();
        return;
      }
      afterRef.current = after;
      if (resolveExitMs(prefersReducedMotion()) <= 0) {
        finishClosed();
        return;
      }
      setPhaseSync("closing");
    },
    [finishClosed, setPhaseSync],
  );

  // Parent-driven open/close (e.g. selection cleared elsewhere). Tracks the
  // active key so a new selection during the exit beat cancels the stale
  // dismiss-after instead of wiping the fresh selection when the timer fires
  // (the boolean `open` alone cannot see A -> B while staying true).
  useEffect(() => {
    const key = activeKey ?? null;
    if (open) {
      if (phaseRef.current !== "open" || keyRef.current !== key) {
        clearTimer();
        afterRef.current = undefined;
        keyRef.current = key;
        setPhaseSync(dismissTransition(phaseRef.current, { type: "open" }));
      }
    } else {
      // Clear before requesting: requestClose takes ownership of afterRef
      // from here — clearing after the call would wipe the callback it just
      // stored for the exit beat, so the dismiss-after would never run.
      const after = afterRef.current;
      afterRef.current = undefined;
      keyRef.current = key;
      requestClose(after);
    }
  }, [open, activeKey, clearTimer, requestClose, setPhaseSync]);

  // Exit beat: unmount after the CSS exit animation completes. Always
  // deferred through a timer (0ms under reduced motion) so the finish never
  // runs synchronously inside the effect body.
  useEffect(() => {
    if (phase !== "closing") return;
    const ms = resolveExitMs(prefersReducedMotion());
    timerRef.current = setTimeout(finishClosed, ms);
    return clearTimer;
  }, [phase, clearTimer, finishClosed]);

  useEffect(() => clearTimer, [clearTimer]);

  return {
    render: phase !== "closed",
    closing: phase === "closing",
    requestClose,
  };
}

export function AdminDismissible({
  open,
  activeKey,
  onClosed,
  className,
  children,
}: {
  open: boolean;
  /**
   * Optional thread key for keyed dismissal. The hook owns the keyed
   * cancel-stale-after contract; this component only threads the key through
   * so keyed callers (message detail) and single-surface callers share one
   * implementation. Omit for single surfaces where the boolean alone
   * distinguishes open from closed.
   */
  activeKey?: string | null;
  onClosed?: () => void;
  className?: string;
  children: ReactNode;
}) {
  const { render, closing } = useDismissible(open, activeKey);

  useEffect(() => {
    if (!render) onClosed?.();
  }, [render, onClosed]);

  if (!render) return null;
  const motionClass = closing ? ADMIN_MOTION.exitClass : ADMIN_MOTION.enterClass;
  return (
    <div
      className={[motionClass, className].filter(Boolean).join(" ")}
      data-closing={closing || undefined}
    >
      {children}
    </div>
  );
}
