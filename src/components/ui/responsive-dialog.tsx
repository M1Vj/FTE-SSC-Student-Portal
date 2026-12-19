"use client";

import type { KeyboardEvent, PointerEvent, ReactNode, SyntheticEvent } from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";

export type ResponsiveDialogProps = {
  id?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  closeLabel?: string;
  className?: string;
};

export function dialogFocusWrapTarget(
  focusable: readonly HTMLElement[],
  activeElement: Element | null,
  shiftKey: boolean,
): HTMLElement | null {
  const controls = focusable.filter((element) => element.tagName !== "IFRAME");
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (shiftKey && activeElement === first) return last ?? null;
  if (!shiftKey && activeElement === last) return first ?? null;
  return null;
}

type BodyScrollSnapshot = {
  overflow: string;
  paddingRight: string;
  overscrollBehavior: string;
};

type DismissOptions = {
  restoreFocus?: boolean;
};

type ActiveDialog = {
  element: HTMLDialogElement;
  dismiss: (options?: DismissOptions) => void;
  suspended: boolean;
  previousInert: boolean;
};

type PendingFocusRestore = {
  element: HTMLDialogElement;
  cancel: () => void;
};

let bodyScrollLockCount = 0;
let bodyScrollSnapshot: BodyScrollSnapshot | null = null;
let bodyScrollPosition = 0;
let rootOverlayClassWasPresent = false;
const dialogStack: ActiveDialog[] = [];
let pendingFocusRestore: PendingFocusRestore | null = null;

function registerActiveDialog(
  element: HTMLDialogElement,
  dismiss: (options?: DismissOptions) => void,
) {
  pendingFocusRestore?.cancel();
  pendingFocusRestore = null;

  const existingIndex = dialogStack.findIndex((entry) => entry.element === element);
  if (existingIndex >= 0) {
    dialogStack[existingIndex].dismiss = dismiss;
    return;
  }

  const previous = dialogStack.at(-1);
  const opener = document.activeElement;
  const isNested = previous && opener instanceof HTMLElement && previous.element.contains(opener);

  if (isNested) {
    previous.suspended = true;
    previous.previousInert = previous.element.inert;
    previous.element.inert = true;
    previous.element.dataset.suspended = "true";
  } else {
    while (dialogStack.length) {
      const top = dialogStack.at(-1);
      if (!top) break;
      top.dismiss({ restoreFocus: false });
      if (dialogStack.at(-1)?.element === top.element) {
        dialogStack.pop();
      }
    }
  }

  dialogStack.push({ element, dismiss, suspended: false, previousInert: false });
}

function unregisterActiveDialog(element: HTMLDialogElement) {
  const index = dialogStack.findIndex((entry) => entry.element === element);
  if (index < 0) return;

  while (dialogStack.length - 1 > index) {
    const top = dialogStack.at(-1);
    if (!top) break;
    top.dismiss({ restoreFocus: false });
    if (dialogStack.at(-1)?.element === top.element) dialogStack.pop();
  }

  const [entry] = dialogStack.splice(index, 1);
  if (!entry) return;
  entry.element.inert = entry.previousInert;
  delete entry.element.dataset.suspended;

  const parent = dialogStack.at(-1);
  if (parent?.suspended) {
    parent.suspended = false;
    parent.element.inert = parent.previousInert;
    delete parent.element.dataset.suspended;
  }
}

function rememberFocusRestore(element: HTMLDialogElement, cancel: () => void) {
  pendingFocusRestore = { element, cancel };
}

function clearFocusRestore(element: HTMLDialogElement) {
  if (pendingFocusRestore?.element === element) pendingFocusRestore = null;
}

function lockBodyScroll() {
  if (typeof document === "undefined") return () => undefined;

  const root = document.documentElement;
  const body = document.body;

  if (bodyScrollLockCount === 0) {
    bodyScrollSnapshot = {
      overflow: body.style.overflow,
      paddingRight: body.style.paddingRight,
      overscrollBehavior: body.style.overscrollBehavior,
    };
    bodyScrollPosition = window.scrollY;
    rootOverlayClassWasPresent = root.classList.contains("overlay-open");

    const scrollbarWidth = Math.max(0, window.innerWidth - root.clientWidth);
    body.style.overflow = "hidden";
    body.style.paddingRight = scrollbarWidth > 0 ? `${scrollbarWidth}px` : "";
    body.style.overscrollBehavior = "none";
    root.classList.add("overlay-open");
  }

  bodyScrollLockCount += 1;
  let released = false;

  return () => {
    if (released) return;
    released = true;
    bodyScrollLockCount = Math.max(0, bodyScrollLockCount - 1);

    if (bodyScrollLockCount > 0) return;

    const snapshot = bodyScrollSnapshot;
    bodyScrollSnapshot = null;
    body.style.overflow = snapshot?.overflow ?? "";
    body.style.paddingRight = snapshot?.paddingRight ?? "";
    body.style.overscrollBehavior = snapshot?.overscrollBehavior ?? "";
    if (!rootOverlayClassWasPresent) root.classList.remove("overlay-open");

    window.scrollTo(0, bodyScrollPosition);
  };
}

/**
 * Exit beat matching the reconciled motion budget (exit ~180ms ease-in,
 * zero under reduced motion). Mirrors the admin-dismissible and
 * feedback-dialog open → closing → closed contract.
 */
const EXIT_MS = 180;

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function ResponsiveDialog({
  id,
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  closeLabel = "Close",
  className,
}: ResponsiveDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const lastOpenerRef = useRef<HTMLElement | null>(null);
  const releaseBodyScrollRef = useRef<(() => void) | null>(null);
  const closeHandledRef = useRef(false);
  const unmountingRef = useRef(false);
  const parentClosingRef = useRef(false);
  const pendingDismissRef = useRef<DismissOptions | null>(null);
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dismissRef = useRef<(options?: DismissOptions) => void>(() => undefined);
  const restoreFocusFrameRef = useRef<number | null>(null);
  const restoreFocusTimerRef = useRef<number | null>(null);
  const backdropPointerRef = useRef<number | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  const generatedId = useId().replaceAll(":", "");
  const dialogId = id ?? generatedId;
  const titleId = `${dialogId}-title`;
  const descriptionId = `${dialogId}-description`;

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);

  const cancelFocusRestore = useCallback(() => {
    if (restoreFocusFrameRef.current !== null) {
      window.cancelAnimationFrame(restoreFocusFrameRef.current);
      restoreFocusFrameRef.current = null;
    }
    if (restoreFocusTimerRef.current !== null) {
      window.clearTimeout(restoreFocusTimerRef.current);
      restoreFocusTimerRef.current = null;
    }
    const dialog = dialogRef.current;
    if (dialog) clearFocusRestore(dialog);
  }, []);

  const restoreFocus = useCallback(() => {
    cancelFocusRestore();
    const opener = openerRef.current ?? lastOpenerRef.current;
    openerRef.current = null;
    const dialog = dialogRef.current;

    if (!opener || !opener.isConnected) return;

    const focus = () => {
      restoreFocusFrameRef.current = null;
      restoreFocusTimerRef.current = null;
      if (dialog) clearFocusRestore(dialog);
      if (!unmountingRef.current && opener.isConnected) opener.focus({ preventScroll: true });
      lastOpenerRef.current = null;
    };

    if (typeof window.requestAnimationFrame === "function") {
      restoreFocusFrameRef.current = window.requestAnimationFrame(focus);
      if (dialog) rememberFocusRestore(dialog, cancelFocusRestore);
    } else {
      restoreFocusTimerRef.current = window.setTimeout(focus, 0);
      if (dialog) rememberFocusRestore(dialog, cancelFocusRestore);
    }
  }, [cancelFocusRestore]);

  const finishClose = useCallback(
    ({ restoreFocus: shouldRestoreFocus = true }: DismissOptions = {}) => {
      if (unmountingRef.current || closeHandledRef.current) return;
      closeHandledRef.current = true;
      pendingDismissRef.current = null;
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setClosing(false);
      const dialog = dialogRef.current;
      if (dialog) unregisterActiveDialog(dialog);
      releaseBodyScrollRef.current?.();
      releaseBodyScrollRef.current = null;
      backdropPointerRef.current = null;

      const shouldNotify = !parentClosingRef.current;
      parentClosingRef.current = false;
      if (shouldNotify) onOpenChangeRef.current(false);

      if (shouldRestoreFocus) {
        restoreFocus();
      } else {
        cancelFocusRestore();
        openerRef.current = null;
        lastOpenerRef.current = null;
      }
    },
    [cancelFocusRestore, restoreFocus],
  );

  const dismiss = useCallback(
    (options: DismissOptions = {}) => {
      const dialog = dialogRef.current;
      pendingDismissRef.current = options;
      if (!dialog) {
        finishClose(options);
        return;
      }

      if (!dialog.open) {
        finishClose(options);
        return;
      }

      // Eased exit: hold one exit beat (skipped under reduced motion) so the
      // close never unmounts instantly. Mirrors admin-dismissible.
      if (!prefersReducedMotion()) {
        setClosing(true);
        if (closeTimerRef.current !== null) clearTimeout(closeTimerRef.current);
        closeTimerRef.current = setTimeout(() => {
          closeTimerRef.current = null;
          if (typeof dialog.close === "function") {
            dialog.close();
          } else {
            dialog.removeAttribute("open");
          }
          if (!dialog.open) finishClose(pendingDismissRef.current ?? options);
        }, EXIT_MS);
        return;
      }

      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }

      if (!dialog.open) finishClose(options);
    },
    [finishClose],
  );

  useEffect(() => {
    dismissRef.current = dismiss;
  }, [dismiss]);

  const dismissFromManager = useCallback((options?: DismissOptions) => {
    dismissRef.current(options);
  }, []);

  useEffect(() => {
    // Intentionally do not reset unmountingRef here: a cleanup-initiated close
    // fires its close event asynchronously, so a StrictMode/Fast Refresh
    // re-setup must not clear the guard before that stale event arrives.
    // Fresh opens clear it in the open effect below.
    const dialog = dialogRef.current;

    return () => {
      unmountingRef.current = true;
      closeHandledRef.current = true;
      pendingDismissRef.current = null;
      parentClosingRef.current = false;
      backdropPointerRef.current = null;
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      const opener = openerRef.current ?? lastOpenerRef.current;
      if (opener && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
      cancelFocusRestore();
      openerRef.current = null;
      lastOpenerRef.current = null;
      if (dialog) unregisterActiveDialog(dialog);
      if (dialog?.open) {
        if (typeof dialog.close === "function") dialog.close();
        else dialog.removeAttribute("open");
      }
      releaseBodyScrollRef.current?.();
      releaseBodyScrollRef.current = null;
    };
  }, [cancelFocusRestore]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      const activeElement = document.activeElement;
      const targetOpener = activeElement instanceof HTMLElement ? activeElement : null;
      openerRef.current = targetOpener;
      lastOpenerRef.current = targetOpener;
      closeHandledRef.current = false;
      unmountingRef.current = false;
      parentClosingRef.current = false;
      pendingDismissRef.current = null;
      setClosing(false);
      registerActiveDialog(dialog, dismissFromManager);

      // The repository's Next 16 supported-browser matrix provides native HTMLDialogElement.showModal.
      dialog.showModal();
      releaseBodyScrollRef.current = lockBodyScroll();
      closeButtonRef.current?.focus({ preventScroll: true });
    } else if (open && dialog.open) {
      setClosing(false);
      registerActiveDialog(dialog, dismissFromManager);
      if (!releaseBodyScrollRef.current) {
        releaseBodyScrollRef.current = lockBodyScroll();
        closeButtonRef.current?.focus({ preventScroll: true });
      }
    } else if (!open && dialog.open) {
      parentClosingRef.current = true;
      dismiss();
    }
  }, [dismiss, dismissFromManager, open]);

  const handleDialogClose = useCallback(() => {
    const options = pendingDismissRef.current ?? {};
    pendingDismissRef.current = null;
    const dialog = dialogRef.current;
    // StrictMode/Fast Refresh re-runs mount effects (setup → cleanup → setup).
    // The cleanup closes an open dialog, but its close event arrives
    // asynchronously — after re-setup has already re-shown it. Only honor the
    // event when the dialog is still closed on the next frame; otherwise this
    // stale event would clear owner state for a visibly open dialog.
    if (dialog && dialog.open) {
      window.requestAnimationFrame(() => {
        const current = dialogRef.current;
        if (!current || current.open) return;
        finishClose(options);
      });
      return;
    }
    finishClose(options);
  }, [finishClose]);

  const handleCancel = useCallback(
    (event: SyntheticEvent<HTMLDialogElement, Event>) => {
      event.preventDefault();
      dismiss();
    },
    [dismiss],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDialogElement>) => {
      // Some browser/assistive-technology combinations do not dispatch the
      // native `cancel` event for Escape. Handle the key at the dialog
      // boundary as a fallback, while keeping `finishClose` idempotent so a
      // subsequent native cancel/close event cannot notify the owner twice.
      if (event.key === "Escape" && !event.nativeEvent.isComposing) {
        event.preventDefault();
        dismiss();
        return;
      }

      if (event.key !== "Tab") return;

      const dialog = dialogRef.current;
      if (!dialog) return;

      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, iframe, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => !element.hidden && element.getClientRects().length > 0);

      if (!focusable.length) {
        event.preventDefault();
        closeButtonRef.current?.focus({ preventScroll: true });
        return;
      }

      const target = dialogFocusWrapTarget(focusable, document.activeElement, event.shiftKey);
      if (target) {
        event.preventDefault();
        target.focus({ preventScroll: true });
      }
    },
    [dismiss],
  );

  const handlePointerDown = useCallback((event: PointerEvent<HTMLDialogElement>) => {
    backdropPointerRef.current = event.target === event.currentTarget ? event.pointerId : null;
  }, []);

  const handlePointerUp = useCallback(
    (event: PointerEvent<HTMLDialogElement>) => {
      const startedOnBackdrop = backdropPointerRef.current === event.pointerId;
      backdropPointerRef.current = null;

      if (startedOnBackdrop && event.target === event.currentTarget) dismiss();
    },
    [dismiss],
  );

  const handlePointerCancel = useCallback(() => {
    backdropPointerRef.current = null;
  }, []);

  const dialogClassName = ["responsive-dialog", closing && "is-closing", className]
    .filter(Boolean)
    .join(" ");

  return (
    <dialog
      ref={dialogRef}
      id={dialogId}
      className={dialogClassName}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={handleCancel}
      onKeyDown={handleKeyDown}
      onClose={handleDialogClose}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      <header className="responsive-dialog-header" role="presentation">
        <div className="responsive-dialog-heading">
          <h2 id={titleId}>
            {title.split(/(\s+)/u).map((segment, index) =>
              segment.trim() ? (
                <span className="responsive-dialog-title-word" key={`${segment}-${index}`}>
                  {segment}
                </span>
              ) : (
                segment
              ),
            )}
          </h2>
          {description ? <p id={descriptionId}>{description}</p> : null}
        </div>
        <button
          ref={closeButtonRef}
          className="responsive-dialog-close"
          type="button"
          aria-label={closeLabel}
          onClick={() => dismiss()}
        >
          Close
        </button>
      </header>
      <div className="responsive-dialog-body">{children}</div>
      {footer ? (
        <footer className="responsive-dialog-footer" role="presentation">
          {footer}
        </footer>
      ) : null}
    </dialog>
  );
}
