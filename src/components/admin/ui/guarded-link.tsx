"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { cancelRoutePendingNavigation } from "@/components/public/route-pending-events";
import { Button } from "./buttons";
import { Dialog } from "./dialogs";

type NavigateHandler = NonNullable<ComponentProps<typeof Link>["onNavigate"]>;
type NavigateEvent = Parameters<NavigateHandler>[0];

type HistoryEntry = { href: string; state: unknown };
type PendingNavigation = {
  id: number;
  href: string;
  kind: "link" | "history";
  open: boolean;
  ready: boolean;
  restorationEpoch?: number;
  restorationFailed?: boolean;
  destination?: HistoryEntry;
  onLeave?: () => void;
};

function historyStateKey(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = (value as Record<string, unknown>).key;
  return typeof candidate === "string" ? candidate : null;
}

function sameHistoryEntry(entry: HistoryEntry, href: string, state: unknown): boolean {
  if (entry.href !== href) return false;
  const expectedKey = historyStateKey(entry.state);
  const currentKey = historyStateKey(state);
  return expectedKey === null || currentKey === null || expectedKey === currentKey;
}

type SectionHistoryReplacement = {
  previousHref: string;
  previousState: unknown;
  hash: string;
};

type SectionHistorySyncListener = (replacement: SectionHistoryReplacement) => void;

const sectionHistorySyncListeners = new Set<SectionHistorySyncListener>();

function isSamePageSectionHref(previousHref: string, nextHref: string, hash: string): boolean {
  if (!hash.startsWith("#") || hash.length <= 1) return false;
  try {
    const previous = new URL(previousHref);
    const next = new URL(nextHref);
    const expected = new URL(hash, previous);
    return (
      previous.origin === next.origin &&
      previous.pathname === next.pathname &&
      previous.search === next.search &&
      next.hash.length > 1 &&
      expected.href === next.href
    );
  } catch {
    return false;
  }
}

/**
 * Sync the active unsaved-changes guard after an intentional in-place
 * `history.replaceState` section-hash jump on the current document, without
 * relaxing history-entry equality or monkey-patching `window.history`.
 */
export function syncUnsavedChangesSectionHistory(replacement: SectionHistoryReplacement): void {
  for (const listener of sectionHistorySyncListeners) {
    listener(replacement);
  }
}

type AcceptedHistoryCommit = {
  priorEntries: readonly HistoryEntry[];
  targetHref: string;
};

type AcceptedHistorySyncListener = (commit: AcceptedHistoryCommit) => void;

const acceptedHistorySyncListeners = new Set<AcceptedHistorySyncListener>();

function isSamePathnameHref(previousHref: string, nextHref: string): boolean {
  try {
    const previous = new URL(previousHref);
    const next = new URL(nextHref);
    return previous.origin === next.origin && previous.pathname === next.pathname;
  } catch {
    return false;
  }
}

/**
 * Sync the active unsaved-changes guard when an explicitly accepted in-route
 * navigation commits after dirty state was already registered, without
 * relaxing history-entry equality or monkey-patching `window.history`.
 */
export function syncUnsavedChangesCommittedHistory(commit: AcceptedHistoryCommit): void {
  for (const listener of acceptedHistorySyncListeners) {
    listener(commit);
  }
}

type GuardContextValue = {
  isDirty: boolean;
  register: (id: string, isDirty: boolean) => void;
  requestNavigation: (href: string, kind: PendingNavigation["kind"], onLeave?: () => void) => void;
};

function NavigationConfirmation({
  kind,
  ready,
  restorationEpoch = 0,
  open,
  onOpenChange,
  onConfirm,
  restorationFailed,
}: {
  kind: PendingNavigation["kind"];
  ready: boolean;
  restorationEpoch?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  restorationFailed?: boolean;
}) {
  const stayRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open || kind !== "history" || !ready || restorationEpoch === 0) return;
    const stay = stayRef.current;
    if (!stay || !stay.isConnected || stay.disabled) return;
    const dialog = stay.closest("dialog");
    if (!dialog?.open) return;
    if (typeof document.hasFocus === "function" && !document.hasFocus()) return;
    const active = document.activeElement;
    if (active && active !== dialog && dialog.contains(active)) return;
    stay.focus({ preventScroll: true });
  }, [kind, open, ready, restorationEpoch]);

  function leavePage() {
    onOpenChange(false);
    onConfirm();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Leave without saving?"
      initialFocus="cancel"
      description={
        kind === "history"
          ? "Your unsaved changes will be lost if you go back."
          : "Your unsaved changes will be lost if you leave this page."
      }
      footer={
        <div className="admin-kit-form-actions__buttons">
          <Button
            ref={stayRef}
            type="button"
            variant="secondary"
            data-dialog-cancel=""
            onClick={() => onOpenChange(false)}
          >
            Stay
          </Button>
          <Button type="button" variant="danger" disabled={!ready} onClick={leavePage}>
            Leave
          </Button>
        </div>
      }
    >
      {restorationFailed ? (
        <p role="alert">
          Browser history could not return to this form. Your draft is still here. Choose Stay to
          keep editing, or Leave to continue.
        </p>
      ) : null}
      <p>
        {kind === "history"
          ? "Choose Stay to keep editing, or Leave to go back."
          : "Choose Stay to keep editing, or Leave to continue to the linked page."}
      </p>
    </Dialog>
  );
}

function LocalNavigationConfirmation({
  href,
  open,
  onOpenChange,
  onLeave,
}: {
  href: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLeave?: () => void;
}) {
  const router = useRouter();
  return (
    <NavigationConfirmation
      kind="link"
      ready
      open={open}
      onOpenChange={onOpenChange}
      onConfirm={() => {
        onLeave?.();
        router.push(href);
      }}
    />
  );
}

const GuardContext = createContext<GuardContextValue | null>(null);

export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const registrations = useRef(new Set<string>());
  const [isDirty, setIsDirty] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState<PendingNavigation | null>(null);
  const pendingNavigationRef = useRef(false);
  const restorationTargetRef = useRef<HistoryEntry | null>(null);
  const allowNextPopRef = useRef<HistoryEntry | null>(null);
  const navigationIdRef = useRef(0);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restorationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restorationAttemptsRef = useRef(0);
  const historyEntryRef = useRef<HistoryEntry | null>(null);
  const isDirtyRef = useRef(isDirty);

  const register = useCallback((id: string, dirty: boolean) => {
    const wasDirty = isDirtyRef.current;
    if (dirty) registrations.current.add(id);
    else registrations.current.delete(id);
    const nextIsDirty = registrations.current.size > 0;
    isDirtyRef.current = nextIsDirty;
    if (nextIsDirty && !wasDirty) {
      historyEntryRef.current = { href: window.location.href, state: window.history.state };
    }
    setIsDirty(nextIsDirty);
  }, []);

  const closeConfirmation = useCallback((open: boolean) => {
    if (open) return;
    if (restorationTimerRef.current) clearTimeout(restorationTimerRef.current);
    restorationTargetRef.current = null;
    restorationAttemptsRef.current = 0;
    pendingNavigationRef.current = false;
    setPendingNavigation((current) => (current ? { ...current, open: false } : null));
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220;
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setPendingNavigation(null);
    }, delay);
  }, []);

  const requestNavigation = useCallback(
    (
      href: string,
      kind: PendingNavigation["kind"],
      onLeave?: () => void,
      destination?: HistoryEntry,
    ) => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      if (restorationTimerRef.current) clearTimeout(restorationTimerRef.current);
      closeTimerRef.current = null;
      pendingNavigationRef.current = true;
      setPendingNavigation({
        id: ++navigationIdRef.current,
        href,
        kind,
        open: true,
        ready: kind === "link",
        destination,
        onLeave,
      });
    },
    [],
  );

  useEffect(
    () => () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!isDirty) {
      historyEntryRef.current = { href: window.location.href, state: window.history.state };
    }
  }, [isDirty]);

  useEffect(() => {
    historyEntryRef.current = { href: window.location.href, state: window.history.state };
    const finishRestoration = (failed: boolean) => {
      if (restorationTimerRef.current) clearTimeout(restorationTimerRef.current);
      const target = restorationTargetRef.current;
      if (failed && target) window.history.replaceState(target.state, "", target.href);
      restorationTargetRef.current = null;
      restorationAttemptsRef.current = 0;
      setPendingNavigation((current) =>
        current?.kind === "history"
          ? {
              ...current,
              ready: true,
              restorationFailed: failed,
              restorationEpoch: (current.restorationEpoch ?? 0) + 1,
            }
          : current,
      );
    };
    const restore = (target: HistoryEntry) => {
      restorationTargetRef.current = target;
      restorationAttemptsRef.current = 1;
      if (restorationTimerRef.current) clearTimeout(restorationTimerRef.current);
      restorationTimerRef.current = setTimeout(() => finishRestoration(true), 1500);
      window.history.go(1);
    };
    function handlePopState(event: PopStateEvent) {
      const currentHref = window.location.href;
      const currentState = event.state;
      const restorationTarget = restorationTargetRef.current;
      if (restorationTarget) {
        event.stopImmediatePropagation();
        if (!sameHistoryEntry(restorationTarget, currentHref, currentState)) {
          if (++restorationAttemptsRef.current > 2) finishRestoration(true);
          else window.history.go(1);
          return;
        }
        finishRestoration(false);
        historyEntryRef.current = { href: currentHref, state: currentState };
        setPendingNavigation((current) =>
          current?.kind === "history" ? { ...current, ready: true } : current,
        );
        return;
      }
      const allowedDestination = allowNextPopRef.current;
      if (allowedDestination && sameHistoryEntry(allowedDestination, currentHref, currentState)) {
        allowNextPopRef.current = null;
        historyEntryRef.current = { href: currentHref, state: currentState };
        return;
      }
      if (allowedDestination) allowNextPopRef.current = null;
      if (!isDirtyRef.current) return;
      const currentEntry = historyEntryRef.current;
      if (!currentEntry) return;
      event.stopImmediatePropagation();
      if (pendingNavigationRef.current) {
        restore(currentEntry);
        return;
      }
      const destination = { href: currentHref, state: currentState };
      requestNavigation(currentHref, "history", undefined, destination);
      restore(currentEntry);
    }

    function handleSectionHistorySync({
      previousHref,
      previousState,
      hash,
    }: SectionHistoryReplacement) {
      if (
        !isDirtyRef.current ||
        restorationTargetRef.current ||
        pendingNavigationRef.current ||
        allowNextPopRef.current
      ) {
        return;
      }
      const currentEntry = historyEntryRef.current;
      if (!currentEntry) return;
      const nextHref = window.location.href;
      const nextState = window.history.state;
      const entryKey = historyStateKey(currentEntry.state);
      if (
        currentEntry.href !== previousHref ||
        historyStateKey(previousState) !== entryKey ||
        historyStateKey(nextState) !== entryKey ||
        !isSamePageSectionHref(previousHref, nextHref, hash)
      ) {
        return;
      }
      historyEntryRef.current = { href: nextHref, state: nextState };
    }

    function handleAcceptedHistorySync({ priorEntries, targetHref }: AcceptedHistoryCommit) {
      if (
        !isDirtyRef.current ||
        restorationTargetRef.current ||
        pendingNavigationRef.current ||
        allowNextPopRef.current
      ) {
        return;
      }
      const currentEntry = historyEntryRef.current;
      if (!currentEntry || priorEntries.length === 0) return;
      const nextHref = window.location.href;
      const nextState = window.history.state;
      const entryKey = historyStateKey(currentEntry.state);
      if (
        nextHref !== targetHref ||
        !isSamePathnameHref(currentEntry.href, nextHref) ||
        !priorEntries.some(
          (entry) => entry.href === currentEntry.href && historyStateKey(entry.state) === entryKey,
        )
      ) {
        return;
      }
      historyEntryRef.current = { href: nextHref, state: nextState };
    }

    sectionHistorySyncListeners.add(handleSectionHistorySync);
    acceptedHistorySyncListeners.add(handleAcceptedHistorySync);
    window.addEventListener("popstate", handlePopState, true);
    return () => {
      sectionHistorySyncListeners.delete(handleSectionHistorySync);
      acceptedHistorySyncListeners.delete(handleAcceptedHistorySync);
      window.removeEventListener("popstate", handlePopState, true);
      if (restorationTimerRef.current) clearTimeout(restorationTimerRef.current);
    };
  }, [requestNavigation]);

  function confirmNavigation() {
    if (!pendingNavigation?.ready) return;
    pendingNavigation.onLeave?.();
    if (pendingNavigation.kind === "history") {
      if (pendingNavigation.restorationFailed) {
        router.push(pendingNavigation.href);
        return;
      }
      allowNextPopRef.current = pendingNavigation.destination ?? null;
      window.history.back();
      return;
    }
    router.push(pendingNavigation.href);
  }

  return (
    <GuardContext.Provider value={{ isDirty, register, requestNavigation }}>
      {children}
      {pendingNavigation ? (
        <NavigationConfirmation
          key={pendingNavigation.id}
          kind={pendingNavigation.kind}
          ready={pendingNavigation.ready}
          restorationEpoch={pendingNavigation.restorationEpoch}
          restorationFailed={pendingNavigation.restorationFailed}
          open={pendingNavigation.open}
          onOpenChange={closeConfirmation}
          onConfirm={confirmNavigation}
        />
      ) : null}
    </GuardContext.Provider>
  );
}

export function useUnsavedChangesGuard(isDirty: boolean): void {
  const context = useContext(GuardContext);
  const register = context?.register;
  const id = useId();

  useEffect(() => {
    register?.(id, isDirty);
    return () => register?.(id, false);
  }, [id, isDirty, register]);

  useEffect(() => {
    if (!isDirty) return;

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);
}

export type GuardedLinkProps = Omit<ComponentProps<typeof Link>, "onNavigate"> & {
  children: ReactNode;
  isDirty?: boolean;
  onLeave?: () => void;
  onNavigate?: ComponentProps<typeof Link>["onNavigate"];
  onNavigationAccepted?: () => void;
};

export function GuardedLink({
  href,
  isDirty,
  onLeave,
  onNavigate,
  onNavigationAccepted,
  onClick,
  children,
  ...props
}: GuardedLinkProps) {
  const context = useContext(GuardContext);
  const [pendingNavigation, setPendingNavigation] = useState<{
    href: string;
    open: boolean;
  } | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const destinationRef = useRef(typeof href === "string" ? href : "");
  const shouldGuard = isDirty ?? context?.isDirty ?? false;
  const handleConfirmedLeave =
    onLeave || onNavigationAccepted
      ? () => {
          onLeave?.();
          onNavigationAccepted?.();
        }
      : undefined;

  const closeConfirmation = useCallback((open: boolean) => {
    if (open) return;
    setPendingNavigation((current) => (current ? { ...current, open: false } : null));
    if (closeTimerRef.current) return;
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220;
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setPendingNavigation(null);
    }, delay);
  }, []);

  useEffect(
    () => () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    },
    [],
  );

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (!event.defaultPrevented) destinationRef.current = event.currentTarget.href;
  }

  function handleNavigate(event: NavigateEvent) {
    let navigationPrevented = false;
    onNavigate?.({
      preventDefault() {
        navigationPrevented = true;
        event.preventDefault();
      },
    });
    if (navigationPrevented) {
      cancelRoutePendingNavigation();
      return;
    }
    if (!shouldGuard) {
      onNavigationAccepted?.();
      return;
    }
    event.preventDefault();
    cancelRoutePendingNavigation();
    const destination = destinationRef.current || (typeof href === "string" ? href : "");
    if (!destination) return;
    if (context) {
      context.requestNavigation(destination, "link", handleConfirmedLeave);
      return;
    }
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = null;
    setPendingNavigation({ href: destination, open: true });
  }

  return (
    <>
      <Link {...props} href={href} onClick={handleClick} onNavigate={handleNavigate}>
        {children}
      </Link>
      {pendingNavigation ? (
        <LocalNavigationConfirmation
          href={pendingNavigation.href}
          open={pendingNavigation.open}
          onOpenChange={closeConfirmation}
          onLeave={handleConfirmedLeave}
        />
      ) : null}
    </>
  );
}
